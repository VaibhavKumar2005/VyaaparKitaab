import os
from datetime import UTC, datetime
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/vyaapardb")
os.environ.setdefault("ENV", "testing")

from app.main import app
from app.models.user import User
from app.services.auth import get_current_user
from app.services.encryption import blind_index, decrypt_field, encrypt_field
from app.services.invoice_parser import parse_marketplace_receipt_text


def test_encryption_and_blind_index():
    raw_order_id = "404-9876543-1234567"
    ciphertext = encrypt_field(raw_order_id)
    assert ciphertext.startswith("enc_v1:")
    assert raw_order_id not in ciphertext

    decrypted = decrypt_field(ciphertext)
    assert decrypted == raw_order_id

    # Blind index must be deterministic and hash length 64 (HMAC-SHA256 hex)
    bidx_1 = blind_index(raw_order_id)
    bidx_2 = blind_index(raw_order_id)
    assert bidx_1 == bidx_2
    assert len(bidx_1) == 64
    assert raw_order_id not in bidx_1

    # Different inputs produce distinct blind indexes
    bidx_diff = blind_index("404-0000000-0000000")
    assert bidx_1 != bidx_diff


def test_parse_marketplace_receipt_text_amazon():
    amazon_email_snippet = """
    Final Details for Order #404-7123456-7890123
    Order Placed: 23 October 2026
    Amazon.in order number: 404-7123456-7890123
    Order Total: ₹1,499.00
    Payment Method: UPI (Google Pay)
    
    Items Ordered:
    boAt Rockerz 450 Bluetooth On Ear Headphones with Mic (Luscious Black)
    Condition: New
    Sold by: Appario Retail Private Ltd
    """
    res = parse_marketplace_receipt_text(amazon_email_snippet)
    assert res["marketplace"] == "Amazon"
    assert res["order_id"] == "404-7123456-7890123"
    assert res["amount"] == 1499.0
    assert "boAt Rockerz" in (res["items_summary"] or "")
    assert res["confidence"] == "HIGH"


def test_parse_marketplace_receipt_text_flipkart():
    flipkart_text = """
    Your Flipkart order OD30492817264819203 is confirmed.
    Grand Total: Rs. 2,499
    Item: Men Slim Fit Solid Spread Collar Casual Shirt
    """
    res = parse_marketplace_receipt_text(flipkart_text)
    assert res["marketplace"] == "Flipkart"
    assert res["order_id"] == "OD30492817264819203"
    assert res["amount"] == 2499.0
    assert res["confidence"] == "HIGH"


def test_parse_invoice_text_endpoint():
    user = User(id=uuid4(), email="user1@example.com", role="CUSTOMER")
    app.dependency_overrides[get_current_user] = lambda: user
    client = TestClient(app)

    payload = {
        "invoice_text": "Amazon order 402-1112223-3334445 total ₹799.00 on 23-10-2026 for Wireless Mouse"
    }
    response = client.post("/api/v1/purchases/parse-invoice-text", json=payload)
    app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 200
    data = response.json()
    assert data["marketplace"] == "Amazon"
    assert data["order_id"] == "402-1112223-3334445"
    assert data["amount"] == 799.0


def test_ocr_invoice_endpoint(monkeypatch):
    user = User(id=uuid4(), email="ocr-user@example.com", role="CUSTOMER")
    app.dependency_overrides[get_current_user] = lambda: user
    monkeypatch.setattr(
        "app.routers.purchases.extract_invoice_text",
        lambda image_bytes, content_type: (
            "Amazon order 402-1112223-3334445 total ₹799.00 on 23-10-2026"
        ),
    )
    client = TestClient(app)

    try:
        response = client.post(
            "/api/v1/purchases/ocr-invoice",
            files={"file": ("invoice.png", b"test-image", "image/png")},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 200
    data = response.json()
    assert data["extracted_text"].startswith("Amazon order")
    assert data["order_id"] == "402-1112223-3334445"
    assert data["amount"] == 799.0


@pytest.mark.anyio
async def test_personal_purchases_crud_and_isolation():
    """
    Verifies end-to-end CRUD, AES encryption at rest, duplicate blind-index protection,
    and strict multi-tenant isolation so no other user can leak or retrieve the purchase.
    """
    from app.cores.database import SessionLocal, engine
    await engine.dispose()

    user_a = User(
        id=UUID("602a1564-0036-4239-8fd6-b4ac99142721"),
        email=f"usera_{uuid4().hex[:6]}@test.in",
        hashed_password="test_hashed_password_123",
        role="STORE_OWNER",
    )
    user_b = User(
        id=UUID("10f42a49-1e4f-4991-8bae-786704921c2e"),
        email=f"userb_{uuid4().hex[:6]}@test.in",
        hashed_password="test_hashed_password_123",
        role="STORE_OWNER",
    )

    async with SessionLocal() as session:
        for u in (user_a, user_b):
            existing = await session.get(User, u.id)
            if not existing:
                session.add(u)
        await session.commit()

    # Override current user as user_a
    app.dependency_overrides[get_current_user] = lambda: user_a
    transport = httpx.ASGITransport(app=app)

    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Create a purchase today for user_a
            today_iso = datetime.now(UTC).isoformat()
            order_id = f"408-{uuid4().hex[:7]}-{uuid4().hex[:7]}"
            purchase_data = {
                "marketplace": "Amazon",
                "category": "Electronics",
                "amount": 1499.0,
                "currency": "INR",
                "purchased_at": today_iso,
                "order_id": order_id,
                "items_note": "Sony WH-CH520 Wireless Bluetooth Headphones",
                "payment_method": "UPI (Google Pay)",
            }

            create_res = await client.post("/api/v1/purchases", json=purchase_data)
            assert create_res.status_code == 201
            created_item = create_res.json()
            assert created_item["order_id"] == order_id
            assert created_item["items_note"] == "Sony WH-CH520 Wireless Bluetooth Headphones"
            assert created_item["is_encrypted"] is True
            purchase_id = created_item["id"]

            # 2. Duplicate check (same user, same marketplace, same order ID) must return 409
            dup_res = await client.post("/api/v1/purchases", json=purchase_data)
            assert dup_res.status_code == 409

            # 3. User A can list their own purchase
            list_res = await client.get("/api/v1/purchases")
            assert list_res.status_code == 200
            items = list_res.json()
            assert any(it["id"] == purchase_id for it in items)

            # 4. User A analytics reflects today's cost
            analytics_res = await client.get("/api/v1/purchases/analytics")
            assert analytics_res.status_code == 200
            analytics = analytics_res.json()
            assert analytics["today_cost"] >= 1499.0
            assert analytics["total_orders"] >= 1
            assert any(m["marketplace"] == "Amazon" for m in analytics["marketplace_breakdown"])

            # 4.5 Transaction graph verification (Bank -> GPay -> Amazon)
            graph_res = await client.get("/api/v1/purchases/transaction-graph")
            assert graph_res.status_code == 200
            graph_data = graph_res.json()
            assert any(n["id"] == "user_bank" for n in graph_data["nodes"])
            assert any(n["id"] == "gpay" for n in graph_data["nodes"])
            assert any(n["id"] == "mkt_amazon" for n in graph_data["nodes"])
            assert len(graph_data["edges"]) >= 2

            # 4.6 Summary of Payments Made to Others (ML Payee Intelligence)
            summary_res = await client.get("/api/v1/purchases/payments-to-others")
            assert summary_res.status_code == 200
            summary_data = summary_res.json()
            assert summary_data["total_paid_to_others"] >= 1499.0
            assert summary_data["total_transactions"] >= 1
            assert any(p["payee_name"] == "Amazon" for p in summary_data["payee_summary"])
            assert "regression_model" in summary_data["ml_models_used"]

            # 4.7 Store-Specific Graphical Transaction Drill-Down (?store=Amazon)
            drilldown_res = await client.get("/api/v1/purchases/store-drilldown?store=Amazon")
            assert drilldown_res.status_code == 200
            drilldown_data = drilldown_res.json()
            assert drilldown_data["selected_store"] == "Amazon"
            assert drilldown_data["total_spent"] >= 1499.0
            assert drilldown_data["transaction_count"] >= 1
            assert len(drilldown_data["transactions_timeline"]) >= 1
            assert drilldown_data["transactions_timeline"][-1]["cumulative_amount"] == drilldown_data["total_spent"]
            assert any(n["id"] == "store_hub" for n in drilldown_data["store_flow_nodes"])
            assert len(drilldown_data["store_flow_edges"]) >= 2

            # 5. Multitenant isolation: Switch user to User B -> User B must NOT see User A's purchases
            app.dependency_overrides[get_current_user] = lambda: user_b
            bob_list = await client.get("/api/v1/purchases")
            assert bob_list.status_code == 200
            bob_items = bob_list.json()
            assert all(it["id"] != purchase_id for it in bob_items)

            # Clean up created record
            app.dependency_overrides[get_current_user] = lambda: user_a
            del_res = await client.delete(f"/api/v1/purchases/{purchase_id}")
            assert del_res.status_code == 200

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        await engine.dispose()


def test_parse_marketplace_receipt_text_upi_gpay_and_vpa():
    gpay_receipt = """
    Paid ₹350.00 to Blue Tokai Coffee using HDFC Bank
    UPI Ref ID: 431789123456
    Date: 12 Nov 2026
    Receipt sent from googlepay-noreply@google.com
    """
    res = parse_marketplace_receipt_text(gpay_receipt)
    assert res["marketplace"] == "Blue Tokai Coffee"
    assert res["order_id"] == "UPI-431789123456"
    assert res["amount"] == 350.0
    assert res["confidence"] == "HIGH"

    vpa_only = """
    Sent Rs. 925.00
    Recipient VPA: rahul.sharma@okhdfcbank
    UTR: 431711223344
    Support email: support@hdfcbank.co.in
    """
    res_vpa = parse_marketplace_receipt_text(vpa_only)
    assert res_vpa["marketplace"] == "rahul.sharma@okhdfcbank"
    assert res_vpa["order_id"] == "UPI-431711223344"
    assert res_vpa["amount"] == 925.0


def test_ocr_invoice_real_pdf_upload():
    user = User(id=uuid4(), email="pdf-ocr-user@example.com", role="CUSTOMER")
    app.dependency_overrides[get_current_user] = lambda: user
    client = TestClient(app)

    minimal_pdf = (
        b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        b"3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n"
        b"4 0 obj << /Length 100 >>\nstream\nBT\n"
        b"(Paid to Metro Wholesale) Tj\n"
        b"(Amount Paid: Rs. 680.00) Tj\n"
        b"(UPI Transaction ID: 431799112233) Tj\n"
        b"ET\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF\n"
    )
    try:
        response = client.post(
            "/api/v1/purchases/ocr-invoice",
            files={"file": ("upi_receipt.pdf", minimal_pdf, "application/pdf")},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["marketplace"] == "Metro Wholesale"
        assert data["order_id"] == "UPI-431799112233"
        assert data["amount"] == 680.0
    finally:
        app.dependency_overrides.pop(get_current_user, None)


@pytest.mark.anyio
async def test_sms_debits_flow_into_customer_analytics_graph_payees_and_drilldown():
    """
    Verifies streamlined Bank/UPI SMS debits appear automatically across
    `/purchases/analytics`, `/purchases/transaction-graph`,
    `/purchases/payments-to-others`, and `/purchases/store-drilldown`,
    while SMS CREDITs remain excluded from spend metrics.
    """
    from app.cores.database import SessionLocal, engine
    await engine.dispose()

    user = User(
        id=uuid4(),
        email=f"sms_unified_{uuid4().hex[:6]}@test.in",
        hashed_password="test_hashed_password_123",
        role="CUSTOMER",
    )
    async with SessionLocal() as session:
        session.add(user)
        await session.commit()

    today_str = datetime.now(UTC).strftime("%d-%b-%y")
    app.dependency_overrides[get_current_user] = lambda: user
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            sms_res = await client.post(
                "/api/v1/banking/sms-import",
                json={
                    "dry_run": False,
                    "raw_text": "\n\n".join(
                        [
                            f"AD-HDFCBK: Sent Rs.485.50 From HDFC Bank A/C *4821 To SWIGGY On {today_str} Ref 439900112233",
                            f"AX-AXISBK: INR 2500.00 credited to A/c no. XX9912 on {today_str}. Info- UPI/CR/439900445566/RAHUL SHARMA",
                        ]
                    ),
                },
            )
            assert sms_res.status_code == 200, sms_res.text

            analytics = (await client.get("/api/v1/purchases/analytics")).json()
            assert analytics["today_cost"] == pytest.approx(485.5)
            assert analytics["total_orders"] == 1
            assert any(m["marketplace"] == "SWIGGY" for m in analytics["marketplace_breakdown"])

            graph = (await client.get("/api/v1/purchases/transaction-graph")).json()
            assert graph["total_routed_volume"] == pytest.approx(485.5)
            assert any(n["label"] == "SWIGGY" for n in graph["nodes"])

            payees = (await client.get("/api/v1/purchases/payments-to-others")).json()
            assert payees["total_paid_to_others"] == pytest.approx(485.5)
            assert any(p["payee_name"] == "SWIGGY" for p in payees["payee_summary"])

            drill = (await client.get("/api/v1/purchases/store-drilldown?store=SWIGGY")).json()
            assert drill["selected_store"] == "SWIGGY"
            assert drill["total_spent"] == pytest.approx(485.5)
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        await engine.dispose()
