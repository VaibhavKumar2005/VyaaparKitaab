"""Zero-dependency HTML parser for Google Pay My Activity.html Takeout exports."""
from __future__ import annotations

import re
from html.parser import HTMLParser
from typing import Any

from app.services.statement_normalizer import _normalize_row


class _HTMLTextExtractor(HTMLParser):
    """Lightweight stdlib HTML-to-lines extractor for Google Takeout My Activity.html."""

    _BLOCK_END_TAGS = frozenset({"br", "p", "div", "li", "tr", "td", "h1", "h2", "h3", "h4", "h5", "h6"})

    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        low = tag.lower()
        if low in ("script", "style"):
            self._skip_depth += 1
        elif low == "br" and self._skip_depth == 0:
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        low = tag.lower()
        if low in ("script", "style"):
            self._skip_depth = max(0, self._skip_depth - 1)
        elif low in self._BLOCK_END_TAGS and self._skip_depth == 0:
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._chunks.append(data)

    def get_lines(self) -> list[str]:
        raw_text = "".join(self._chunks).replace("\u202f", " ").replace("\xa0", " ")
        return [re.sub(r"\s+", " ", ln).strip() for ln in raw_text.splitlines() if ln.strip()]


_TAKEOUT_ACTION_RE = re.compile(
    r"^(Paid|Sent|Received) (?:₹|Rs\.?|INR) ?([0-9][0-9,]{0,15}(?:\.[0-9]{1,2})?)"
    r"(?: (?:to|from) ([^\n]{1,120}?))?(?: using ([^\n]{1,120}))?$",
    re.IGNORECASE,
)
_TAKEOUT_DATE_RE = re.compile(
    r"^(?:[A-Z][a-z]{2} \d{1,2}, \d{4}|\d{1,2} [A-Z][a-z]{2} \d{4}|\d{4}-\d{2}-\d{2})"
)
_TAKEOUT_TXN_ID_RE = re.compile(
    r"\b(?:Transaction ID|UPI Ref(?: No)?)(?: ?[:\-] ?| )([A-Za-z0-9._-]{6,64})\b",
    re.IGNORECASE,
)
_TAKEOUT_ACC_TAIL_RE = re.compile(r"(?:[x*]{3,16}|Account [x*\d]{0,16})(\d{4})\b", re.IGNORECASE)


def _parse_google_takeout_html(html_text: str) -> list[dict[str, Any]]:
    """Parse Google Pay My Activity.html from Google Takeout without third-party libs or creds."""
    parser = _HTMLTextExtractor()
    parser.feed(html_text)
    parser.close()
    lines = parser.get_lines()

    rows: list[dict[str, Any]] = []
    idx = 0
    while idx < len(lines):
        line = lines[idx]
        match = _TAKEOUT_ACTION_RE.match(line)
        if not match:
            idx += 1
            continue

        verb = match.group(1).lower()
        amount = match.group(2)
        counterparty = (match.group(3) or "").strip()
        payment_method_hint = (match.group(4) or "").strip()
        date_val = ""
        txn_id = ""
        status_failed = False

        lookahead = idx + 1
        while lookahead < min(len(lines), idx + 7):
            nxt = lines[lookahead]
            if _TAKEOUT_ACTION_RE.match(nxt) or nxt.lower() in ("google pay", "paytm"):
                break
            if not date_val and _TAKEOUT_DATE_RE.match(nxt):
                date_val = nxt
            txn_m = _TAKEOUT_TXN_ID_RE.search(nxt)
            if txn_m and not txn_id:
                txn_id = txn_m.group(1)
            if re.search(r"\b(?:failed|declined|cancelled)\b", nxt, re.IGNORECASE):
                status_failed = True
            lookahead += 1

        if not status_failed:
            acc_match = _TAKEOUT_ACC_TAIL_RE.search(payment_method_hint or line)
            masked_acc = f"XXXX-XXXX-{acc_match.group(1)}" if acc_match else "Account Masked"
            scrubbed_narration = re.sub(r"\b\d{10,18}\b", masked_acc, line)
            norm = _normalize_row(
                {
                    "date": date_val,
                    "narration": scrubbed_narration,
                    "amount": amount,
                    "type": "CREDIT" if verb == "received" else "DEBIT",
                    "mode": "UPI",
                    "app": "Google Pay",
                    "counterparty": counterparty or None,
                    "txn_id": txn_id or None,
                    "masked_acc": masked_acc,
                },
                len(rows),
            )
            if norm:
                rows.append(norm)

        idx = max(idx + 1, lookahead)

    return rows
