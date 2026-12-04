"""Capture fresh high-resolution screenshots of the live Azure VyaparKitaab deployment."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import urllib.request
from io import BytesIO
from pathlib import Path
from typing import Any

import websockets
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "report_screenshots"
OUT_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_FRONTEND_URL = "https://happy-field-070a94800.6.azurestaticapps.net"
DEFAULT_API_URL = "https://app-vyaaparkitaab-59guk6.agreeablepond-1c74d23e.centralindia.azurecontainerapps.io"
FIREFOX_BIN = shutil.which("firefox") or "/usr/bin/firefox"
VIEWPORT_W = 1440
VIEWPORT_H = 960
BIDI_PORT = 9244


def _http_json(
    url: str,
    *,
    method: str = "GET",
    token: str | None = None,
    payload: dict[str, Any] | None = None,
    origin: str = DEFAULT_FRONTEND_URL,
) -> dict[str, Any]:
    headers = {"Origin": origin, "Accept": "application/json"}
    data = None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _stitch_horizontal(left_path: Path, right_path: Path, out_path: Path, gap: int = 24) -> None:
    """Combine two PNG captures side-by-side on a light canvas."""
    with Image.open(left_path) as im_l, Image.open(right_path) as im_r:
        left = im_l.convert("RGB")
        right = im_r.convert("RGB")
        target_h = max(left.height, right.height)
        canvas = Image.new("RGB", (left.width + gap + right.width, target_h), color=(241, 245, 249))
        canvas.paste(left, (0, 0))
        canvas.paste(right, (left.width + gap, 0))
        canvas.save(out_path, format="PNG")


class _BiDiSession:
    """Minimal WebDriver BiDi client over headless Firefox."""

    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self._id = 0

    async def send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._id += 1
        req_id = self._id
        await self.ws.send(json.dumps({"id": req_id, "method": method, "params": params or {}}))
        while True:
            raw = await asyncio.wait_for(self.ws.recv(), timeout=40)
            msg = json.loads(raw)
            if msg.get("id") == req_id:
                if msg.get("type") == "error":
                    raise RuntimeError(f"BiDi {method} error: {msg}")
                return msg.get("result", {})

    async def eval_js(self, ctx: str, expr: str) -> Any:
        res = await self.send(
            "script.evaluate",
            {
                "expression": expr,
                "target": {"context": ctx},
                "awaitPromise": True,
                "resultOwnership": "none",
            },
        )
        if res.get("type") == "exception":
            raise RuntimeError(f"Browser JS error: {res.get('exceptionDetails')}")
        return (res.get("result") or {}).get("value")

    async def wait_for_text(self, ctx: str, needle: str, attempts: int = 50) -> None:
        for _ in range(attempts):
            ready = await self.eval_js(
                ctx,
                f"""(() => {{
                    const content = document.body ? (document.body.textContent || '') : '';
                    const visible = document.body ? (document.body.innerText || '') : '';
                    const loading = visible.includes('Loading dashboard') || visible.includes('Loading workspace');
                    return !loading && content.includes({json.dumps(needle)});
                }})()""",
            )
            if ready:
                await asyncio.sleep(1.0)
                return
            await asyncio.sleep(0.4)
        snippet = await self.eval_js(
            ctx,
            "document.body ? (document.body.innerText || document.body.textContent || '').slice(0, 240) : ''",
        )
        raise TimeoutError(f"Timed out waiting for UI text: {needle!r}; saw: {snippet!r}")

    async def capture_png(self, ctx: str, out_path: Path) -> None:
        res = await self.send(
            "browsingContext.captureScreenshot",
            {"context": ctx, "origin": "viewport"},
        )
        png_bytes = base64.b64decode(res["data"])
        with Image.open(BytesIO(png_bytes)) as img:
            img.save(out_path, format="PNG")
        print(f"Captured {out_path.name} ({out_path.stat().st_size} bytes)")


def _seed_live_demo_state(api_url: str, frontend_url: str) -> tuple[str, str, str, str]:
    """Create ephemeral Merchant + Customer data via live API (no hardcoded creds or personas)."""
    nonce = secrets.token_hex(4)
    runtime_secret = f"LiveShot!{secrets.token_urlsafe(10)}"
    merchant_email = f"merchant_{nonce}@example.com"
    customer_email = f"customer_{nonce}@example.com"
    customer_phone = f"98{secrets.randbelow(90000000) + 10000000}"

    m_reg = _http_json(
        f"{api_url}/api/v1/auth/register",
        method="POST",
        origin=frontend_url,
        payload={
            "email": merchant_email,
            "password": runtime_secret,
            "full_name": "Nirman Merchant Lead",
            "phone": f"97{secrets.randbelow(90000000) + 10000000}",
            "role": "STORE_OWNER",
        },
    )
    m_token = m_reg["access_token"]

    biz = _http_json(
        f"{api_url}/api/v1/businesses",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "name": "Nirman General Store",
            "gstin": "27AAPFU0939F1ZV",
            "address": "42 Station Road, Mathura, UP",
            "phone": "9800001122",
            "upi_vpa": "nirmanstore@okicici",
        },
    )
    biz_id = biz["id"]

    c_linked = _http_json(
        f"{api_url}/api/v1/customers",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "name": "Aarav Enterprises",
            "phone": customer_phone,
            "email": customer_email,
            "business_id": biz_id,
        },
    )
    _http_json(
        f"{api_url}/api/v1/customers",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "name": "Kiran Hardware Mart",
            "phone": "9811112233",
            "email": f"kiran_{nonce}@example.com",
            "business_id": biz_id,
        },
    )

    p1 = _http_json(
        f"{api_url}/api/v1/products",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "name": "Basmati Rice 5kg",
            "sku": f"RICE-{nonce[:4].upper()}",
            "unit": "bag",
            "selling_price": 460.0,
            "cost_price": 385.0,
            "stock_qty": 24,
            "business_id": biz_id,
        },
    )
    p2 = _http_json(
        f"{api_url}/api/v1/products",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "name": "Mustard Oil 1L",
            "sku": f"OIL-{nonce[:4].upper()}",
            "unit": "bottle",
            "selling_price": 175.0,
            "cost_price": 148.0,
            "stock_qty": 6,
            "business_id": biz_id,
        },
    )

    inv1 = _http_json(
        f"{api_url}/api/v1/invoices",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "invoice_number": f"INV-{nonce[:4].upper()}-101",
            "business_id": biz_id,
            "customer_id": c_linked["id"],
            "type": "SALE",
            "status": "CONFIRMED",
            "gst_rate": 0.05,
            "payment_method": "UPI",
            "items": [
                {"product_id": p1["id"], "quantity": 2, "unit_price": 460.0, "discount": 0.0},
                {"product_id": p2["id"], "quantity": 2, "unit_price": 175.0, "discount": 0.0},
            ],
        },
    )

    _http_json(
        f"{api_url}/api/v1/invoices",
        method="POST",
        token=m_token,
        origin=frontend_url,
        payload={
            "invoice_number": f"INV-{nonce[:4].upper()}-102",
            "business_id": biz_id,
            "customer_id": c_linked["id"],
            "type": "SALE",
            "status": "PAID",
            "gst_rate": 0.05,
            "payment_method": "UPI",
            "paid_amount": 966.0,
            "items": [
                {"product_id": p1["id"], "quantity": 2, "unit_price": 460.0, "discount": 0.0},
            ],
        },
    )

    c_reg = _http_json(
        f"{api_url}/api/v1/auth/register",
        method="POST",
        origin=frontend_url,
        payload={
            "email": customer_email,
            "password": runtime_secret,
            "full_name": "Aarav Retail User",
            "phone": customer_phone,
            "role": "CUSTOMER",
        },
    )
    c_token = c_reg["access_token"]

    # Seed sanitized Indian UPI/bank SMS transactions for rich charts and forecast views
    _http_json(
        f"{api_url}/api/v1/banking/sms-import",
        method="POST",
        token=c_token,
        origin=frontend_url,
        payload={
            "dry_run": False,
            "source_channel": "live_screenshot_seed",
            "raw_text": (
                f"AD-HDFCBK: Sent Rs.485.50 From HDFC Bank A/C *4821 To SWIGGY On 22/11/26 Ref {nonce}01.\n\n"
                f"VM-SBIUPI: Dear UPI user A/C X3421 debited by 640.0 on date 25Nov26 trf to INDIANOIL Refno {nonce}02\n\n"
                f"JX-ICICIB: ICICI Bank Acct XX1029 debited for Rs 1299.00 on 29-Nov-26; BLINKIT credited. UPI:{nonce}03.\n\n"
                f"AX-AXISBK: INR 3450.00 credited to A/c no. XX9912 on 02-Dec-26. Info- UPI/CR/{nonce}04/CLIENT SETTLEMENT"
            ),
        },
    )

    print(f"Ephemeral accounts created: {merchant_email}, {customer_email}")
    return m_token, c_token, inv1["id"], c_linked["id"]


async def _capture_all_views(
    frontend_url: str,
    api_url: str,
    m_token: str,
    c_token: str,
    invoice_id: str,
    customer_id: str,
) -> None:
    ws = None
    for _ in range(40):
        try:
            ws = await websockets.connect(f"ws://127.0.0.1:{BIDI_PORT}/session", max_size=16_000_000)
            break
        except Exception:  # noqa: BLE001
            await asyncio.sleep(0.4)
    if ws is None:
        raise RuntimeError("Could not connect to Firefox WebDriver BiDi")

    async with ws:
        bidi = _BiDiSession(ws)
        await bidi.send("session.new", {"capabilities": {"alwaysMatch": {"acceptInsecureCerts": False}}})
        ctx = (await bidi.send("browsingContext.getTree"))["contexts"][0]["context"]
        await bidi.send(
            "browsingContext.setViewport",
            {"context": ctx, "viewport": {"width": VIEWPORT_W, "height": VIEWPORT_H}},
        )

        # 1. Public views
        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/", "wait": "complete"})
        await bidi.wait_for_text(ctx, "VyaparKitaab")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_1_Landing_Page.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/login", "wait": "complete"})
        await bidi.wait_for_text(ctx, "Sign in to your account")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_2a_Login_Page.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/register", "wait": "complete"})
        await bidi.wait_for_text(ctx, "Create account")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_2b_Register_KYC_Page.png")

        _stitch_horizontal(
            OUT_DIR / "Figure_4_2a_Login_Page.png",
            OUT_DIR / "Figure_4_2b_Register_KYC_Page.png",
            OUT_DIR / "Figure_4_2_Login_and_Register_Combined.png",
        )

        # 2. Store Owner portal
        await bidi.eval_js(ctx, f"localStorage.setItem('token', {json.dumps(m_token)});")
        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/app/dashboard", "wait": "complete"})
        await bidi.wait_for_text(ctx, "UPI QR / Online")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_3_Store_Dashboard.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/app/customers", "wait": "complete"})
        await bidi.wait_for_text(ctx, "Aarav Enterprises")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_4a_Customers_Page.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/app/products", "wait": "complete"})
        await bidi.wait_for_text(ctx, "Basmati Rice 5kg")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_4b_Products_Page.png")

        _stitch_horizontal(
            OUT_DIR / "Figure_4_4a_Customers_Page.png",
            OUT_DIR / "Figure_4_4b_Products_Page.png",
            OUT_DIR / "Figure_4_4_Customers_and_Products_Combined.png",
        )

        await bidi.send(
            "browsingContext.navigate",
            {"context": ctx, "url": f"{frontend_url}/app/invoices/new?customer_id={customer_id}", "wait": "complete"},
        )
        await bidi.wait_for_text(ctx, "Basmati Rice")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_5_Create_Invoice_GST.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/app/invoices", "wait": "complete"})
        await bidi.wait_for_text(ctx, "INV-")
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_6a_Invoice_List.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/app/invoices/{invoice_id}", "wait": "complete"})
        await bidi.wait_for_text(ctx, "UPI Active")
        await bidi.eval_js(ctx, "window.scrollTo(0, 480);")
        await asyncio.sleep(0.6)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_6b_Invoice_Detail.png")

        _stitch_horizontal(
            OUT_DIR / "Figure_4_6a_Invoice_List.png",
            OUT_DIR / "Figure_4_6b_Invoice_Detail.png",
            OUT_DIR / "Figure_4_6_Invoices_List_and_Detail_Combined.png",
        )

        # 3. Customer Portal + UPI Auto-Sync + Cashflow Forecast
        await bidi.eval_js(ctx, f"localStorage.setItem('token', {json.dumps(c_token)});")
        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/portal/bills", "wait": "complete"})
        await bidi.wait_for_text(ctx, "My Bills & Receipts")
        await asyncio.sleep(0.5)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_7a_Customer_Portal_Bills.png")

        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{frontend_url}/portal/spending", "wait": "complete"})
        await bidi.wait_for_text(ctx, "Personal Spending")
        await asyncio.sleep(1.5)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_7b_Customer_Portal_Spending.png")

        _stitch_horizontal(
            OUT_DIR / "Figure_4_7a_Customer_Portal_Bills.png",
            OUT_DIR / "Figure_4_7b_Customer_Portal_Spending.png",
            OUT_DIR / "Figure_4_7_Customer_Portal_Combined.png",
        )

        await bidi.eval_js(
            ctx,
            "Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Cashflow Forecast')).click();",
        )
        await bidi.wait_for_text(ctx, "Personal Cashflow Time-Series")
        await asyncio.sleep(1.2)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_10_Cashflow_Forecast.png")

        await bidi.eval_js(
            ctx,
            "Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Bank & SMS Sync')).click();",
        )
        await bidi.wait_for_text(ctx, "Setup Android / MacroDroid")
        await bidi.eval_js(
            ctx,
            "Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Setup Android / MacroDroid')).click();",
        )
        await bidi.wait_for_text(ctx, "X-Ingest-Token")
        await asyncio.sleep(0.8)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_9_UPI_Auto_Sync.png")

        # 4. Live Swagger UI from Azure Container App
        await bidi.send("browsingContext.navigate", {"context": ctx, "url": f"{api_url}/docs", "wait": "complete"})
        await bidi.wait_for_text(ctx, "VyaparKitaab API")
        await asyncio.sleep(1.2)
        await bidi.capture_png(ctx, OUT_DIR / "Figure_4_8_Swagger_API_Docs.png")


def main() -> None:
    frontend_url = os.environ.get("VK_FRONTEND_URL", DEFAULT_FRONTEND_URL).rstrip("/")
    api_url = os.environ.get("VK_API_URL", DEFAULT_API_URL).rstrip("/")
    m_token, c_token, invoice_id, customer_id = _seed_live_demo_state(api_url, frontend_url)

    profile_dir = tempfile.mkdtemp(prefix="vk_screenshots_ff_")
    env = dict(os.environ)
    env["MOZ_HEADLESS"] = "1"
    proc = subprocess.Popen(
        [
            FIREFOX_BIN,
            "--headless",
            "--no-remote",
            "--profile",
            profile_dir,
            f"--window-size={VIEWPORT_W},{VIEWPORT_H}",
            f"--remote-debugging-port={BIDI_PORT}",
            "about:blank",
        ],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        asyncio.run(_capture_all_views(frontend_url, api_url, m_token, c_token, invoice_id, customer_id))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(profile_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
