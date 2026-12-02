"""Row normalization, amount/date parsing, and classification helpers for bank/UPI statements."""
from __future__ import annotations

import hashlib
import re
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from app.cores.money import ZERO, to_money
from app.services.classifier import classify_hierarchical, to_legacy_bank_label
from app.services.payment_recorder import detect_upi_app

_VPA_REGEX = re.compile(r"([a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9.\-]{2,32})")
_SUMMARY_NARRATION_RE = re.compile(
    r"^(?:opening balance|closing balance|total debits?|total credits?|statement summary|brought forward|carried forward)\b",
    re.IGNORECASE,
)


def _clean_amount(raw: Any) -> Decimal:
    if raw is None or isinstance(raw, bool):
        return ZERO
    if isinstance(raw, (Decimal, int, float)):
        try:
            return abs(to_money(raw))
        except ValueError:
            return ZERO
    s = str(raw).strip()
    if not s or s in ("-", "—", "null", "None", "NaN"):
        return ZERO
    # Strip currency symbols, commas, Cr/Dr suffixes
    s = re.sub(r"(?i)(inr|rs\.?|₹|,|\s|cr|dr|\+)", "", s)
    if not s or s in ("-", "."):
        return ZERO
    try:
        return abs(to_money(Decimal(s)))
    except (InvalidOperation, ValueError):
        return ZERO


def _parse_date(raw: Any) -> tuple[datetime, str]:
    now = datetime.now(UTC)
    if not raw:
        return now, now.date().isoformat()
    s = str(raw).replace("\u202f", " ").replace("\xa0", " ").strip()
    s = re.sub(r"\s+(?:IST|UTC|GMT(?:[+-]\d{1,2}:?\d{2})?)\s*$", "", s, flags=re.IGNORECASE).strip()
    for fmt in (
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d-%m-%Y %H:%M:%S",
        "%d-%m-%Y",
        "%d-%m-%y",
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%Y",
        "%d/%m/%y",
        "%d.%m.%Y",
        "%d.%m.%y",
        "%d-%b-%Y",
        "%d-%b-%y",
        "%d %b %Y, %I:%M:%S %p",
        "%d %b %Y, %I:%M %p",
        "%d %b, %Y",
        "%d %b %Y",
        "%d %B %Y",
        "%b %d, %Y, %I:%M:%S %p",
        "%b %d, %Y, %I:%M %p",
        "%b %d, %Y",
        "%B %d, %Y",
        "%Y/%m/%d",
    ):
        try:
            dt = datetime.strptime(s, fmt)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            return dt, dt.date().isoformat()
        except ValueError:
            continue
    # Fallback ISO prefix check
    if len(s) >= 10 and s[4] in ("-", "/") and s[7] in ("-", "/"):
        date_part = s[:10].replace("/", "-")
        try:
            dt = datetime.strptime(date_part, "%Y-%m-%d").replace(tzinfo=UTC)
            return dt, dt.date().isoformat()
        except ValueError:
            pass
    return now, now.date().isoformat()


def classify_transaction(
    narration: str, tx_type: str, mode: str, raw_app: str | None = None
) -> tuple[str, str, str, str | None]:
    """Returns (category, counterparty, app_name, vpa) from a raw bank/UPI narration."""
    nar = (narration or "").strip()
    upper = nar.upper()

    vpa_match = _VPA_REGEX.search(nar)
    vpa = vpa_match.group(1).lower() if vpa_match else None

    # Extract counterparty from standard Indian UPI narration: UPI/DR/123456/Merchant Name/BANK/vpa
    counterparty = "Merchant / Peer"
    nar_for_slash = re.sub(r"\bA/C\b", "AC", nar, flags=re.IGNORECASE)
    if "/" in nar_for_slash:
        parts = [p.strip() for p in nar_for_slash.split("/") if p.strip()]
        if len(parts) >= 4 and parts[0].upper() in ("UPI", "IMPS", "NEFT", "RTGS"):
            counterparty = parts[3]
        elif len(parts) >= 2 and nar_for_slash.count("/") >= 2:
            counterparty = parts[1]
    if counterparty == "Merchant / Peer":
        cleaned = re.sub(r"(?i)^(paid to|received from|money sent to|transfer to|payment to)\s+", "", nar).strip()
        if cleaned:
            counterparty = cleaned[:60]

    # Detect UPI app / payment channel
    if raw_app and raw_app.strip():
        app_name = raw_app.strip()
    elif vpa:
        app_name = detect_upi_app(vpa, mode)
    elif any(k in upper for k in ("GPAY", "GOOGLE PAY", "OKAXIS", "OKHDFCBANK", "OKICICI", "OKSBI")):
        app_name = "Google Pay"
    elif any(k in upper for k in ("PHONEPE", "YBL", "IBL", "AXL")):
        app_name = "PhonePe"
    elif "PAYTM" in upper:
        app_name = "Paytm"
    elif mode.upper() in ("NEFT", "RTGS", "IMPS"):
        app_name = f"Bank {mode.upper()}"
    elif mode.upper() in ("CARD", "POS"):
        app_name = "Debit / Credit Card"
    else:
        app_name = "UPI"

    # Classify via unified hierarchical classifier, preserving legacy bank display category
    canon_cat, canon_subcat, _ = classify_hierarchical(
        text=nar,
        counterparty=counterparty,
        direction=tx_type,
        source_type="statement_import",
    )
    category = to_legacy_bank_label(canon_cat, canon_subcat, tx_type)

    return category, counterparty, app_name, vpa


def _strip_parenthetical(text: str) -> str:
    """Linear-time O(n) removal of (...) segments such as '(INR)' or '(Rs.)' without regex backtracking."""
    out: list[str] = []
    depth = 0
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")" and depth > 0:
            depth -= 1
        elif depth == 0:
            out.append(ch)
    return "".join(out)


def _clean_col_key(raw_key: Any) -> str:
    s = _strip_parenthetical(str(raw_key).strip().lower())
    s = re.sub(r"[./\-\s]+", "_", s).strip("_")
    return s


def _normalize_row(raw_row: dict[str, Any], index: int) -> dict[str, Any] | None:
    # Normalize Indian bank header variants (e.g. "Withdrawal Amount (INR )" -> "withdrawal_amount")
    row = {_clean_col_key(k): v for k, v in raw_row.items() if k is not None}

    narration = str(
        row.get("narration")
        or row.get("description")
        or row.get("particulars")
        or row.get("transaction_particulars")
        or row.get("transaction_details")
        or row.get("transaction_remarks")
        or row.get("remarks")
        or row.get("title")
        or row.get("merchant")
        or row.get("paid_to")
        or ""
    ).strip()
    if narration and _SUMMARY_NARRATION_RE.match(narration):
        return None

    date_raw = (
        row.get("date")
        or row.get("txn_date")
        or row.get("transaction_date")
        or row.get("tran_date")
        or row.get("value_date")
        or row.get("value_dt")
        or row.get("timestamp")
        or row.get("time")
    )
    dt, date_str = _parse_date(date_raw)

    # Determine amount & DEBIT vs CREDIT
    debit_val = _clean_amount(
        row.get("debit")
        or row.get("withdrawal")
        or row.get("withdrawal_amt")
        or row.get("withdrawal_amount")
        or row.get("dr")
        or row.get("debit_amount")
        or row.get("debit_amt")
    )
    credit_val = _clean_amount(
        row.get("credit")
        or row.get("deposit")
        or row.get("deposit_amt")
        or row.get("deposit_amount")
        or row.get("cr")
        or row.get("credit_amount")
        or row.get("credit_amt")
    )

    tx_type = str(
        row.get("type")
        or row.get("txn_type")
        or row.get("transaction_type")
        or row.get("cr_dr")
        or row.get("dr_cr")
        or row.get("debit_credit")
        or ""
    ).strip().upper()
    raw_amount_val = row.get("amount") or row.get("transaction_amount") or row.get("value")

    if debit_val > ZERO and credit_val == ZERO:
        amount = debit_val
        tx_type = "DEBIT"
    elif credit_val > ZERO and debit_val == ZERO:
        amount = credit_val
        tx_type = "CREDIT"
    else:
        amount = _clean_amount(raw_amount_val)
        raw_amount_str = str(raw_amount_val or "").strip()
        if tx_type in ("DR", "DEBIT", "PAID", "SENT", "WITHDRAWAL", "EXPENSE", "OUTFLOW"):
            tx_type = "DEBIT"
        elif tx_type in ("CR", "CREDIT", "RECEIVED", "DEPOSIT", "INCOME", "INFLOW"):
            tx_type = "CREDIT"
        elif raw_amount_str.startswith("-"):
            tx_type = "DEBIT"
        elif raw_amount_str.startswith("+"):
            tx_type = "CREDIT"
        elif any(w in narration.upper() for w in ("UPI/DR/", "PAID TO", "SENT TO", "DEBIT")):
            tx_type = "DEBIT"
        elif any(w in narration.upper() for w in ("UPI/CR/", "RECEIVED FROM", "CREDIT", "NEFT-")):
            tx_type = "CREDIT"
        else:
            tx_type = "DEBIT"

    if amount <= ZERO:
        return None

    if not narration:
        narration = f"{tx_type.title()} Transaction #{index + 1}"

    mode = str(row.get("mode") or row.get("channel") or row.get("payment_method") or "").strip().upper()
    if not mode:
        if "NEFT" in narration.upper():
            mode = "NEFT"
        elif "IMPS" in narration.upper():
            mode = "IMPS"
        elif "RTGS" in narration.upper():
            mode = "RTGS"
        elif "POS" in narration.upper() or "CARD" in narration.upper():
            mode = "CARD"
        else:
            mode = "UPI"

    raw_app = str(row.get("app") or row.get("upi_app") or "").strip() or None
    category, counterparty, app_name, vpa = classify_transaction(narration, tx_type, mode, raw_app)

    explicit_cat = str(row["category"]).strip() if row.get("category") else None
    explicit_sub = str(row["subcategory"]).strip() if row.get("subcategory") else None
    if explicit_cat:
        category = explicit_cat
    if row.get("counterparty") or row.get("merchant") or row.get("payer_identifier"):
        counterparty = str(row.get("counterparty") or row.get("merchant") or row.get("payer_identifier")).strip()
    if row.get("vpa"):
        vpa = str(row["vpa"]).strip().lower()

    canon_cat, canon_subcat, _ = classify_hierarchical(
        text=narration,
        counterparty=counterparty,
        direction=tx_type,
        amount=amount,
        explicit_category=explicit_cat,
        explicit_subcategory=explicit_sub,
        source_type="statement_import",
    )

    raw_txn_id = str(
        row.get("txn_id")
        or row.get("txnid")
        or row.get("transaction_id")
        or row.get("transactionid")
        or row.get("wallet_txn_id")
        or row.get("utr")
        or row.get("utr_no")
        or row.get("ref_no")
        or row.get("refno")
        or row.get("ref_no_cheque_no")
        or row.get("chq_ref_no")
        or row.get("chq_refno")
        or row.get("reference")
        or ""
    ).strip()
    if not raw_txn_id:
        digest = hashlib.sha1(f"{date_str}|{amount:.2f}|{tx_type}|{narration}".encode()).hexdigest()[:12]
        raw_txn_id = f"TXN_{date_str.replace('-', '')}_{digest}"

    raw_acc = str(row.get("masked_acc") or row.get("account") or "").strip()
    if not raw_acc:
        masked_acc = "Account Masked"
    elif "X" not in raw_acc.upper() and len(raw_acc) >= 4:
        masked_acc = f"XXXX-XXXX-{raw_acc[-4:]}"
    else:
        masked_acc = raw_acc

    return {
        "txn_id": raw_txn_id[:120],
        "timestamp": dt,
        "date": date_str,
        "amount": to_money(amount),
        "type": tx_type,
        "mode": mode[:30],
        "app": app_name[:50],
        "vpa": vpa[:150] if vpa else None,
        "narration": narration,
        "category": category[:100],
        "canonical_category": canon_cat,
        "subcategory": canon_subcat,
        "counterparty": counterparty[:150],
        "masked_acc": masked_acc[:50],
    }
