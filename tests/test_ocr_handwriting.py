from __future__ import annotations

import sys
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from app.cores.config import settings
from app.main import app
from app.models.user import User
from app.services.auth import get_current_user
from app.services.ocr import extract_invoice_text
from app.services.ocr_handwriting import (
    clean_handwritten_ocr_text,
    extract_handwriting_crops,
    score_receipt_ocr_candidate,
)
from PIL import Image, ImageDraw


def test_clean_handwritten_ocr_text_preserves_words_and_fixes_digits():
    raw = (
        "Blue Tokai Coffee\n"
        "आटा 5kg रु.२२०.००\n"
        "Chini Rs. l20.00\n"
        "कुल योग: ₹45O.00"
    )
    cleaned = clean_handwritten_ocr_text(raw)
    assert "Blue Tokai Coffee" in cleaned
    assert "₹220.00" in cleaned
    assert "Rs. 120.00" in cleaned
    assert "₹450.00" in cleaned


def test_score_receipt_ocr_candidate_and_crops():
    noisy = "::: ... ;; ~~~"
    good = "Sharma Kirana\nBill No: 12\nAtta 5kg ₹220.00\nTotal: ₹220.00"
    assert score_receipt_ocr_candidate(good) > score_receipt_ocr_candidate(noisy)

    gray = Image.new("L", (800, 600), color=255)
    crops = extract_handwriting_crops(gray)
    assert len(crops) == 2
    assert crops[0].size[1] < gray.size[1]
    assert crops[1].size[0] < gray.size[0]


@pytest.mark.anyio
async def test_custom_handwriting_model_url_and_fallback(monkeypatch):
    user = User(id=uuid4(), email=f"custom_ocr_{uuid4().hex[:6]}@shop.in", role="CUSTOMER")
    app.dependency_overrides[get_current_user] = lambda: user

    img = Image.new("RGB", (500, 220), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((20, 40), "Sharma Kirana\nBill No: 55\nTotal: Rs. 175.00", fill=(0, 0, 0))
    buf = BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    orig_url = settings.OCR_CUSTOM_MODEL_URL
    orig_token = settings.OCR_CUSTOM_MODEL_TOKEN
    orig_gemini = settings.GEMINI_API_KEY

    class _CustomResp:
        status_code = 200

        def json(self):
            return {"text": "शर्मा किराना\nBill No: 55\nआटा 5kg ₹२२५.००\nTotal: ₹२२५.००"}

    try:
        settings.GEMINI_API_KEY = ""
        settings.OCR_CUSTOM_MODEL_URL = "https://ocr.example.internal/infer"
        settings.OCR_CUSTOM_MODEL_TOKEN = "tok-custom"

        seen_headers: dict[str, str] = {}

        def _fake_post(url, headers=None, json=None, timeout=None):
            seen_headers.update(headers or {})
            return _CustomResp()

        monkeypatch.setattr("app.services.ocr_handwriting.httpx.post", _fake_post)

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            caps = await client.get("/api/v1/purchases/ocr-capabilities")
            assert caps.status_code == 200
            assert caps.json()["custom_handwriting_model_ready"] is True

            res = await client.post(
                "/api/v1/purchases/ocr-invoice?lang=hin&handwriting=true",
                files={"file": ("bill.png", png_bytes, "image/png")},
            )
            assert res.status_code == 200
            body = res.json()
            assert body["amount"] == 225.0
            assert seen_headers.get("Authorization") == "Bearer tok-custom"

        # Disallow insecure remote http:// URL and fall back cleanly to Tesseract
        settings.OCR_CUSTOM_MODEL_URL = "http://untrusted-remote.example/infer"
        fallback_text = extract_invoice_text(png_bytes, "image/png", lang="eng", handwriting=True)
        assert "175" in fallback_text
    finally:
        settings.OCR_CUSTOM_MODEL_URL = orig_url
        settings.OCR_CUSTOM_MODEL_TOKEN = orig_token
        settings.GEMINI_API_KEY = orig_gemini
        app.dependency_overrides.pop(get_current_user, None)


def test_handwriting_ocr_training_dataset_and_benchmark(tmp_path: Path):
    ai_dir = Path(__file__).resolve().parents[1] / "AI"
    if str(ai_dir) not in sys.path:
        sys.path.insert(0, str(ai_dir))

    from handwriting_ocr_training import (
        compute_cer,
        compute_wer,
        export_trocr_training_manifest,
        generate_synthetic_kirana_parcha_dataset,
        load_handwriting_manifest,
        run_ocr_benchmark,
    )

    assert compute_cer("abc", "abc") == 0.0
    assert compute_wer("total 100", "total 200") == 0.5

    samples = generate_synthetic_kirana_parcha_dataset(tmp_path, count=3, seed=7)
    assert len(samples) == 3
    reloaded = load_handwriting_manifest(tmp_path / "manifest.jsonl")
    assert len(reloaded) == 3

    trocr_path = export_trocr_training_manifest(samples, tmp_path / "trocr.jsonl")
    assert trocr_path.is_file()

    bench = run_ocr_benchmark(samples, handwriting=True)
    assert bench["samples"] == 3
    assert bench["failures"] == 0
    assert bench["mean_cer"] < 0.5
