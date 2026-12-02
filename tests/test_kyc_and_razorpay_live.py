"""
Regression tests for:
  1. Pluggable Merchant KYC service (GSTIN Luhn Mod-36 checksum, live RBI IFSC lookup,
     Cashfree/Setu adapters, and fail-closed production security validation).
  2. Live/Test-mode Razorpay HMAC-SHA256 checkout + webhook settlement & idempotency.
  3. Modularized statement_importer backwards-compatible exports.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from decimal import Decimal
from typing import Any, Self
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select

os.environ.setdefault("DATABASE_URL", "postgresql://postgres@localhost:5432/vyaapardb")
os.environ.setdefault("ENV", "testing")

from app.cores.config import Settings, settings
from app.cores.database import SessionLocal, engine
from app.main import app
from app.models.business import Business, Customer, Product
from app.models.transaction import Invoice
from app.models.user import User
from app.services.auth import get_current_user
from app.services.kyc import verify_gstin, verify_merchant_kyc
from app.services.payment import payment_service
from app.services.statement_importer import (
    PDFPasswordRequiredError,
    _clean_amount,
    _extract_text_from_pdf_bytes,
    _parse_google_takeout_html,
    build_sample_statement_pdf_bytes,
    classify_transaction,
    parse_statement_bytes,
)


def test_gstin_checksum_rejects_bad_check_digit_and_uses_live_timestamp() -> None:
    bad = verify_gstin("27AABCU9603R1ZM")
    assert bad["valid"] is False
    assert "checksum" in bad["error"].lower()

    good = verify_gstin("27AAPFU0939F1ZV")
    assert good["valid"] is True
    assert good["state_name"] == "Maharashtra"
    assert good["pan"] == "AAPFU0939F"
    assert good["checksum_valid"] is True
    assert good["verified_at"] != "2026-10-31T00:00:00Z"


def test_production_config_requires_credentials_for_live_kyc_providers() -> None:
    cfg = Settings(
        ENV="production",
        SECRET_KEY="s" * 40,
        ENCRYPTION_KEY="e" * 44,
        ALLOWED_ORIGINS="https://app.example.com",
        OTP_PROVIDER="smtp_email",
        KYC_PROVIDER="cashfree",
        KYC_CLIENT_ID="",
        KYC_CLIENT_SECRET="",
    )
    with pytest.raises(ValueError, match="KYC_CLIENT_ID"):
        cfg.validate_production_security()


@pytest.mark.anyio
async def test_kyc_endpoint_local_ifsc_enrichment_and_bad_checksum(monkeypatch: pytest.MonkeyPatch) -> None:
    await engine.dispose()
    owner = User(id=uuid4(), email=f"kyc_owner_{uuid4().hex[:6]}@test.in", role="STORE_OWNER", hashed_password="x")
    async with SessionLocal() as db:
        db.add(owner)
        await db.flush()
        db.add(Business(id=uuid4(), owner_id=owner.id, name="KYC Mart"))
        await db.commit()

    monkeypatch.setattr(settings, "KYC_PROVIDER", "local")
    app.dependency_overrides[get_current_user] = lambda: owner

    async def fake_ifsc_ok(ifsc: str) -> dict[str, Any]:
        return {
            "not_found": False,
            "bank_name": "HDFC Bank",
            "branch": "CONNAUGHT PLACE",
            "city": "NEW DELHI",
            "state": "DELHI",
            "imps_supported": True,
            "upi_supported": True,
        }

    async def fake_ifsc_missing(ifsc: str) -> dict[str, Any]:
        return {"not_found": True}

    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # 1. Invalid GSTIN checksum returns 400
            bad_res = await client.post(
                "/api/v1/auth/business/verify-kyc",
                json={"gstin": "27AABCU9603R1ZM", "bank_account": "112233445566", "ifsc": "HDFC0001234"},
            )
            assert bad_res.status_code == 400

            # 2. Valid checksum + live RBI IFSC lookup enriches branch/city cleanly
            monkeypatch.setattr("app.services.kyc.lookup_ifsc_details", fake_ifsc_ok)
            ok_res = await client.post(
                "/api/v1/auth/business/verify-kyc",
                json={"gstin": "27AAPFU0939F1ZV", "bank_account": "112233445566", "ifsc": "HDFC0001234"},
            )
            assert ok_res.status_code == 200, ok_res.text
            data = ok_res.json()
            assert data["status"] == "FORMAT_AND_IFSC_VERIFIED"
            assert data["checks"]["gstin_checksum"] is True
            assert data["checks"]["ifsc_live_registry"] is True
            assert data["checks"]["penny_drop"] == "NOT_CHECKED"
            assert data["bank_settlement"]["branch"] == "CONNAUGHT PLACE"
            assert data["bank_settlement"]["upi_supported"] is True

            # 3. Unknown IFSC in RBI registry returns 400
            monkeypatch.setattr("app.services.kyc.lookup_ifsc_details", fake_ifsc_missing)
            not_found_res = await client.post(
                "/api/v1/auth/business/verify-kyc",
                json={"gstin": "27AAPFU0939F1ZV", "bank_account": "112233445566", "ifsc": "HDFC0999999"},
            )
            assert not_found_res.status_code == 400
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        await engine.dispose()


@pytest.mark.anyio
async def test_kyc_cashfree_and_setu_adapters_and_missing_creds_fail_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    # Missing credentials must raise RuntimeError (never fake verified status)
    monkeypatch.setattr(settings, "KYC_PROVIDER", "cashfree")
    monkeypatch.setattr(settings, "KYC_CLIENT_ID", "")
    monkeypatch.setattr(settings, "KYC_CLIENT_SECRET", "")
    with pytest.raises(RuntimeError, match="KYC_CLIENT_ID"):
        await verify_merchant_kyc("27AAPFU0939F1ZV", "112233445566", "HDFC0001234")

    # Mocked Cashfree Verification Suite v2 response
    class _MockResp:
        def __init__(self, payload: dict[str, Any], status_code: int = 200) -> None:
            self._payload = payload
            self.status_code = status_code
            self.text = json.dumps(payload)

        def json(self) -> dict[str, Any]:
            return self._payload

    class _MockClient:
        def __init__(self, responses: dict[str, dict[str, Any]]) -> None:
            self._responses = responses

        async def __aenter__(self) -> Self:
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        async def post(self, url: str, **kwargs: Any) -> _MockResp:
            for key, payload in self._responses.items():
                if url.endswith(key):
                    return _MockResp(payload)
            return _MockResp({"error": "unexpected url"}, status_code=404)

    monkeypatch.setattr(settings, "KYC_CLIENT_ID", "cf_id")
    monkeypatch.setattr(settings, "KYC_CLIENT_SECRET", "cf_secret")
    monkeypatch.setattr(
        "app.services.kyc.httpx.AsyncClient",
        lambda **kw: _MockClient(
            {
                "/verification/gstin": {
                    "valid": True,
                    "legal_name_of_business": "BHARAT TRADERS LLP",
                    "taxpayer_type": "Regular",
                    "gst_in_status": "Active",
                },
                "/verification/bank-account/sync": {
                    "account_status": "VALID",
                    "bank_name": "HDFC BANK",
                    "branch": "MUMBAI MAIN",
                    "city": "MUMBAI",
                    "name_at_bank": "BHARAT TRADERS LLP",
                },
            }
        ),
    )
    cf_res = await verify_merchant_kyc("27AAPFU0939F1ZV", "112233445566", "HDFC0001234")
    assert cf_res["status"] == "VERIFIED"
    assert cf_res["provider"] == "cashfree"
    assert cf_res["checks"]["gstin_live_portal"] is True
    assert cf_res["checks"]["penny_drop"] == "VERIFIED"
    assert cf_res["gst_details"]["legal_name"] == "BHARAT TRADERS LLP"
    assert cf_res["bank_settlement"]["beneficiary_name"] == "BHARAT TRADERS LLP"

    # Mocked Setu adapter
    monkeypatch.setattr(settings, "KYC_PROVIDER", "setu")
    monkeypatch.setattr(
        "app.services.kyc.httpx.AsyncClient",
        lambda **kw: _MockClient(
            {
                "/api/verify/gstin": {"data": {"sts": "Active", "lgnm": "SETU ENTERPRISES", "dty": "Regular"}},
                "/api/verify/ban": {"data": {"accountExists": True, "bankName": "SBI", "name": "SETU ENTERPRISES"}},
            }
        ),
    )
    setu_res = await verify_merchant_kyc("27AAPFU0939F1ZV", "112233445566", "SBIN0000456")
    assert setu_res["status"] == "VERIFIED"
    assert setu_res["provider"] == "setu"
    assert setu_res["gst_details"]["legal_name"] == "SETU ENTERPRISES"


@pytest.mark.anyio
async def test_razorpay_hmac_webhook_settlement_idempotency_and_forged_rejection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """
    Verifies real HMAC-SHA256 Razorpay webhook verification when PAYMENT_WEBHOOK_SECRET is set:
      - Rejects sandbox bypass tokens (`dummy_signature`) and forged HMACs
      - Settles open invoice exactly once when signed with valid HMAC-SHA256
      - Skips duplicate webhook event delivery without double-crediting `paid_amount`
    """
    await engine.dispose()
    wh_secret = "whsec_test_live_987654321"
    key_secret = "rzp_test_secret_123456"

    owner = User(id=uuid4(), email=f"rzp_owner_{uuid4().hex[:6]}@test.in", role="STORE_OWNER", hashed_password="x")
    async with SessionLocal() as db:
        db.add(owner)
        await db.flush()
        biz = Business(id=uuid4(), owner_id=owner.id, name="Razorpay Live Store")
        db.add(biz)
        await db.flush()
        prod = Product(id=uuid4(), business_id=biz.id, name="Rice Bag", selling_price=Decimal("500.00"), stock_qty=10)
        cust = Customer(id=uuid4(), business_id=biz.id, name="UPI Customer")
        db.add_all([prod, cust])
        await db.flush()
        inv = Invoice(
            id=uuid4(),
            business_id=biz.id,
            customer_id=cust.id,
            invoice_number=f"RZP-{uuid4().hex[:6]}",
            type="SALE",
            status="CONFIRMED",
            subtotal=Decimal("500.00"),
            tax_amount=Decimal("25.00"),
            total_amount=Decimal("525.00"),
            paid_amount=Decimal("0.00"),
            payment_method="UPI",
            pending_order_id="order_live_test_001",
            pending_order_amount=Decimal("525.00"),
        )
        db.add(inv)
        await db.commit()
        inv_id = inv.id

    monkeypatch.setattr(settings, "PAYMENT_GATEWAY", "razorpay")
    monkeypatch.setattr(settings, "PAYMENT_KEY_SECRET", key_secret)
    monkeypatch.setattr(settings, "PAYMENT_WEBHOOK_SECRET", wh_secret)
    monkeypatch.setattr(payment_service, "gateway", "razorpay")
    monkeypatch.setattr(payment_service, "key_secret", key_secret)
    monkeypatch.setattr(payment_service, "webhook_secret", wh_secret)

    # Checkout signature verification must enforce real HMAC-SHA256
    valid_checkout_sig = hmac.new(
        key_secret.encode("utf-8"),
        b"order_live_test_001|pay_live_001",
        hashlib.sha256,
    ).hexdigest()
    assert payment_service.verify_payment_signature("order_live_test_001", "pay_live_001", valid_checkout_sig) is True
    assert payment_service.verify_payment_signature("order_live_test_001", "pay_live_001", "sandbox_valid") is False

    payload_dict = {
        "id": f"evt_live_{uuid4().hex[:10]}",
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": f"pay_live_{uuid4().hex[:10]}",
                    "order_id": "order_live_test_001",
                    "amount": 52500,
                    "currency": "INR",
                    "status": "captured",
                    "method": "upi",
                    "vpa": "buyer@okhdfcbank",
                    "notes": {"invoice_id": str(inv_id)},
                }
            }
        },
    }
    raw_body = json.dumps(payload_dict).encode("utf-8")
    valid_wh_sig = hmac.new(wh_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # 1. Sandbox bypass token MUST be rejected once real webhook secret is configured
        bypass_res = await client.post(
            "/api/v1/payments/webhook",
            content=raw_body,
            headers={"Content-Type": "application/json", "X-Razorpay-Signature": "dummy_signature"},
        )
        assert bypass_res.status_code == 400

        # 2. Valid HMAC-SHA256 signature settles the invoice cleanly
        ok_res = await client.post(
            "/api/v1/payments/webhook",
            content=raw_body,
            headers={"Content-Type": "application/json", "X-Razorpay-Signature": valid_wh_sig},
        )
        assert ok_res.status_code == 200, ok_res.text
        assert ok_res.json()["status"] == "success"

        # 3. Duplicate replay is idempotently skipped with zero double-credit
        dup_res = await client.post(
            "/api/v1/payments/webhook",
            content=raw_body,
            headers={"Content-Type": "application/json", "X-Razorpay-Signature": valid_wh_sig},
        )
        assert dup_res.status_code == 200
        assert dup_res.json()["status"] == "skipped"

    async with SessionLocal() as db:
        refreshed = (await db.execute(select(Invoice).where(Invoice.id == inv_id))).scalar_one()
        assert refreshed.status == "PAID"
        assert refreshed.paid_amount == Decimal("525.00")

    await engine.dispose()


def test_modular_statement_importer_reexports_work_seamlessly() -> None:
    sample_pdf = build_sample_statement_pdf_bytes()
    extracted = _extract_text_from_pdf_bytes(sample_pdf)
    assert "UPI/CR/" in extracted

    rows = parse_statement_bytes(sample_pdf, filename="sample.pdf")
    assert len(rows) == 12
    assert _clean_amount("₹1,250.50") == Decimal("1250.50")
    assert issubclass(PDFPasswordRequiredError, ValueError)

    cat, cp, app_name, vpa = classify_transaction(
        "UPI/DR/123456/Swiggy Food/OKHDFCBANK/swiggy@okhdfcbank", "DEBIT", "UPI"
    )
    assert cp == "Swiggy Food"
    assert app_name == "Google Pay"
    assert vpa == "swiggy@okhdfcbank"
    assert cat

    takeout_html = (
        "<html><body><div>Paid ₹450.00 to Blue Tokai using HDFC Account XXXX1234</div>"
        "<div>Nov 24, 2026, 10:15:00 AM IST</div><div>Transaction ID: T20261124001</div></body></html>"
    )
    t_rows = _parse_google_takeout_html(takeout_html)
    assert len(t_rows) == 1
    assert t_rows[0]["amount"] == Decimal("450.00")
