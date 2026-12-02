import asyncio
import inspect
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.cores.database import get_db
from app.models.business import Business, Customer
from app.models.purchase import PersonalPurchase
from app.models.user import User
from app.schemas.purchase import (
    CategoryBreakdownItem,
    DailySpendingItem,
    MarketplaceBreakdownItem,
    OCRInvoiceResponse,
    OCRPurchaseResponse,
    OutgoingPaymentsSummaryResponse,
    ParsedInvoiceResponse,
    ParseInvoiceTextRequest,
    PersonalSpendingAnalytics,
    PurchaseCreate,
    PurchaseRead,
    StoreDrilldownResponse,
    TransactionGraphEdge,
    TransactionGraphNode,
    TransactionGraphResponse,
)
from app.services.auth import get_current_user
from app.services.encryption import blind_index
from app.services.invoice_parser import parse_marketplace_receipt_text
from app.services.ml_models import (
    get_store_transaction_drilldown,
    summarize_payments_made_to_others,
)
from app.services.ocr import MAX_IMAGE_BYTES, extract_invoice_text, get_ocr_capabilities
from app.services.unified_ledger import (
    delete_unified_source,
    query_unified_transactions,
    sync_personal_purchase_to_unified,
)

router = APIRouter(prefix="/purchases", tags=["purchases"])


@router.post("", response_model=PurchaseRead, status_code=status.HTTP_201_CREATED)
async def create_purchase(
    payload: PurchaseCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Records a personal marketplace purchase (Amazon, Flipkart, etc.).
    Fields like order_id and items_note are encrypted at rest with AES-128 Fernet.
    Enforces strict user isolation and duplicate check via HMAC blind index.
    """
    if payload.customer_id is not None and payload.business_id is None:
        raise HTTPException(status_code=400, detail="business_id is required when customer_id is provided")
    if payload.business_id is not None:
        business_res = await db.execute(
            select(Business).where(Business.id == payload.business_id, Business.owner_id == user.id)
        )
        if business_res.scalar_one_or_none() is None:
            raise HTTPException(status_code=403, detail="Not authorized for this business")
    if payload.customer_id is not None:
        customer_res = await db.execute(
            select(Customer).where(
                Customer.id == payload.customer_id,
                Customer.business_id == payload.business_id,
            )
        )
        if customer_res.scalar_one_or_none() is None:
            raise HTTPException(status_code=400, detail="Customer does not belong to the selected business")

    bidx = blind_index(payload.order_id)
    dup_check = await db.execute(
        select(PersonalPurchase).where(
            PersonalPurchase.user_id == user.id,
            PersonalPurchase.marketplace == payload.marketplace.strip(),
            PersonalPurchase.order_id_bidx == bidx,
        )
    )
    if dup_check.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Order '{payload.order_id}' on {payload.marketplace} is already recorded.",
        )

    purchase = PersonalPurchase(
        user_id=user.id,
        business_id=payload.business_id,
        customer_id=payload.customer_id,
        marketplace=payload.marketplace.strip(),
        category=payload.category.strip() or "Shopping",
        amount=payload.amount,
        currency=payload.currency,
        purchased_at=payload.purchased_at,
        order_id=payload.order_id,
        order_id_bidx=bidx,
        items_note=payload.items_note,
        payment_method=payload.payment_method,
    )
    db.add(purchase)
    await db.flush()
    await sync_personal_purchase_to_unified(
        db,
        purchase,
        subcategory=payload.subcategory,
        commit=False,
    )
    await db.commit()
    await db.refresh(purchase)
    return purchase


@router.get("", response_model=list[PurchaseRead])
async def list_purchases(
    marketplace: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Returns user-scoped personal purchases with decrypted fields.
    Strictly isolated: users cannot retrieve or leak other tenants' data.
    """
    stmt = select(PersonalPurchase).where(PersonalPurchase.user_id == user.id)
    if marketplace:
        stmt = stmt.where(PersonalPurchase.marketplace.ilike(f"%{marketplace.strip()}%"))
    stmt = stmt.order_by(PersonalPurchase.purchased_at.desc(), PersonalPurchase.created_at.desc())
    stmt = stmt.limit(limit).offset(offset)
    res = await db.execute(stmt)
    return list(res.scalars().all())


def _parse_iso_utc(raw: str | None, fallback: datetime) -> datetime:
    if not raw:
        return fallback
    try:
        dt = datetime.fromisoformat(raw)
        return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    except ValueError:
        return fallback


def _resolve_gateway_node(raw_gw: str) -> tuple[str, str]:
    low = raw_gw.lower()
    if "google" in low or "gpay" in low:
        return "gpay", "Google Pay UPI"
    if "phonepe" in low:
        return "phonepe", "PhonePe UPI"
    if "paytm" in low:
        return "paytm", "Paytm UPI"
    if "hdfc" in low:
        return "hdfc_bank", "HDFC Bank UPI"
    if "sbi" in low:
        return "sbi_upi", "SBI UPI"
    if "icici" in low:
        return "icici_bank", "ICICI Bank UPI"
    if "axis" in low:
        return "axis_bank", "Axis Bank UPI"
    if "cash" in low:
        return "cash", "Cash Counter"
    if "card" in low:
        return "card", "Card / POS"
    return "other_upi", raw_gw or "UPI"


@router.get("/analytics", response_model=PersonalSpendingAnalytics)
async def get_spending_analytics(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Calculates unified personal spending metrics across ALL customer spend sources:
    manual/OCR purchases, streamlined Bank/UPI SMS debits, imported statements, and linked store bills.
    """
    now = datetime.now(UTC)
    today_start = datetime(now.year, now.month, now.day, 0, 0, 0, tzinfo=UTC)
    week_start = now - timedelta(days=7)
    month_start = now - timedelta(days=30)
    past_14_days = now - timedelta(days=14)

    unified = await query_unified_transactions(db, user, view="customer", limit=2000)
    spend_items = [it for it in unified["items"] if it["direction"] == "DEBIT"]

    today_cost = 0.0
    week_cost = 0.0
    month_cost = 0.0
    mkt_totals: dict[str, dict] = {}
    cat_totals: dict[str, float] = {}
    daily_map: dict[str, dict] = {}

    for it in spend_items:
        amt = float(it["amount"] or 0.0)
        occ_dt = _parse_iso_utc(it.get("occurred_at"), now)
        if occ_dt >= today_start:
            today_cost += amt
        if occ_dt >= week_start:
            week_cost += amt
        if occ_dt >= month_start:
            month_cost += amt

        cp = (it.get("counterparty") or "Merchant").strip() or "Merchant"
        m_entry = mkt_totals.setdefault(cp, {"total": 0.0, "count": 0})
        m_entry["total"] += amt
        m_entry["count"] += 1

        cat = (it.get("category") or "Other").strip() or "Other"
        cat_totals[cat] = cat_totals.get(cat, 0.0) + amt

        if occ_dt >= past_14_days:
            day_str = occ_dt.date().isoformat()
            d_entry = daily_map.setdefault(day_str, {"total_cost": 0.0, "order_count": 0, "marketplaces": set()})
            d_entry["total_cost"] += amt
            d_entry["order_count"] += 1
            d_entry["marketplaces"].add(cp)

    total_orders = len(spend_items)
    all_spending = sum(v["total"] for v in mkt_totals.values()) or 1.0

    marketplace_breakdown = [
        MarketplaceBreakdownItem(
            marketplace=name,
            total_cost=round(info["total"], 2),
            order_count=info["count"],
            percentage=round((info["total"] / all_spending) * 100, 1),
        )
        for name, info in sorted(mkt_totals.items(), key=lambda kv: kv[1]["total"], reverse=True)
    ]

    category_breakdown = [
        CategoryBreakdownItem(
            category=cat,
            total_cost=round(total, 2),
            percentage=round((total / all_spending) * 100, 1),
        )
        for cat, total in sorted(cat_totals.items(), key=lambda kv: kv[1], reverse=True)
    ]

    daily_trend = [
        DailySpendingItem(
            date=d,
            total_cost=round(info["total_cost"], 2),
            order_count=info["order_count"],
            marketplaces=sorted(info["marketplaces"]),
        )
        for d, info in sorted(daily_map.items())
    ]

    # Recent PersonalPurchases preserved for encrypted Vault deletion & display
    recent_res = await db.execute(
        select(PersonalPurchase)
        .where(PersonalPurchase.user_id == user.id)
        .order_by(PersonalPurchase.purchased_at.desc(), PersonalPurchase.created_at.desc())
        .limit(10)
    )
    recent_purchases = list(recent_res.scalars().all())

    return PersonalSpendingAnalytics(
        today_cost=round(today_cost, 2),
        week_cost=round(week_cost, 2),
        month_cost=round(month_cost, 2),
        total_orders=total_orders,
        discounts_saved=unified["total_discount_saved"],
        category_tree=unified["category_tree"],
        daily_trend=daily_trend,
        marketplace_breakdown=marketplace_breakdown,
        category_breakdown=category_breakdown,
        recent_purchases=recent_purchases,
    )


@router.get("/transaction-graph", response_model=TransactionGraphResponse)
async def get_transaction_graph(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Computes a real-time directed transaction flow network graph across all unified debits:
    [User Bank Account] -> [Payment Gateway / UPI PSP] -> [Merchant / Store / Bank Payee]
    """
    unified = await query_unified_transactions(db, user, view="customer", limit=2000)
    spend_items = [it for it in unified["items"] if it["direction"] == "DEBIT"]

    total_routed = sum(float(it["amount"] or 0.0) for it in spend_items)

    nodes_map: dict[str, TransactionGraphNode] = {
        "user_bank": TransactionGraphNode(
            id="user_bank",
            label="Your Bank Account (UPI)",
            type="SOURCE",
            subtext="Primary Debit Source",
            total_volume=round(total_routed, 2),
            order_count=len(spend_items),
        )
    }

    gateway_volumes: dict[str, float] = {}
    gateway_orders: dict[str, int] = {}
    merchant_volumes: dict[str, float] = {}
    merchant_orders: dict[str, int] = {}
    route_edges: dict[tuple[str, str], dict] = {}

    for it in spend_items:
        raw_gw = (it.get("app") or it.get("channel") or "UPI").strip()
        gw_id, gw_label = _resolve_gateway_node(raw_gw)

        amt = float(it["amount"] or 0.0)
        gateway_volumes[gw_id] = gateway_volumes.get(gw_id, 0.0) + amt
        gateway_orders[gw_id] = gateway_orders.get(gw_id, 0) + 1

        if gw_id not in nodes_map:
            nodes_map[gw_id] = TransactionGraphNode(
                id=gw_id,
                label=gw_label,
                type="GATEWAY",
                subtext="UPI Payment Service Provider",
                total_volume=0.0,
                order_count=0,
            )

        cp = (it.get("counterparty") or "Merchant").strip() or "Merchant"
        mkt_slug = re.sub(r"[^a-z0-9]+", "_", cp.lower()).strip("_") or "merchant"
        mkt_id = f"mkt_{mkt_slug}"
        merchant_volumes[mkt_id] = merchant_volumes.get(mkt_id, 0.0) + amt
        merchant_orders[mkt_id] = merchant_orders.get(mkt_id, 0) + 1

        if mkt_id not in nodes_map:
            src_type = it.get("source_type")
            subtext = (
                "Linked Retail Store"
                if src_type == "store_sale"
                else ("E-Commerce Merchant" if src_type == "personal_purchase" else "Bank / UPI Payee")
            )
            nodes_map[mkt_id] = TransactionGraphNode(
                id=mkt_id,
                label=cp,
                type="MERCHANT",
                subtext=subtext,
                total_volume=0.0,
                order_count=0,
            )

        edge_key = (gw_id, mkt_id)
        if edge_key not in route_edges:
            route_edges[edge_key] = {"amount": 0.0, "count": 0}
        route_edges[edge_key]["amount"] += amt
        route_edges[edge_key]["count"] += 1

    for gw_id, vol in gateway_volumes.items():
        if gw_id in nodes_map:
            nodes_map[gw_id].total_volume = round(vol, 2)
            nodes_map[gw_id].order_count = gateway_orders.get(gw_id, 0)

    for mkt_id, vol in merchant_volumes.items():
        if mkt_id in nodes_map:
            nodes_map[mkt_id].total_volume = round(vol, 2)
            nodes_map[mkt_id].order_count = merchant_orders.get(mkt_id, 0)

    edges: list[TransactionGraphEdge] = []
    for gw_id, vol in gateway_volumes.items():
        edges.append(
            TransactionGraphEdge(
                from_node="user_bank",
                to_node=gw_id,
                amount=round(vol, 2),
                order_count=gateway_orders[gw_id],
                status="CONFIRMED",
            )
        )

    for (gw_id, mkt_id), info in route_edges.items():
        edges.append(
            TransactionGraphEdge(
                from_node=gw_id,
                to_node=mkt_id,
                amount=round(info["amount"], 2),
                order_count=info["count"],
                status="CONFIRMED",
            )
        )

    return TransactionGraphResponse(
        nodes=list(nodes_map.values()),
        edges=edges,
        total_routed_volume=round(total_routed, 2),
        currency="INR",
    )


@router.get("/payments-to-others", response_model=OutgoingPaymentsSummaryResponse)
async def get_payments_made_to_others_summary(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Summarizes all payments made by the user to others (marketplaces, direct UPI contacts,
    wholesale suppliers, and retail stores), enriched with scikit-learn KMeans payee clustering,
    Ridge/RandomForest 7d & 30d outflow regression, and IsolationForest anomaly detection.
    """
    summary = await summarize_payments_made_to_others(db=db, user=user)
    return OutgoingPaymentsSummaryResponse(**summary)


@router.get("/store-drilldown", response_model=StoreDrilldownResponse)
async def get_store_drilldown(
    store: str | None = Query(default=None, description="Specific store/merchant name to inspect graphically"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Returns graphical transaction drill-down for a particular store/merchant/payee:
    - Chronological order bars + running cumulative cost curve
    - Store-specific payment method & category breakdown
    - Directed Store-to-Order flow graph (Bank -> UPI App -> Store -> Individual Orders)
    - EWMA predicted next spend at that store
    """
    drilldown = await get_store_transaction_drilldown(db=db, user=user, store_name=store)
    return StoreDrilldownResponse(**drilldown)


@router.post("/parse-invoice-text", response_model=ParsedInvoiceResponse)
async def parse_invoice_text(
    payload: ParseInvoiceTextRequest,
    user: User = Depends(get_current_user),
):
    """
    Zero-persistence receipt text parser. Parses raw order confirmation text in memory
    to extract order ID, amount, and items for the authenticated user without saving raw text to disk.
    """
    parsed = parse_marketplace_receipt_text(payload.invoice_text)
    return ParsedInvoiceResponse(**parsed)


def _run_extract_invoice_text(image_bytes: bytes, content_type: str | None, lang: str, handwriting: bool) -> str:
    """Invoke `extract_invoice_text` while remaining compatible with 2-arg test monkeypatches."""
    params = inspect.signature(extract_invoice_text).parameters
    if "lang" in params or "handwriting" in params:
        return extract_invoice_text(image_bytes, content_type, lang=lang, handwriting=handwriting)
    return extract_invoice_text(image_bytes, content_type)


@router.get("/ocr-capabilities")
async def ocr_capabilities(user: User = Depends(get_current_user)):
    """Report available OCR languages (offline Hindi Tesseract vs. handwritten vision)."""
    return get_ocr_capabilities()


@router.post("/ocr-invoice", response_model=OCRInvoiceResponse)
async def ocr_invoice(
    file: UploadFile = File(..., description="Invoice image (JPEG, PNG, WebP, TIFF, or BMP; max 10 MB)"),
    lang: str = Query(default="auto", description="OCR language hint: auto, eng, hin, hin+eng"),
    handwriting: bool = Query(default=False, description="Enable handwritten Hindi/Devanagari bill mode"),
    user: User = Depends(get_current_user),
):
    """
    Extracts invoice text in memory and parses English, Hindi, or handwritten receipts.
    The uploaded image and extracted text are not persisted.
    """
    image_bytes = await file.read(MAX_IMAGE_BYTES + 1)
    extracted_text = await asyncio.to_thread(_run_extract_invoice_text, image_bytes, file.content_type, lang, handwriting)
    parsed = parse_marketplace_receipt_text(extracted_text)
    return OCRInvoiceResponse(extracted_text=extracted_text, **parsed)


@router.post("/ocr-invoice/save", response_model=OCRPurchaseResponse, status_code=status.HTTP_201_CREATED)
async def save_ocr_purchase(
    file: UploadFile = File(..., description="Invoice image (JPEG, PNG, WebP, TIFF, or BMP; max 10 MB)"),
    business_id: Annotated[UUID | None, Form()] = None,
    customer_id: Annotated[UUID | None, Form()] = None,
    category: Annotated[str | None, Form(max_length=100)] = None,
    payment_method: Annotated[str | None, Form(max_length=50)] = None,
    lang: Annotated[str, Form(max_length=20)] = "auto",
    handwriting: Annotated[bool, Form()] = False,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """OCR an invoice and persist the purchase with optional business/customer links."""
    image_bytes = await file.read(MAX_IMAGE_BYTES + 1)
    extracted_text = await asyncio.to_thread(_run_extract_invoice_text, image_bytes, file.content_type, lang, handwriting)
    parsed = parse_marketplace_receipt_text(extracted_text)
    if not parsed["order_id"] or parsed["amount"] is None or float(parsed["amount"]) <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="OCR could not identify both an order ID and a positive total amount; review the receipt and try again",
        )

    clean_cat = (category or "").strip()
    clean_method = (payment_method or "").strip()
    resolved_cat = clean_cat if clean_cat else (parsed.get("category") or "Shopping")
    resolved_method = clean_method if clean_method else (parsed.get("payment_method") or "UPI")
    purchase_payload = PurchaseCreate(
        marketplace=parsed["marketplace"],
        category=resolved_cat,
        subcategory=parsed.get("subcategory"),
        amount=parsed["amount"],
        purchased_at=parsed["purchased_at"],
        order_id=parsed["order_id"],
        items_note=parsed["items_summary"],
        payment_method=resolved_method,
        business_id=business_id,
        customer_id=customer_id,
    )
    purchase = await create_purchase(purchase_payload, db=db, user=user)
    return OCRPurchaseResponse(
        **PurchaseRead.model_validate(purchase).model_dump(),
        extracted_text=extracted_text,
        confidence=parsed["confidence"],
    )


@router.delete("/{purchase_id}", status_code=status.HTTP_200_OK)
async def delete_purchase(
    purchase_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Deletes a personal purchase strictly verified against user ownership.
    """
    res = await db.execute(
        select(PersonalPurchase).where(
            PersonalPurchase.id == purchase_id,
            PersonalPurchase.user_id == user.id,
        )
    )
    purchase = res.scalar_one_or_none()
    if not purchase:
        raise HTTPException(status_code=404, detail="Purchase record not found")
    await delete_unified_source(db, "personal_purchase", f"purchase:{purchase_id}")
    await db.delete(purchase)
    await db.commit()
    return {"status": "success", "deleted_id": str(purchase_id)}
