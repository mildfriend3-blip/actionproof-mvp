"""Role-Based Access Control (RBAC) and HMAC-SHA256 session authentication for ActionProof MVP."""

from __future__ import annotations

import base64
from dataclasses import dataclass
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import time
from typing import Callable, Optional

from fastapi import Depends, HTTPException, Request

from app.config import DATA_DIR

SESSION_SECRET_PATH = Path(os.getenv("ACTIONPROOF_SESSION_SECRET_PATH", str(DATA_DIR / "session_secret.key")))
TOKEN_TTL_SECONDS = 60 * 60 * 12  # 12 hours


def _load_or_create_session_secret() -> bytes:
    SESSION_SECRET_PATH.parent.mkdir(parents=True, exist_ok=True)
    if SESSION_SECRET_PATH.exists():
        return SESSION_SECRET_PATH.read_bytes().strip()
    secret = secrets.token_hex(32).encode("ascii")
    SESSION_SECRET_PATH.write_bytes(secret)
    return secret


def _hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return dk.hex()


@dataclass(frozen=True)
class CorporateUser:
    id: str
    email: str
    name: str
    role: str
    role_label: str
    department: str
    max_approval_usd: float
    permissions: tuple[str, ...]
    description: str
    salt: str
    password_hash: str
    demo_passcode: str  # Used only for MVP evaluator documentation & quick-fill endpoint metadata


# Corporate directory with distinct RBAC capabilities and separation of duties
CORPORATE_USERS: dict[str, CorporateUser] = {
    u.email: u
    for u in [
        CorporateUser(
            id="USR-CFO-01",
            email="elena.vance@actionproof.corp",
            name="Elena Vance",
            role="cfo",
            role_label="Chief Financial Officer (CFO)",
            department="Executive Finance",
            max_approval_usd=500000.0,
            permissions=(
                "actions:read",
                "actions:propose",
                "approvals:read",
                "approvals:decide",
                "receipts:read",
                "receipts:verify",
                "policies:read",
                "policies:write",
                "agents:read",
                "agents:write",
            ),
            description="Full executive financial authority up to $500,000, policy governance, and audit oversight.",
            salt="ap-salt-cfo-01",
            password_hash=_hash_password("ActionProof!CFO2026", "ap-salt-cfo-01"),
            demo_passcode="ActionProof!CFO2026",
        ),
        CorporateUser(
            id="USR-ACC-02",
            email="priya.nair@actionproof.corp",
            name="Priya Nair",
            role="accounts_dept",
            role_label="Accounts & Treasury Manager",
            department="Accounts Department",
            max_approval_usd=100000.0,
            permissions=(
                "actions:read",
                "actions:propose",
                "approvals:read",
                "approvals:decide",
                "receipts:read",
                "receipts:verify",
                "policies:read",
                "agents:read",
            ),
            description="Can review and approve escalated disbursements up to $100,000; cannot alter enterprise policies.",
            salt="ap-salt-acc-02",
            password_hash=_hash_password("ActionProof!ACC2026", "ap-salt-acc-02"),
            demo_passcode="ActionProof!ACC2026",
        ),
        CorporateUser(
            id="USR-SEC-03",
            email="marcus.chen@actionproof.corp",
            name="Marcus Chen",
            role="security_admin",
            role_label="CISO / Security Governance",
            department="Corporate Security (SecOps)",
            max_approval_usd=500000.0,
            permissions=(
                "actions:read",
                "actions:propose",
                "approvals:read",
                "approvals:decide",
                "receipts:read",
                "receipts:verify",
                "policies:read",
                "policies:write",
                "agents:read",
                "agents:write",
            ),
            description="Full security & policy governance, agent kill-switch control, and high-risk approval authority.",
            salt="ap-salt-sec-03",
            password_hash=_hash_password("ActionProof!SEC2026", "ap-salt-sec-03"),
            demo_passcode="ActionProof!SEC2026",
        ),
        CorporateUser(
            id="USR-TECH-04",
            email="arjun.mehta@actionproof.corp",
            name="Arjun Mehta",
            role="technical_ops",
            role_label="Principal AI Platform Engineer",
            department="Corporate Technical / Engineering",
            max_approval_usd=0.0,
            permissions=(
                "actions:read",
                "actions:propose",
                "approvals:read",
                "receipts:read",
                "receipts:verify",
                "policies:read",
                "agents:read",
                "agents:write",
            ),
            description="Can register/configure AI agents, run simulations, and verify cryptographic receipts; blocked from approving payments (separation of duties).",
            salt="ap-salt-tech-04",
            password_hash=_hash_password("ActionProof!TECH2026", "ap-salt-tech-04"),
            demo_passcode="ActionProof!TECH2026",
        ),
        CorporateUser(
            id="USR-EMP-05",
            email="jordan.taylor@actionproof.corp",
            name="Jordan Taylor",
            role="employee",
            role_label="Corporate Employee (Requester)",
            department="Procurement & Operations",
            max_approval_usd=0.0,
            permissions=(
                "actions:read",
                "actions:propose",
                "receipts:read",
                "receipts:verify",
                "policies:read",
                "agents:read",
            ),
            description="Can submit simulated agent proposals and inspect audit receipts; read-only on policies/agents and blocked from approval actions.",
            salt="ap-salt-emp-05",
            password_hash=_hash_password("ActionProof!EMP2026", "ap-salt-emp-05"),
            demo_passcode="ActionProof!EMP2026",
        ),
    ]
}


def verify_user_credentials(email: str, password: str) -> Optional[CorporateUser]:
    user = CORPORATE_USERS.get(email.strip().lower())
    if user is None:
        return None
    computed = _hash_password(password, user.salt)
    if not hmac.compare_digest(computed, user.password_hash):
        return None
    return user


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    padding = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode((s + padding).encode("ascii"))


def issue_session_token(user: CorporateUser) -> str:
    secret = _load_or_create_session_secret()
    payload = {
        "sub": user.email,
        "role": user.role,
        "iat": int(time.time()),
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(token: str) -> Optional[CorporateUser]:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        secret = _load_or_create_session_secret()
        expected_sig = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return CORPORATE_USERS.get(str(payload.get("sub", "")).lower())
    except Exception:
        return None


def user_to_public_dict(user: CorporateUser) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "role_label": user.role_label,
        "department": user.department,
        "max_approval_usd": user.max_approval_usd,
        "permissions": list(user.permissions),
        "description": user.description,
    }


def get_current_user(request: Request) -> CorporateUser:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required: missing Bearer token")
    token = auth_header[7:].strip()
    user = verify_session_token(token)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")
    return user


def require_permission(permission: str) -> Callable[[CorporateUser], CorporateUser]:
    def _dep(user: CorporateUser = Depends(get_current_user)) -> CorporateUser:
        if permission not in user.permissions:
            raise HTTPException(
                status_code=403,
                detail=(
                    f"Access denied for role '{user.role_label}' ({user.department}): "
                    f"missing required permission '{permission}'."
                ),
            )
        return user

    return _dep
