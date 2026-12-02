"""
Real Outside Bank & UPI Statement Importer (PDF, CSV, TSV, JSON & Google Takeout HTML).

Delegates format parsing and row normalization to focused modules:
  - `statement_normalizer.py`: currency/date parsing, column normalization, UPI classification
  - `statement_pdf.py`: in-memory pypdf decryption, layout extraction, bank/wallet PDF parsers
  - `statement_takeout.py`: Google Pay `My Activity.html` Takeout parser

Persists normalized rows idempotently into PostgreSQL `bank_transactions` and
`unified_transactions`, and computes personal spending breakdowns.
"""
from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.cores.money import HUNDRED, ZERO, money_to_float, to_money
from app.models.banking_consent import BankTransaction
from app.models.unified_transaction import UnifiedTransaction
from app.services.classifier import build_category_tree, classify_hierarchical
from app.services.statement_normalizer import (
    _clean_amount,
    _clean_col_key,
    _normalize_row,
    _parse_date,
    _strip_parenthetical,
    classify_transaction,
)
from app.services.statement_pdf import (
    PDFPasswordRequiredError,
    _extract_text_from_pdf_bytes,
    _iter_pdf_raw_streams,
    _parse_multiline_bank_pdf_rows,
    _parse_pdf_statement_text,
    _parse_phonepe_paytm_pdf_blocks,
    build_sample_statement_pdf_bytes,
)
from app.services.statement_takeout import _parse_google_takeout_html
from app.services.unified_ledger import sync_bank_rows_to_unified

__all__ = [
    "PDFPasswordRequiredError",
    "_clean_amount",
    "_clean_col_key",
    "_extract_text_from_pdf_bytes",
    "_iter_pdf_raw_streams",
    "_normalize_row",
    "_parse_date",
    "_parse_google_takeout_html",
    "_parse_multiline_bank_pdf_rows",
    "_parse_pdf_statement_text",
    "_parse_phonepe_paytm_pdf_blocks",
    "_strip_parenthetical",
    "build_sample_statement_pdf_bytes",
    "classify_transaction",
    "clear_imported_transactions",
    "get_personal_spending_analytics",
    "import_statement_transactions",
    "parse_statement_bytes",
]

_DATE_HEADERS = {"date", "txn_date", "transaction_date", "tran_date", "value_date", "value_dt", "timestamp", "time"}
_DESC_HEADERS = {
    "narration",
    "description",
    "particulars",
    "transaction_particulars",
    "transaction_details",
    "transaction_remarks",
    "remarks",
    "title",
    "merchant",
    "paid_to",
}
_AMT_HEADERS = {
    "amount",
    "transaction_amount",
    "value",
    "debit",
    "credit",
    "withdrawal",
    "withdrawal_amt",
    "withdrawal_amount",
    "deposit",
    "deposit_amt",
    "deposit_amount",
    "dr",
    "cr",
    "debit_amount",
    "credit_amount",
}


def parse_statement_bytes(
    content: bytes,
    filename: str = "statement.csv",
    pdf_password: str | None = None,
) -> list[dict[str, Any]]:
    if not content:
        return []

    is_pdf = filename.lower().endswith(".pdf") or content.lstrip().startswith(b"%PDF")
    if is_pdf:
        pdf_text = _extract_text_from_pdf_bytes(content, password=pdf_password)
        pdf_rows = _parse_pdf_statement_text(pdf_text)
        return pdf_rows if pdf_rows else []

    text = content.decode("utf-8-sig", errors="replace").strip()
    if not text:
        return []

    low_name = filename.lower()
    low_head = text[:120].lstrip().lower()
    if low_name.endswith((".html", ".htm")) or low_head.startswith(("<!doctype", "<html")):
        takeout_rows = _parse_google_takeout_html(text)
        if takeout_rows:
            return takeout_rows

    rows: list[dict[str, Any]] = []
    if low_name.endswith(".json") or text.startswith(("[", "{")):
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            raw_list = (
                parsed.get("transactions")
                or parsed.get("data")
                or parsed.get("items")
                or parsed.get("records")
                or []
            )
        elif isinstance(parsed, list):
            raw_list = parsed
        else:
            raw_list = []
        for idx, item in enumerate(raw_list):
            if isinstance(item, dict):
                norm = _normalize_row(item, idx)
                if norm:
                    rows.append(norm)
        return rows

    # CSV / TSV parsing (handles preamble lines & tab/comma/semicolon exports from SBI/HDFC/ICICI/Axis/Paytm)
    lines = [line for line in text.splitlines() if line.strip()]
    header_idx = 0
    detected_delim = ","
    for i, line in enumerate(lines[:25]):
        found_header = False
        for delim in ("\t", ",", ";", "|"):
            if delim not in line:
                continue
            try:
                cells = next(csv.reader([line], delimiter=delim))
            except csv.Error:
                continue
            if len(cells) < 3:
                continue
            norm_cells = {_clean_col_key(c) for c in cells if c.strip()}
            has_date = bool(norm_cells & _DATE_HEADERS)
            has_desc = bool(norm_cells & _DESC_HEADERS)
            has_amt = bool(norm_cells & _AMT_HEADERS)
            if (has_date and has_amt) or (has_date and has_desc and len(cells) >= 3):
                header_idx = i
                detected_delim = delim
                found_header = True
                break
        if found_header:
            break

    csv_text = "\n".join(lines[header_idx:])
    reader = csv.DictReader(io.StringIO(csv_text), delimiter=detected_delim)
    for idx, raw_row in enumerate(reader):
        norm = _normalize_row(raw_row, idx)
        if norm:
            rows.append(norm)
    return rows


async def import_statement_transactions(
    db: AsyncSession,
    user_id: uuid.UUID | str,
    parsed_rows: list[dict[str, Any]],
    source: str = "statement_import",
) -> dict[str, Any]:
    uid = uuid.UUID(str(user_id)) if not isinstance(user_id, uuid.UUID) else user_id
    if not parsed_rows:
        return {"imported_count": 0, "credits_count": 0, "debits_count": 0}

    now = datetime.now(UTC)
    credits_count = 0
    debits_count = 0

    for item in parsed_rows:
        amt_dec = to_money(item["amount"])
        if item["type"] == "CREDIT":
            credits_count += 1
        else:
            debits_count += 1

        stmt = (
            pg_insert(BankTransaction)
            .values(
                id=uuid.uuid4(),
                user_id=uid,
                txn_id=item["txn_id"],
                timestamp=item["timestamp"],
                date=item["date"],
                amount=amt_dec,
                type=item["type"],
                mode=item["mode"],
                app=item["app"],
                vpa=item["vpa"],
                narration=item["narration"],
                category=item["category"],
                counterparty=item["counterparty"],
                masked_acc=item["masked_acc"],
                source=source,
                created_at=now,
            )
            .on_conflict_do_update(
                constraint="uq_bank_transactions_user_txn",
                set_={
                    "amount": amt_dec,
                    "type": item["type"],
                    "mode": item["mode"],
                    "app": item["app"],
                    "vpa": item["vpa"],
                    "narration": item["narration"],
                    "category": item["category"],
                    "counterparty": item["counterparty"],
                },
            )
        )
        await db.execute(stmt)

    await sync_bank_rows_to_unified(
        db,
        uid,
        [{**item, "source": source} for item in parsed_rows],
        commit=False,
    )

    await db.commit()
    return {
        "imported_count": len(parsed_rows),
        "credits_count": credits_count,
        "debits_count": debits_count,
    }


async def get_personal_spending_analytics(
    db: AsyncSession,
    user_id: uuid.UUID | str,
) -> dict[str, Any]:
    uid = uuid.UUID(str(user_id)) if not isinstance(user_id, uuid.UUID) else user_id
    res = await db.execute(
        select(BankTransaction)
        .where(BankTransaction.user_id == uid)
        .order_by(BankTransaction.timestamp.desc())
    )
    rows = res.scalars().all()

    total_spent = ZERO
    total_received = ZERO
    debits_count = 0
    credits_count = 0

    by_category: dict[str, dict[str, Any]] = {}
    by_app: dict[str, dict[str, Any]] = {}
    by_month: dict[str, dict[str, Any]] = {}
    transactions_out: list[dict[str, Any]] = []

    for r in rows:
        amt_dec = to_money(r.amount)
        month_key = r.date[:7] if r.date and len(r.date) >= 7 else r.timestamp.strftime("%Y-%m")
        if month_key not in by_month:
            by_month[month_key] = {"month": month_key, "spent": ZERO, "received": ZERO, "count": 0}
        by_month[month_key]["count"] += 1

        if r.type == "DEBIT":
            total_spent += amt_dec
            debits_count += 1
            by_month[month_key]["spent"] += amt_dec

            cat = r.category or "General"
            if cat not in by_category:
                by_category[cat] = {"category": cat, "amount": ZERO, "count": 0}
            by_category[cat]["amount"] += amt_dec
            by_category[cat]["count"] += 1

            app_key = r.app or "UPI"
            if app_key not in by_app:
                by_app[app_key] = {"app": app_key, "amount": ZERO, "count": 0}
            by_app[app_key]["amount"] += amt_dec
            by_app[app_key]["count"] += 1
        else:
            total_received += amt_dec
            credits_count += 1
            by_month[month_key]["received"] += amt_dec

        transactions_out.append(
            {
                "txn_id": r.txn_id,
                "timestamp": r.timestamp.isoformat(),
                "date": r.date,
                "amount": money_to_float(amt_dec),
                "type": r.type,
                "mode": r.mode,
                "app": r.app,
                "vpa": r.vpa,
                "narration": r.narration,
                "category": r.category,
                "subcategory": classify_hierarchical(
                    text=r.narration,
                    counterparty=r.counterparty,
                    direction=r.type,
                    explicit_category=r.category,
                    source_type=r.source or "statement_import",
                )[1],
                "counterparty": r.counterparty,
                "masked_acc": r.masked_acc,
                "source": r.source,
            }
        )

    debit_tree_records = [
        {
            "category": classify_hierarchical(
                text=t["narration"],
                counterparty=t["counterparty"],
                direction=t["type"],
                explicit_category=t["category"],
                source_type=t["source"] or "statement_import",
            )[0],
            "subcategory": t["subcategory"],
            "amount": t["amount"],
        }
        for t in transactions_out
        if t["type"] == "DEBIT"
    ]
    _, hierarchy_tree = build_category_tree(debit_tree_records)

    spent_denom = total_spent if total_spent > ZERO else Decimal("1.00")
    cat_list = [
        {
            "category": c["category"],
            "amount": money_to_float(c["amount"]),
            "count": c["count"],
            "percentage": round(float((c["amount"] / spent_denom) * HUNDRED), 1),
        }
        for c in sorted(by_category.values(), key=lambda x: x["amount"], reverse=True)
    ]

    app_list = [
        {
            "app": a["app"],
            "amount": money_to_float(a["amount"]),
            "count": a["count"],
            "percentage": round(float((a["amount"] / spent_denom) * HUNDRED), 1),
        }
        for a in sorted(by_app.values(), key=lambda x: x["amount"], reverse=True)
    ]

    month_list = [
        {
            "month": m["month"],
            "spent": money_to_float(m["spent"]),
            "received": money_to_float(m["received"]),
            "count": m["count"],
        }
        for m in sorted(by_month.values(), key=lambda x: x["month"])
    ]

    return {
        "has_imported_data": len(rows) > 0,
        "total_spent": money_to_float(total_spent),
        "total_received": money_to_float(total_received),
        "net_cashflow": money_to_float(total_received - total_spent),
        "debits_count": debits_count,
        "credits_count": credits_count,
        "category_breakdown": cat_list,
        "category_tree": hierarchy_tree,
        "app_breakdown": app_list,
        "monthly_trend": month_list,
        "transactions": transactions_out,
    }


async def clear_imported_transactions(
    db: AsyncSession,
    user_id: uuid.UUID | str,
) -> dict[str, Any]:
    uid = uuid.UUID(str(user_id)) if not isinstance(user_id, uuid.UUID) else user_id
    await db.execute(delete(BankTransaction).where(BankTransaction.user_id == uid))
    await db.execute(
        delete(UnifiedTransaction).where(
            UnifiedTransaction.user_id == uid,
            UnifiedTransaction.source_type.like("statement_import%")
            | UnifiedTransaction.source_type.like("upi_bridge%")
            | UnifiedTransaction.source_type.like("account_aggregator%"),
        )
    )
    await db.commit()
    return {"status": "cleared"}
