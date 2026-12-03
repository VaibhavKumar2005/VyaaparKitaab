"""Handwriting OCR dataset generator, CER/WER evaluator, and TrOCR manifest exporter."""

from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@dataclass(frozen=True)
class HandwritingSample:
    """Single labeled handwritten/kirana receipt sample."""

    image_path: Path
    ground_truth: str
    expected_amount: float
    expected_vendor: str


def levenshtein_distance(seq_a: list[str] | str, seq_b: list[str] | str) -> int:
    """Compute classic Levenshtein edit distance over characters or tokens."""
    len_a, len_b = len(seq_a), len(seq_b)
    if len_a == 0:
        return len_b
    if len_b == 0:
        return len_a

    prev = list(range(len_b + 1))
    for i, item_a in enumerate(seq_a, start=1):
        curr = [i]
        for j, item_b in enumerate(seq_b, start=1):
            cost = 0 if item_a == item_b else 1
            curr.append(min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def compute_cer(prediction: str, ground_truth: str) -> float:
    """Character Error Rate (CER) over whitespace-normalized strings."""
    pred_norm = " ".join(prediction.split())
    truth_norm = " ".join(ground_truth.split())
    if not truth_norm:
        return 0.0 if not pred_norm else 1.0
    return round(levenshtein_distance(pred_norm, truth_norm) / len(truth_norm), 4)


def compute_wer(prediction: str, ground_truth: str) -> float:
    """Word Error Rate (WER) over whitespace-tokenized words."""
    pred_words = prediction.split()
    truth_words = ground_truth.split()
    if not truth_words:
        return 0.0 if not pred_words else 1.0
    return round(levenshtein_distance(pred_words, truth_words) / len(truth_words), 4)


_KIRANA_TEMPLATES: list[tuple[str, list[tuple[str, int]]]] = [
    ("Sharma Kirana Store", [("Atta 5kg", 220), ("Chini 2kg", 90), ("Mustard Oil 1L", 165)]),
    ("Gupta General Store", [("Toor Dal 2kg", 260), ("Basmati Rice 3kg", 315)]),
    ("Patel Dairy & Sweets", [("Full Cream Milk 2L", 132), ("Paneer 500g", 190)]),
    ("Verma Medical Hall", [("Paracetamol Strip", 38), ("Cough Syrup", 112), ("Bandage", 45)]),
    ("Om Sai Provision", [("Tea Powder 500g", 240), ("Biscuit Pack", 60), ("Soap 4pc", 140)]),
    ("Bajaj Stationery", [("A4 Ream", 290), ("Gel Pens 10pc", 110)]),
]


def generate_synthetic_kirana_parcha_dataset(
    output_dir: Path,
    count: int = 12,
    seed: int = 42,
) -> list[HandwritingSample]:
    """
    Generate camera-like synthetic ruled-notebook kirana receipts with jitter,
    ruled ink lines, slight skew rotation, and uneven shadow gradients.
    """
    rng = random.Random(seed)
    output_dir.mkdir(parents=True, exist_ok=True)
    img_dir = output_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)

    samples: list[HandwritingSample] = []
    manifest_rows: list[dict[str, Any]] = []

    for idx in range(count):
        vendor, base_items = _KIRANA_TEMPLATES[idx % len(_KIRANA_TEMPLATES)]
        picked = list(base_items)
        bill_no = 100 + idx
        total = sum(price for _, price in picked)

        lines = [
            vendor,
            f"Bill No: {bill_no}",
            *[f"{name} Rs {price}.00" for name, price in picked],
            f"Total: Rs {total}.00",
        ]
        ground_truth = "\n".join(lines)

        width, height = 640, 380
        paper_tone = (rng.randint(232, 246), rng.randint(226, 240), rng.randint(200, 224))
        img = Image.new("RGB", (width, height), color=paper_tone)
        draw = ImageDraw.Draw(img)

        # Ruled notebook horizontal guide lines
        for y in range(44, height - 20, 42):
            draw.line([(24, y), (width - 24, y)], fill=(185, 202, 225), width=1)

        ink_color = (rng.randint(15, 40), rng.randint(20, 55), rng.randint(60, 120))
        y_cursor = 26
        for ln in lines:
            x_offset = rng.randint(28, 42)
            draw.text((x_offset, y_cursor), ln, fill=ink_color, font_size=22)
            y_cursor += 44 + rng.randint(-2, 3)

        # Gentle camera rotation + soft lens blur to mimic handheld receipt capture
        angle = rng.uniform(-2.2, 2.2)
        rotated = img.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=paper_tone)
        if idx % 2 == 1:
            rotated = rotated.filter(ImageFilter.GaussianBlur(radius=0.45))

        img_path = img_dir / f"parcha_{idx:03d}.png"
        rotated.save(img_path, format="PNG")
        samples.append(
            HandwritingSample(
                image_path=img_path,
                ground_truth=ground_truth,
                expected_amount=float(total),
                expected_vendor=vendor,
            )
        )
        manifest_rows.append(
            {
                "image": str(img_path.relative_to(output_dir)),
                "ground_truth": ground_truth,
                "expected_amount": float(total),
                "expected_vendor": vendor,
            }
        )

    manifest_path = output_dir / "manifest.jsonl"
    manifest_path.write_text("\n".join(json.dumps(row) for row in manifest_rows) + "\n", encoding="utf-8")
    return samples


def load_handwriting_manifest(manifest_path: Path) -> list[HandwritingSample]:
    """Load real or synthetic labeled handwritten receipt pairs from JSONL."""
    base_dir = manifest_path.parent
    samples: list[HandwritingSample] = []
    for raw_line in manifest_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        row = json.loads(line)
        img_rel = Path(row["image"])
        img_path = img_rel if img_rel.is_absolute() else (base_dir / img_rel)
        samples.append(
            HandwritingSample(
                image_path=img_path,
                ground_truth=str(row["ground_truth"]),
                expected_amount=float(row.get("expected_amount") or 0.0),
                expected_vendor=str(row.get("expected_vendor") or ""),
            )
        )
    return samples


def run_ocr_benchmark(samples: list[HandwritingSample], *, handwriting: bool = True) -> dict[str, Any]:
    """Benchmark `extract_invoice_text` + `invoice_parser` against labeled samples."""
    from app.services.invoice_parser import parse_marketplace_receipt_text
    from app.services.ocr import extract_invoice_text

    cers: list[float] = []
    wers: list[float] = []
    amount_hits = 0
    vendor_hits = 0
    failures = 0

    for sample in samples:
        raw_bytes = sample.image_path.read_bytes()
        suffix = sample.image_path.suffix.lower()
        content_type = "image/jpeg" if suffix in (".jpg", ".jpeg") else "image/png"
        try:
            extracted = extract_invoice_text(raw_bytes, content_type, lang="auto", handwriting=handwriting)
        except Exception:  # noqa: BLE001
            failures += 1
            cers.append(1.0)
            wers.append(1.0)
            continue

        cers.append(compute_cer(extracted, sample.ground_truth))
        wers.append(compute_wer(extracted, sample.ground_truth))
        parsed = parse_marketplace_receipt_text(extracted)
        if parsed.get("amount") is not None and abs(float(parsed["amount"]) - sample.expected_amount) < 0.01:
            amount_hits += 1
        if sample.expected_vendor and sample.expected_vendor.split()[0].lower() in (parsed.get("marketplace") or "").lower():
            vendor_hits += 1

    total = max(len(samples), 1)
    return {
        "samples": len(samples),
        "handwriting_mode": handwriting,
        "mean_cer": round(sum(cers) / total, 4),
        "mean_wer": round(sum(wers) / total, 4),
        "amount_exact_match_rate": round(amount_hits / total, 4),
        "vendor_prefix_match_rate": round(vendor_hits / total, 4),
        "failures": failures,
    }


def export_trocr_training_manifest(samples: list[HandwritingSample], out_jsonl: Path) -> Path:
    """Write `(image, text)` JSONL pairs formatted cleanly for TrOCR / Donut fine-tuning."""
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    rows = [json.dumps({"image": str(s.image_path.resolve()), "text": s.ground_truth}) for s in samples]
    out_jsonl.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return out_jsonl


def main() -> None:
    parser = argparse.ArgumentParser(description="VyaparKitaab Handwriting OCR Training & Evaluation Utility")
    parser.add_argument("--out-dir", type=Path, default=Path("/tmp/vk_handwriting_dataset"))
    parser.add_argument("--count", type=int, default=8)
    parser.add_argument("--manifest", type=Path, default=None, help="Optional existing manifest.jsonl of real photos")
    parser.add_argument("--benchmark", action="store_true", help="Run OCR CER/WER and Total-Amount benchmark")
    args = parser.parse_args()

    if args.manifest and args.manifest.exists():
        samples = load_handwriting_manifest(args.manifest)
    else:
        samples = generate_synthetic_kirana_parcha_dataset(args.out_dir, count=args.count)
        print(f"Generated {len(samples)} synthetic kirana bill samples in {args.out_dir}")

    trocr_path = export_trocr_training_manifest(samples, args.out_dir / "trocr_train.jsonl")
    print(f"Exported TrOCR training manifest to {trocr_path}")

    if args.benchmark:
        summary = run_ocr_benchmark(samples, handwriting=True)
        print("Benchmark Summary (handwriting=True):", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
