"""
Indian Merchant KYC & Settlement Bank Verification Service.

Supports:
  1. `local` (default): Real ISO-7064 Luhn Mod-36 GSTIN checksum validation across all
     38 Indian GST State/UT codes + optional live lookup against Razorpay's official
     public RBI IFSC registry (`https://ifsc.razorpay.com/{IFSC}`) with graceful offline
     fallback. Clearly flags `gstin_live_portal: False` and `penny_drop: "NOT_CHECKED"`.
  2. `cashfree`: Pluggable Cashfree Verification Suite v2 integration (live GSTIN
     registry lookup + IMPS penny-drop beneficiary verification) when `KYC_PROVIDER=cashfree`
     and `KYC_CLIENT_ID` / `KYC_CLIENT_SECRET` are configured.
  3. `setu`: Pluggable Setu GSTIN + Bank Account Verification integration when
     `KYC_PROVIDER=setu` and `KYC_CLIENT_ID` / `KYC_CLIENT_SECRET` are configured.
"""
from __future__ import annotations

import logging
import re
from datetime import UTC, datetime
from typing import Any

import httpx

from app.cores.config import settings
from app.services.invoice_parser import validate_gstin

logger = logging.getLogger(__name__)

# Regex patterns for Indian financial credentials
GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
PAN_REGEX = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]{1}$")
IFSC_REGEX = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")

# Complete Indian GST State & Union Territory code directory
STATE_CODES: dict[str, str] = {
    "01": "Jammu & Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "25": "Daman & Diu",
    "26": "Dadra & Nagar Haveli and Daman & Diu",
    "27": "Maharashtra",
    "28": "Andhra Pradesh (Old)",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman & Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
}

_FALLBACK_BANK_NAMES: dict[str, str] = {
    "HDFC": "HDFC Bank Ltd",
    "SBIN": "State Bank of India",
    "ICIC": "ICICI Bank Ltd",
    "AXIS": "Axis Bank Ltd",
    "PUNB": "Punjab National Bank",
    "BARB": "Bank of Baroda",
    "KKBK": "Kotak Mahindra Bank",
    "CNRB": "Canara Bank",
    "UBIN": "Union Bank of India",
    "YESB": "YES Bank Ltd",
    "IDFB": "IDFC FIRST Bank",
    "INDB": "IndusInd Bank",
    "FDRL": "Federal Bank",
    "PYTM": "Paytm Payments Bank",
    "AIRP": "Airtel Payments Bank",
}


def verify_gstin(gstin: str) -> dict[str, Any]:
    """
    Validate Indian GSTIN format, state code bounds, and official Luhn Mod-36 checksum.
    """
    clean_gstin = gstin.strip().upper()
    if not GSTIN_REGEX.match(clean_gstin):
        return {
            "valid": False,
            "error": "Invalid GSTIN format. Must be a 15-character alphanumeric code (e.g. 27AAPFU0939F1ZV).",
        }
    if not validate_gstin(clean_gstin):
        return {
            "valid": False,
            "error": "Invalid GSTIN checksum digit or state code. Double-check the 15-character GSTIN.",
        }

    state_code = clean_gstin[:2]
    pan = clean_gstin[2:12]
    state_name = STATE_CODES.get(state_code, "Other Indian State")

    return {
        "valid": True,
        "gstin": clean_gstin,
        "pan": pan,
        "state_code": state_code,
        "state_name": state_name,
        "legal_name": None,
        "trade_name": None,
        "taxpayer_type": "Checksum Validated (Offline)",
        "status": "CHECKSUM_VALID",
        "checksum_valid": True,
        "verified_at": datetime.now(UTC).isoformat(),
    }


def verify_pan(pan: str) -> dict[str, Any]:
    """Validate Indian Permanent Account Number (PAN) structure and entity type."""
    clean_pan = pan.strip().upper()
    if not PAN_REGEX.match(clean_pan):
        return {"valid": False, "error": "Invalid PAN format. Must be 10 characters (e.g. AAPFU0939F)."}

    entity_map = {
        "P": "Individual / Proprietor",
        "C": "Company (Pvt Ltd / Ltd)",
        "F": "Partnership Firm / LLP",
        "H": "Hindu Undivided Family (HUF)",
        "T": "Trust",
    }

    return {
        "valid": True,
        "pan": clean_pan,
        "entity_type": entity_map.get(clean_pan[3], "Other Entity"),
        "status": "FORMAT_VALID",
    }


def verify_bank_account(account_number: str, ifsc: str) -> dict[str, Any]:
    """Validate Indian Bank Account number length and IFSC structure locally."""
    clean_acc = account_number.strip().replace(" ", "")
    clean_ifsc = ifsc.strip().upper()

    if len(clean_acc) < 9 or len(clean_acc) > 18 or not clean_acc.isdigit():
        return {"valid": False, "error": "Bank account number must be 9 to 18 digits."}

    if not IFSC_REGEX.match(clean_ifsc):
        return {"valid": False, "error": "Invalid IFSC code format (e.g. HDFC0001234, SBIN0000456)."}

    bank_code = clean_ifsc[:4]
    return {
        "valid": True,
        "account_masked": f"•••• •••• {clean_acc[-4:]}",
        "masked_account": f"•••• •••• {clean_acc[-4:]}",
        "ifsc": clean_ifsc,
        "bank_name": _FALLBACK_BANK_NAMES.get(bank_code, f"{bank_code} Bank"),
        "branch": None,
        "city": None,
        "ifsc_verified_live": False,
        "imps_supported": None,
        "upi_supported": None,
        "penny_drop_status": "NOT_CHECKED",
        "beneficiary_name": None,
    }


async def lookup_ifsc_details(ifsc: str) -> dict[str, Any] | None:
    """
    Looks up an Indian IFSC code against Razorpay's official public RBI IFSC directory
    (`https://ifsc.razorpay.com/{IFSC}`, no API key required).
    Returns `None` on invalid code, network timeout, or when disabled/testing.
    """
    clean_ifsc = ifsc.strip().upper()
    if not IFSC_REGEX.match(clean_ifsc):
        return None
    if not settings.KYC_IFSC_LIVE_LOOKUP or settings.ENV.lower() == "testing":
        return None

    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"https://ifsc.razorpay.com/{clean_ifsc}")
            if resp.status_code == 404:
                return {"not_found": True}
            if resp.status_code != 200:
                return None
            data = resp.json()
            if not isinstance(data, dict):
                return None
            return {
                "not_found": False,
                "bank_name": data.get("BANK"),
                "branch": data.get("BRANCH"),
                "city": data.get("CITY"),
                "state": data.get("STATE"),
                "imps_supported": bool(data.get("IMPS", False)),
                "upi_supported": bool(data.get("UPI", False)),
            }
    except (httpx.HTTPError, ValueError) as exc:
        logger.debug("Live IFSC lookup skipped/unavailable for %s: %s", clean_ifsc, exc)
        return None


async def _verify_via_cashfree(
    gstin: str,
    account_number: str,
    ifsc: str,
    gst_base: dict[str, Any],
    bank_base: dict[str, Any],
) -> dict[str, Any]:
    """Live Cashfree Verification Suite v2 GSTIN + Bank Account penny-drop adapter."""
    client_id = settings.KYC_CLIENT_ID.strip()
    client_secret = settings.KYC_CLIENT_SECRET.strip()
    if not client_id or not client_secret:
        raise RuntimeError("KYC_CLIENT_ID and KYC_CLIENT_SECRET are required for KYC_PROVIDER=cashfree")

    base_url = (settings.KYC_API_BASE_URL or "https://sandbox.cashfree.com").rstrip("/")
    headers = {
        "x-client-id": client_id,
        "x-client-secret": client_secret,
        "Content-Type": "application/json",
    }

    async with httpx.AsyncClient(timeout=10.0) as client:
        gst_resp = await client.post(
            f"{base_url}/verification/gstin",
            headers=headers,
            json={"GSTIN": gstin},
        )
        if gst_resp.status_code >= 400:
            raise RuntimeError(f"Cashfree GSTIN verification failed ({gst_resp.status_code}): {gst_resp.text}")
        gst_data = gst_resp.json()

        bank_resp = await client.post(
            f"{base_url}/verification/bank-account/sync",
            headers=headers,
            json={"bank_account": account_number, "ifsc": ifsc},
        )
        if bank_resp.status_code >= 400:
            raise RuntimeError(f"Cashfree bank verification failed ({bank_resp.status_code}): {bank_resp.text}")
        bank_data = bank_resp.json()

    gst_valid = bool(gst_data.get("valid", True))
    bank_valid = str(bank_data.get("account_status", "")).upper() in ("VALID", "ACTIVE")

    gst_merged = {
        **gst_base,
        "legal_name": gst_data.get("legal_name_of_business") or gst_data.get("trade_name_of_business"),
        "trade_name": gst_data.get("trade_name_of_business"),
        "taxpayer_type": gst_data.get("taxpayer_type") or gst_base["taxpayer_type"],
        "status": gst_data.get("gst_in_status") or ("ACTIVE" if gst_valid else "INVALID"),
    }
    bank_merged = {
        **bank_base,
        "bank_name": bank_data.get("bank_name") or bank_base["bank_name"],
        "branch": bank_data.get("branch") or bank_base.get("branch"),
        "city": bank_data.get("city") or bank_base.get("city"),
        "ifsc_verified_live": True,
        "penny_drop_status": "VERIFIED" if bank_valid else str(bank_data.get("account_status") or "FAILED"),
        "beneficiary_name": bank_data.get("name_at_bank"),
    }

    return {
        "status": "VERIFIED" if (gst_valid and bank_valid) else "PARTIAL",
        "provider": "cashfree",
        "checks": {
            "gstin_format": True,
            "gstin_checksum": True,
            "gstin_live_portal": gst_valid,
            "ifsc_format": True,
            "ifsc_live_registry": True,
            "penny_drop": bank_merged["penny_drop_status"],
        },
        "gst_details": gst_merged,
        "bank_settlement": bank_merged,
        "message": "GSTIN registry and IMPS penny-drop verified via Cashfree.",
    }


async def _verify_via_setu(
    gstin: str,
    account_number: str,
    ifsc: str,
    gst_base: dict[str, Any],
    bank_base: dict[str, Any],
) -> dict[str, Any]:
    """Live Setu GSTIN + Bank Account Verification adapter."""
    client_id = settings.KYC_CLIENT_ID.strip()
    client_secret = settings.KYC_CLIENT_SECRET.strip()
    if not client_id or not client_secret:
        raise RuntimeError("KYC_CLIENT_ID and KYC_CLIENT_SECRET are required for KYC_PROVIDER=setu")

    base_url = (settings.KYC_API_BASE_URL or "https://dg-sandbox.setu.co").rstrip("/")
    headers = {
        "x-client-id": client_id,
        "x-client-secret": client_secret,
        "Content-Type": "application/json",
    }

    async with httpx.AsyncClient(timeout=10.0) as client:
        gst_resp = await client.post(
            f"{base_url}/api/verify/gstin",
            headers=headers,
            json={"gstin": gstin},
        )
        if gst_resp.status_code >= 400:
            raise RuntimeError(f"Setu GSTIN verification failed ({gst_resp.status_code}): {gst_resp.text}")
        gst_data = gst_resp.json().get("data", {})

        bank_resp = await client.post(
            f"{base_url}/api/verify/ban",
            headers=headers,
            json={"ifsc": ifsc, "accountNumber": account_number},
        )
        if bank_resp.status_code >= 400:
            raise RuntimeError(f"Setu bank verification failed ({bank_resp.status_code}): {bank_resp.text}")
        bank_data = bank_resp.json().get("data", {})

    gst_valid = str(gst_data.get("sts", "Active")).lower() == "active"
    bank_valid = bool(bank_data.get("accountExists", False))

    gst_merged = {
        **gst_base,
        "legal_name": gst_data.get("lgnm") or gst_data.get("tradeNam"),
        "trade_name": gst_data.get("tradeNam"),
        "taxpayer_type": gst_data.get("dty") or gst_base["taxpayer_type"],
        "status": gst_data.get("sts") or ("Active" if gst_valid else "Inactive"),
    }
    bank_merged = {
        **bank_base,
        "bank_name": bank_data.get("bankName") or bank_base["bank_name"],
        "ifsc_verified_live": True,
        "penny_drop_status": "VERIFIED" if bank_valid else "FAILED",
        "beneficiary_name": bank_data.get("name"),
    }

    return {
        "status": "VERIFIED" if (gst_valid and bank_valid) else "PARTIAL",
        "provider": "setu",
        "checks": {
            "gstin_format": True,
            "gstin_checksum": True,
            "gstin_live_portal": gst_valid,
            "ifsc_format": True,
            "ifsc_live_registry": True,
            "penny_drop": bank_merged["penny_drop_status"],
        },
        "gst_details": gst_merged,
        "bank_settlement": bank_merged,
        "message": "GSTIN registry and IMPS penny-drop verified via Setu.",
    }


async def verify_merchant_kyc(gstin: str, bank_account: str, ifsc: str) -> dict[str, Any]:
    """
    Runs GSTIN + settlement bank verification according to `settings.KYC_PROVIDER`:
      - `"local"` (default): real Luhn Mod-36 GSTIN checksum + live public RBI IFSC lookup
      - `"cashfree"`: Cashfree Verification Suite v2 live GSTIN + IMPS penny-drop
      - `"setu"`: Setu live GSTIN + Bank Account verification
    Raises `ValueError` for invalid inputs or unknown IFSC, and `RuntimeError` for provider errors.
    """
    gst_result = verify_gstin(gstin)
    if not gst_result.get("valid"):
        raise ValueError(str(gst_result.get("error") or "Invalid GSTIN"))

    bank_result = verify_bank_account(bank_account, ifsc)
    if not bank_result.get("valid"):
        raise ValueError(str(bank_result.get("error") or "Invalid bank account or IFSC"))

    clean_gstin = gst_result["gstin"]
    clean_acc = bank_account.strip().replace(" ", "")
    clean_ifsc = bank_result["ifsc"]

    provider = (settings.KYC_PROVIDER or "local").strip().lower()
    if provider == "cashfree":
        return await _verify_via_cashfree(clean_gstin, clean_acc, clean_ifsc, gst_result, bank_result)
    if provider == "setu":
        return await _verify_via_setu(clean_gstin, clean_acc, clean_ifsc, gst_result, bank_result)

    # Default local mode: real checksum + optional free public RBI IFSC directory check
    ifsc_live = await lookup_ifsc_details(clean_ifsc)
    if ifsc_live and ifsc_live.get("not_found"):
        raise ValueError(f"IFSC code '{clean_ifsc}' was not found in the RBI IFSC directory.")

    ifsc_verified = bool(ifsc_live and not ifsc_live.get("not_found"))
    if ifsc_verified and ifsc_live:
        bank_result = {
            **bank_result,
            "bank_name": ifsc_live.get("bank_name") or bank_result["bank_name"],
            "branch": ifsc_live.get("branch"),
            "city": ifsc_live.get("city"),
            "ifsc_verified_live": True,
            "imps_supported": ifsc_live.get("imps_supported"),
            "upi_supported": ifsc_live.get("upi_supported"),
        }

    return {
        "status": "FORMAT_AND_IFSC_VERIFIED" if ifsc_verified else "FORMAT_ONLY",
        "provider": "local_checksum_and_rbi_ifsc" if ifsc_verified else "local_format_validation",
        "checks": {
            "gstin_format": True,
            "gstin_checksum": True,
            "gstin_live_portal": False,
            "ifsc_format": True,
            "ifsc_live_registry": ifsc_verified,
            "penny_drop": "NOT_CHECKED",
        },
        "gst_details": gst_result,
        "bank_settlement": bank_result,
        "message": (
            "GSTIN checksum validated and RBI IFSC branch verified live. Live GSTN portal & IMPS penny-drop require KYC_PROVIDER=cashfree or setu."
            if ifsc_verified
            else "GSTIN checksum and IFSC format validated locally. Live GST registry lookup & IMPS penny-drop require KYC_PROVIDER=cashfree or setu."
        ),
    }
