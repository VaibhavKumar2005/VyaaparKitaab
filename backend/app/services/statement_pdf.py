"""PDF statement decryption, linear-time stream extraction, and Indian bank/UPI PDF row parsers."""
from __future__ import annotations

import csv
import io
import re
import shutil
import subprocess
import zlib
from typing import Any

from app.services.statement_normalizer import _SUMMARY_NARRATION_RE, _normalize_row


class PDFPasswordRequiredError(ValueError):
    """Raised when an uploaded bank/UPI PDF statement is password-protected or wrong password provided."""


_PDF_LINE_TX_REGEX = re.compile(
    r"^(?P<date>\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4}|\d{1,2} [A-Za-z]{3} \d{4})"
    r"[ |,\t]+"
    r"(?P<narration>[^\n]{1,240}?)"
    r"[ |,\t]+"
    r"(?:(?P<type>DEBIT|CREDIT|DR|CR|PAID|RECEIVED)[ |,\t]+)?"
    r"(?:(?:INR|Rs\.?|₹) ?)?(?P<amount>[+-]?\d[0-9,]{0,15}(?:\.\d{1,2})?)(?: ?(?P<suffix>CR|DR))?$",
    re.IGNORECASE,
)
_PDF_DATE_START_RE = re.compile(
    r"^(?P<date>"
    r"\d{4}-\d{2}-\d{2}"
    r"|\d{2}[-/.]\d{2}[-/.]\d{2,4}"
    r"|\d{1,2}[- ][A-Za-z]{3}(?:[- ]|, )(?:\d{4}|\d{2})"
    r"|[A-Za-z]{3} \d{1,2}, \d{4}"
    r")\b",
)
_PDF_MONEY_TOKEN_RE = re.compile(
    r"(?:(?:₹|Rs\.?|INR) ?)?"
    r"(?<!\d)([+-]?(?:\d{1,3}(?:,\d{2,3}){1,4}|\d{1,12})\.\d{2})"
    r"(?: ?(CR|DR))?\b",
    re.IGNORECASE,
)
_PDF_CURRENCY_MONEY_RE = re.compile(
    r"(?:₹|Rs\.?|INR) ?([0-9][0-9,]{0,15}(?:\.[0-9]{1,2})?)",
    re.IGNORECASE,
)
_PDF_UTR_RE = re.compile(
    r"\b(?:UTR(?: No\.?)?|Transaction ID|Txn ID|Ref(?: No\.?)?)(?: ?[:#\-] ?| )([A-Za-z0-9]{8,28})\b",
    re.IGNORECASE,
)


def _unescape_pdf_string(raw: str) -> str:
    return (
        raw.replace(r"\(", "(")
        .replace(r"\)", ")")
        .replace(r"\\", "\\")
        .replace(r"\n", "\n")
        .replace(r"\r", "\r")
        .replace(r"\t", " ")
    )


def _iter_pdf_raw_streams(pdf_bytes: bytes) -> list[bytes]:
    """Linear-time O(n) scanner for raw PDF `stream ... endstream` payloads (no regex backtracking)."""
    streams: list[bytes] = []
    pos = 0
    total = len(pdf_bytes)
    while pos < total:
        s_idx = pdf_bytes.find(b"stream", pos)
        if s_idx == -1:
            break
        start = s_idx + 6
        if start < total and pdf_bytes[start : start + 2] == b"\r\n":
            start += 2
        elif start < total and pdf_bytes[start : start + 1] == b"\n":
            start += 1
        else:
            pos = start
            continue
        end = pdf_bytes.find(b"endstream", start)
        if end == -1:
            break
        chunk = pdf_bytes[start:end]
        if chunk.endswith(b"\r\n"):
            chunk = chunk[:-2]
        elif chunk.endswith((b"\n", b"\r")):
            chunk = chunk[:-1]
        streams.append(chunk)
        pos = end + 9
    return streams


def _extract_pdf_text_operators(stream_str: str) -> list[str]:
    """Single-pass O(n) extractor for PDF `(text) Tj` and `[(text)...] TJ` operators."""
    chunks: list[str] = []
    n = len(stream_str)
    i = 0
    in_array = False
    arr_parts: list[str] = []

    while i < n:
        ch = stream_str[i]
        if ch == "[" and not in_array:
            in_array = True
            arr_parts = []
            i += 1
        elif ch == "]" and in_array:
            in_array = False
            j = i + 1
            while j < n and stream_str[j] in " \t\r\n":
                j += 1
            if stream_str[j : j + 2] == "TJ" and arr_parts:
                chunks.append("".join(arr_parts))
                i = j + 2
            else:
                i += 1
            arr_parts = []
        elif ch == "(":
            # Parse PDF literal string handling backslash escapes and balanced parens in O(n)
            depth = 1
            i += 1
            buf: list[str] = []
            while i < n and depth > 0:
                c = stream_str[i]
                if c == "\\" and i + 1 < n:
                    buf.append(c)
                    buf.append(stream_str[i + 1])
                    i += 2
                    continue
                if c == "(":
                    depth += 1
                elif c == ")":
                    depth -= 1
                    if depth == 0:
                        i += 1
                        break
                buf.append(c)
                i += 1
            literal = _unescape_pdf_string("".join(buf))
            if in_array:
                arr_parts.append(literal)
            else:
                j = i
                while j < n and stream_str[j] in " \t\r\n":
                    j += 1
                if stream_str[j : j + 2] == "Tj":
                    chunks.append(literal)
                    i = j + 2
        else:
            i += 1
    return chunks


def _extract_text_from_pdf_bytes(pdf_bytes: bytes, password: str | None = None) -> str:
    """
    Extracts readable text lines from a PDF statement (including password-protected Indian bank
    statements) without writing uploaded statement bytes to disk or passing user passwords
    on any OS command line.
    Strategy: in-memory pypdf decryption -> constant-argv poppler `pdftotext -layout - -`
    -> pypdf extract_text -> linear-time FlateDecode stream fallback.
    """
    plain_pdf_bytes = pdf_bytes
    pypdf_text = ""

    try:
        import pypdf  # type: ignore[import-not-found]
        from pypdf.errors import PyPdfError  # type: ignore[import-not-found]
    except ImportError:
        pypdf = None
        PyPdfError = OSError  # type: ignore[misc, assignment]

    if pypdf is not None:
        try:
            reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
            if reader.is_encrypted:
                if not password:
                    raise PDFPasswordRequiredError(
                        "PDF is password-protected. Enter the PDF password to unlock and import."
                    )
                ok = reader.decrypt(password)
                if not ok:
                    raise PDFPasswordRequiredError(
                        "Incorrect PDF password. Please check and try again."
                    )
                # Re-serialize decrypted pages strictly in memory so downstream layout extraction
                # never receives user passwords on any command line.
                writer = pypdf.PdfWriter()
                for page in reader.pages:
                    writer.add_page(page)
                buf = io.BytesIO()
                writer.write(buf)
                plain_pdf_bytes = buf.getvalue()
            pypdf_text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
        except PDFPasswordRequiredError:
            raise
        except (PyPdfError, OSError, ValueError):
            if b"/Encrypt" in pdf_bytes:
                raise PDFPasswordRequiredError(
                    "PDF is password-protected or could not be unlocked with the provided password."
                ) from None
    elif b"/Encrypt" in pdf_bytes:
        raise PDFPasswordRequiredError(
            "PDF is password-protected. Install pypdf to unlock encrypted statements safely in memory."
        )

    pdftotext_bin = shutil.which("pdftotext")
    if pdftotext_bin and b"/Encrypt" not in plain_pdf_bytes:
        try:
            # Fixed, constant command line — zero user-controlled arguments ever reach subprocess.
            proc = subprocess.run(
                [pdftotext_bin, "-layout", "-", "-"],
                input=plain_pdf_bytes,
                capture_output=True,
                timeout=20,
                check=False,
            )
            if proc.returncode == 0:
                out_text = proc.stdout.decode("utf-8", errors="ignore").strip()
                if out_text:
                    return out_text
        except (OSError, subprocess.SubprocessError):
            pass

    if pypdf_text:
        return pypdf_text

    if b"/Encrypt" in plain_pdf_bytes:
        raise PDFPasswordRequiredError(
            "PDF is password-protected. Enter the PDF password to unlock and import."
        )

    extracted_chunks: list[str] = []
    for raw_stream in _iter_pdf_raw_streams(plain_pdf_bytes):
        decoded_stream = raw_stream
        for wbits in (zlib.MAX_WBITS, -zlib.MAX_WBITS):
            try:
                decoded_stream = zlib.decompress(raw_stream, wbits)
                break
            except zlib.error:
                decoded_stream = raw_stream

        stream_str = decoded_stream.decode("latin-1", errors="ignore")
        extracted_chunks.extend(_extract_pdf_text_operators(stream_str))

    if extracted_chunks:
        return "\n".join(extracted_chunks)

    return plain_pdf_bytes.decode("utf-8", errors="ignore")


def _collapse_ws(text: str) -> str:
    return " ".join(text.split())


def _parse_phonepe_paytm_pdf_blocks(lines: list[str]) -> list[dict[str, Any]]:
    """Parses multi-line PhonePe & Paytm PDF statements (Date line followed by DEBIT/CREDIT, ₹amount, Paid to/Received from, UTR)."""
    rows: list[dict[str, Any]] = []
    idx = 0
    while idx < len(lines):
        norm_line = _collapse_ws(lines[idx])
        dm = _PDF_DATE_START_RE.match(norm_line)
        if not dm:
            idx += 1
            continue
        date_val = dm.group("date")
        block: list[str] = [norm_line]
        look = idx + 1
        while look < min(len(lines), idx + 9) and not _PDF_DATE_START_RE.match(_collapse_ws(lines[look])):
            block.append(_collapse_ws(lines[look]))
            look += 1
        joined = " | ".join(block)
        has_upi_cue = bool(
            re.search(r"\b(?:DEBIT|CREDIT|Paid to|Received from|Sent to|Money sent|Payment to)\b", joined, re.IGNORECASE)
            and _PDF_CURRENCY_MONEY_RE.search(joined)
        )
        if not has_upi_cue:
            idx += 1
            continue

        amt_m = _PDF_CURRENCY_MONEY_RE.search(joined)
        if not amt_m:
            idx = look
            continue
        amount_val = amt_m.group(1)
        tx_type = "CREDIT" if re.search(r"\b(?:CREDIT|Received from|Cashback received|Refund)\b", joined, re.IGNORECASE) else "DEBIT"
        utr_m = _PDF_UTR_RE.search(joined)
        first_line_rest = block[0][dm.end():].strip()
        first_line_rest = _PDF_CURRENCY_MONEY_RE.sub("", first_line_rest)
        first_line_rest = re.sub(r"\b(?:DEBIT|CREDIT)\b", "", first_line_rest, flags=re.IGNORECASE).strip(" |-,\t")
        narr_parts = ([first_line_rest] if first_line_rest else []) + [
            ln for ln in block[1:]
            if not re.match(r"^\d{1,2}:\d{2}(?: ?(?:AM|PM))?$", ln, re.IGNORECASE)
            and not re.match(r"^(?:DEBIT|CREDIT)$", ln, re.IGNORECASE)
            and not re.match(r"^(?:₹|Rs\.?|INR) ?[0-9,]{1,16}(?:\.[0-9]{1,2})?$", ln, re.IGNORECASE)
        ]
        narration = " ".join(narr_parts).strip() or norm_line
        app_hint = "PhonePe" if "phonepe" in joined.lower() or re.search(r"\bT\d{14,28}\b", joined) else ("Paytm" if "paytm" in joined.lower() else "")
        norm = _normalize_row(
            {
                "date": date_val,
                "narration": narration,
                "type": tx_type,
                "amount": amount_val,
                "txn_id": utr_m.group(1) if utr_m else "",
                "app": app_hint,
            },
            len(rows),
        )
        if norm:
            rows.append(norm)
        idx = look
    return rows


def _parse_multiline_bank_pdf_rows(lines: list[str]) -> list[dict[str, Any]]:
    """
    Parses multi-line Indian bank PDF statements (SBI, HDFC, ICICI, Axis via pdftotext -layout)
    where rows start with a date, may wrap narration onto 1-3 continuation lines, and typically
    end with `<txn_amount> <closing_balance>`.
    """
    rows: list[dict[str, Any]] = []
    idx = 0
    while idx < len(lines):
        norm_line = _collapse_ws(lines[idx])
        dm = _PDF_DATE_START_RE.match(norm_line)
        if not dm:
            idx += 1
            continue
        date_val = dm.group("date")
        rest = norm_line[dm.end():].strip()
        # Strip optional second Value Date right after Txn Date
        dm2 = _PDF_DATE_START_RE.match(rest)
        if dm2:
            rest = rest[dm2.end():].strip()

        merged = [rest] if rest else []
        look = idx + 1
        while look < min(len(lines), idx + 4):
            nxt = _collapse_ws(lines[look])
            if _PDF_DATE_START_RE.match(nxt) or re.match(r"^(?:page \d{1,5}|statement summary|opening balance|closing balance)", nxt, re.IGNORECASE):
                break
            merged.append(nxt)
            look += 1

        full_text = _collapse_ws(" ".join(merged))
        if not full_text or _SUMMARY_NARRATION_RE.match(full_text):
            idx = look
            continue

        money_matches = list(_PDF_MONEY_TOKEN_RE.finditer(full_text))
        if not money_matches:
            idx = look
            continue

        # When 2+ decimal amounts appear on a bank row, the last one is typically Closing Balance
        chosen = money_matches[-2] if len(money_matches) >= 2 else money_matches[-1]
        amount_val = chosen.group(1)
        suffix = (chosen.group(2) or "").upper()
        narration = full_text[: chosen.start()].strip(" |-,\t")
        if not narration:
            narration = _PDF_MONEY_TOKEN_RE.sub("", full_text).strip(" |-,\t")

        tx_type = suffix
        if not tx_type:
            upper_n = full_text.upper()
            if any(k in upper_n for k in ("UPI/CR/", "BY TRANSFER", "NEFT CR", "IMPS/CR", "CREDIT", "RECEIVED FROM", "DEPOSIT", "SALARY", "INT.PD", "INTEREST")):
                tx_type = "CREDIT"
            elif any(k in upper_n for k in ("UPI/DR/", "TO TRANSFER", "DEBIT", "PAID TO", "WITHDRAWAL", "POS ", "ATM ")):
                tx_type = "DEBIT"
            else:
                tx_type = "DEBIT"

        norm = _normalize_row(
            {
                "date": date_val,
                "narration": narration,
                "type": tx_type,
                "amount": amount_val,
            },
            len(rows),
        )
        if norm:
            rows.append(norm)
        idx = look
    return rows


def _parse_pdf_statement_text(extracted_text: str) -> list[dict[str, Any]]:
    lines = [ln.strip() for ln in extracted_text.splitlines() if ln.strip()]
    if not lines:
        return []

    # 1. Check if extracted text contains pipe-delimited or CSV-delimited table rows with header
    for sep in ("|", ","):
        header_idx = -1
        for idx, ln in enumerate(lines[:20]):
            low = ln.lower()
            if sep in ln and any(k in low for k in ("date", "narration", "description", "particulars")):
                header_idx = idx
                break
        if header_idx >= 0:
            table_lines = [ln for ln in lines[header_idx:] if sep in ln]
            reader = csv.DictReader(io.StringIO("\n".join(table_lines)), delimiter=sep)
            parsed_table: list[dict[str, Any]] = []
            for r_idx, raw_row in enumerate(reader):
                norm = _normalize_row(raw_row, r_idx)
                if norm:
                    parsed_table.append(norm)
            if parsed_table:
                return parsed_table

    # 2. PhonePe / Paytm multi-line PDF block extraction
    wallet_rows = _parse_phonepe_paytm_pdf_blocks(lines)
    if wallet_rows:
        return wallet_rows

    # 3. Line-by-line regex extraction for single-line PDF statement rows
    rows: list[dict[str, Any]] = []
    for idx, ln in enumerate(lines):
        m = _PDF_LINE_TX_REGEX.search(_collapse_ws(ln)[:320])
        if not m:
            continue
        date_val = m.group("date")
        narration_val = m.group("narration").strip(" |-,\t")
        tx_type_val = (m.group("type") or m.group("suffix") or "").upper()
        amount_val = m.group("amount")
        norm = _normalize_row(
            {
                "date": date_val,
                "narration": narration_val,
                "type": tx_type_val,
                "amount": amount_val,
            },
            idx,
        )
        if norm:
            rows.append(norm)
    if rows:
        return rows

    # 4. Multi-line Indian bank PDF rows (SBI / HDFC / ICICI / Axis with trailing closing balance)
    return _parse_multiline_bank_pdf_rows(lines)


def build_sample_statement_pdf_bytes() -> bytes:
    """
    Builds a realistic, valid A4 PDF document (`%PDF-1.4`) containing 12 Indian UPI & Bank
    statement rows (Google Pay, PhonePe, Paytm, NEFT, Kirana settlements) so users can preview
    it in any PDF viewer and upload it directly into VyaparKitaab without a mobile app.
    """
    statement_lines = [
        "STATE BANK OF INDIA / UNIFIED UPI CONSOLIDATED STATEMENT (REALISTIC SAMPLE)",
        "Account Holder: Sharma Kirana & General Store | Masked A/c: XXXX-XXXX-4821",
        "Statement Period: October - November 2026 | Currency: INR",
        "----------------------------------------------------------------------------------------",
        "Date | Narration | Type | Amount | Mode | App | VPA",
        "2026-11-01 | UPI/CR/631099281104/Rajesh Verma/Kirana Monthly Ration/OKAXIS | CREDIT | 3450.00 | UPI | Google Pay | rajesh.verma@okaxis",
        "2026-11-02 | UPI/DR/631188273615/Blinkit Groceries/Daily Store Supplies/AXL | DEBIT | 840.00 | UPI | PhonePe | blinkit.pay@axl",
        "2026-11-03 | UPI/CR/631277192837/Sunita Devi/Festival Grocery Bill/YBL | CREDIT | 2180.00 | UPI | PhonePe | sunita.devi@ybl",
        "2026-11-04 | UPI/DR/631366541209/Amazon India/Thermal Receipt Printer Paper/OKICICI | DEBIT | 699.00 | UPI | Google Pay | amazon@okicici",
        "2026-11-05 | NEFT/CR/SBIN2630918273/Metro Cash and Carry Rebate/Bonus Settlement | CREDIT | 14500.00 | NEFT | Bank NEFT | -",
        "2026-11-06 | UPI/DR/631544392018/Tata Power Electricity/Shop Meter Bill/PAYTM | DEBIT | 2420.00 | UPI | Paytm | tatapower@paytm",
        "2026-11-07 | UPI/CR/631633918274/Amit Kumar/Atta and Cooking Oil Settlement/OKHDFCBANK | CREDIT | 1890.00 | UPI | Google Pay | amit.k@okhdfcbank",
        "2026-11-08 | UPI/DR/631722839105/Swiggy Food Delivery/Staff Evening Snacks/YBL | DEBIT | 465.00 | UPI | PhonePe | swiggy@ybl",
        "2026-11-09 | UPI/CR/631811746592/Priya Nair/Household Provisions Bill/PAYTM | CREDIT | 2760.00 | UPI | Paytm | priya.nair@paytm",
        "2026-11-10 | UPI/DR/631900654321/IndianOil Fuel Station/Delivery Scooter Petrol/OKSBI | DEBIT | 550.00 | UPI | Google Pay | indianoil@oksbi",
        "2026-11-11 | UPI/DR/632011928374/Jio Fiber Broadband/Store WiFi & POS Recharge/OKAXIS | DEBIT | 999.00 | UPI | Google Pay | jiofiber@okaxis",
        "2026-11-12 | UPI/CR/632122837465/Vikram Singh/Bulk Dry Fruits & Spices Order/YBL | CREDIT | 5640.00 | UPI | PhonePe | vikram.singh@ybl",
    ]

    content_ops = ["BT", "/F1 9 Tf", "36 790 Td", "14 TL"]
    for idx, line in enumerate(statement_lines):
        escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if idx == 0:
            content_ops.append(f"({escaped}) Tj")
        else:
            content_ops.append(f"T* ({escaped}) Tj")
    content_ops.append("ET")
    stream_bytes = "\n".join(content_ops).encode("latin-1")

    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
        + stream_bytes
        + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(out)
