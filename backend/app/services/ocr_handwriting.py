from __future__ import annotations

import base64
import logging
import re
from urllib.parse import urlsplit

import httpx

from app.cores.config import settings
from app.services.invoice_parser import normalize_devanagari_text, parse_marketplace_receipt_text

logger = logging.getLogger(__name__)

_AMOUNT_CHAR_CONFUSION_RE = re.compile(
    r"(?P<prefix>(?:₹|Rs\.?|INR|Total[:\s]*|कुल\s*योग[:\s]*)\s*)(?P<num>[0-9OoIl]+(?:\.[0-9OoIl]{1,2})?)",
    re.IGNORECASE,
)


def clean_handwritten_ocr_text(raw_text: str) -> str:
    """
    Normalizes Devanagari numerals/currency markers and fixes common handwritten
    digit OCR confusions (`O/o -> 0`, `I/l -> 1`) strictly inside numeric amount tokens.
    """
    normalized = normalize_devanagari_text(raw_text)

    def _fix_amount_token(match: re.Match[str]) -> str:
        prefix = match.group("prefix")
        token = match.group("num")
        if not any(ch.isdigit() for ch in token) and len(token) < 2:
            return match.group(0)
        fixed = token.translate(str.maketrans("OoIl", "0011"))
        return f"{prefix}{fixed}"

    cleaned = _AMOUNT_CHAR_CONFUSION_RE.sub(_fix_amount_token, normalized)
    return "\n".join(line.rstrip() for line in cleaned.splitlines()).strip()


def extract_handwriting_crops(gray_image) -> list:
    """
    Produce focused crops for handwritten receipts so scribbled totals and
    right-aligned amount columns remain legible under Tesseract fallback.
    """
    w, h = gray_image.size
    if w < 100 or h < 100:
        return []
    bottom_crop = gray_image.crop((0, int(h * 0.52), w, h))
    right_col_crop = gray_image.crop((int(w * 0.45), int(h * 0.15), w, h))
    return [bottom_crop, right_col_crop]


def score_receipt_ocr_candidate(raw_text: str) -> float:
    """Rank multi-pass Tesseract OCR candidates by structured receipt completeness."""
    cleaned = clean_handwritten_ocr_text(raw_text)
    if not cleaned:
        return -1.0

    parsed = parse_marketplace_receipt_text(cleaned)
    score = 0.0
    if parsed.get("amount") and float(parsed["amount"]) > 0:
        score += 50.0
    if parsed.get("order_id"):
        score += 15.0
    if parsed.get("marketplace") and parsed["marketplace"] != "Parsed Receipt":
        score += 10.0
    score += min(len(parsed.get("line_items") or []), 10) * 6.0

    # Reward readable Devanagari/alphanumeric content while penalizing punctuation garbage
    alnum = sum(ch.isalnum() or ("\u0900" <= ch <= "\u097f") for ch in cleaned)
    noise = sum(not (ch.isalnum() or ch.isspace() or ch in "₹.,:-/()%" or ("\u0900" <= ch <= "\u097f")) for ch in cleaned)
    score += min(alnum, 300) * 0.05 - noise * 0.5
    return score


def _is_allowed_custom_ocr_url(url: str) -> bool:
    parsed = urlsplit(url.strip())
    if parsed.scheme == "https" and bool(parsed.netloc):
        return True
    return parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1")


def extract_with_custom_model(
    image_bytes: bytes,
    content_type: str,
    lang: str,
    handwriting: bool,
) -> str | None:
    """
    Optional remote TrOCR/Donut handwriting inference client configured via
    `OCR_CUSTOM_MODEL_URL` (e.g., fine-tuned on Google Colab / HuggingFace).
    """
    endpoint = (settings.OCR_CUSTOM_MODEL_URL or "").strip()
    if not endpoint or not _is_allowed_custom_ocr_url(endpoint):
        if endpoint:
            logger.warning("Ignoring invalid OCR_CUSTOM_MODEL_URL scheme/host")
        return None

    headers = {"Content-Type": "application/json"}
    token = (settings.OCR_CUSTOM_MODEL_TOKEN or "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    payload = {
        "image_base64": base64.b64encode(image_bytes).decode("ascii"),
        "content_type": content_type,
        "lang": lang,
        "handwriting": handwriting,
    }
    try:
        resp = httpx.post(endpoint, headers=headers, json=payload, timeout=20.0)
        if resp.status_code != 200:
            logger.warning("Custom handwriting OCR endpoint returned HTTP %s; falling back", resp.status_code)
            return None
        data = resp.json()
        text = str(data.get("text") or data.get("extracted_text") or "").strip()
        return clean_handwritten_ocr_text(text) if text else None
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Custom handwriting OCR request failed (%s); falling back", type(exc).__name__)
        return None
