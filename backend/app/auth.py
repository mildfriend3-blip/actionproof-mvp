"""Corporate Identity & Access Management (IAM) and HMAC-SHA256 authentication."""

from __future__ import annotations

import base64
from dataclasses import dataclass
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import time
from typing import Callable, Optional

from fastapi import Depends, HTTPException, Request

from app.config import DATA_DIR
from app.deps import get_db

SESSION_SECRET_PATH = Path(
    os.getenv("ACTIONPROOF_SESSION_SECRET_PATH", str(DATA_DIR / "session_secret.key"))
)
TOKEN_TTL_SECONDS = 60 * 60 * 12  # 12 hours

ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "cfo": (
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
        "users:read",
        "users:write",
    ),
    "security_admin": (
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
        "users:read",
        "users:write",
    ),
    "accounts_dept": (
        "actions:read",
        "actions:propose",
        "approvals:read",
        "approvals:decide",
        "receipts:read",
        "receipts:verify",
        "policies:read",
        "agents:read",
    ),
    "technical_ops": (
        "actions:read",
        "actions:propose",
        "approvals:read",
        "receipts:read",
        "receipts:verify",
        "policies:read",
        "agents:read",
        "agents:write",
    ),
    "employee": (
        "actions:read",
        "actions:propose",
        "receipts:read",
        "receipts:verify",
        "policies:read",
        "agents:read",
    ),
}

ROLE_LABELS: dict[str, str] = {
    "cfo": "Chief Financial Officer (CFO)",
    "security_admin": "Chief Information Security Officer (CISO)",
    "accounts_dept": "Accounts & Treasury Manager",
    "technical_ops": "Principal Platform Engineer",
    "employee": "Corporate Employee",
}


def _load_or_create_session_secret() -> bytes:
    SESSION_SECRET_PATH.parent.mkdir(parents=True, exist_ok=True)
    if SESSION_SECRET_PATH.exists():
        return SESSION_SECRET_PATH.read_bytes().strip()
    secret = secrets.token_hex(32).encode("ascii")
    SESSION_SECRET_PATH.write_bytes(secret)
    return secret


def hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return dk.hex()


@dataclass(frozen=True)
class CorporateUser:
    account_id: str
    email: str
    name: str
    role: str
    role_label: str
    department: str
    status: str
    max_approval_usd: float
    permissions: tuple[str, ...]


def row_to_corporate_user(row: sqlite3.Row) -> CorporateUser:
    role = str(row["role"])
    return CorporateUser(
        account_id=str(row["account_id"]),
        email=str(row["email"]),
        name=str(row["name"]),
        role=role,
        role_label=str(row["role_label"]),
        department=str(row["department"]),
        status=str(row["status"]),
        max_approval_usd=float(row["max_approval_usd"]),
        permissions=ROLE_PERMISSIONS.get(role, ROLE_PERMISSIONS["employee"]),
    )


def verify_user_credentials(
    conn: sqlite3.Connection, identifier: str, password: str
) -> Optional[CorporateUser]:
    ident = identifier.strip()
    row = conn.execute(
        """
        SELECT * FROM users
        WHERE lower(email) = lower(?) OR upper(account_id) = upper(?)
        """,
        (ident, ident),
    ).fetchone()
    if row is None:
        return None
    if row["status"] != "active":
        return None
    computed = hash_password(password, str(row["password_salt"]))
    if not hmac.compare_digest(computed, str(row["password_hash"])):
        return None
    return row_to_corporate_user(row)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    padding = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode((s + padding).encode("ascii"))


def issue_session_token(user: CorporateUser) -> str:
    secret = _load_or_create_session_secret()
    payload = {
        "sub": user.account_id,
        "email": user.email,
        "role": user.role,
        "iat": int(time.time()),
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(conn: sqlite3.Connection, token: str) -> Optional[CorporateUser]:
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
        account_id = str(payload.get("sub", ""))
        row = conn.execute(
            "SELECT * FROM users WHERE account_id = ? AND status = 'active'",
            (account_id,),
        ).fetchone()
        return row_to_corporate_user(row) if row else None
    except Exception:
        return None


def user_to_public_dict(user: CorporateUser) -> dict:
    return {
        "account_id": user.account_id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "role_label": user.role_label,
        "department": user.department,
        "status": user.status,
        "max_approval_usd": user.max_approval_usd,
        "permissions": list(user.permissions),
    }


def get_current_user(
    request: Request,
    conn: sqlite3.Connection = Depends(get_db),
) -> CorporateUser:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required: missing Bearer token")
    token = auth_header[7:].strip()
    user = verify_session_token(conn, token)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")
    return user


def require_permission(permission: str) -> Callable[[CorporateUser], CorporateUser]:
    def _dep(user: CorporateUser = Depends(get_current_user)) -> CorporateUser:
        if permission not in user.permissions:
            raise HTTPException(
                status_code=403,
                detail=(
                    f"Access denied for {user.role_label} ({user.department}): "
                    f"missing required permission '{permission}'."
                ),
            )
        return user

    return _dep
