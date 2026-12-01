"""Authentication and corporate Identity & Access Management (IAM) endpoints."""

from __future__ import annotations

import secrets
import sqlite3
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import (
    ROLE_LABELS,
    CorporateUser,
    get_current_user,
    hash_password,
    issue_session_token,
    require_permission,
    row_to_corporate_user,
    user_to_public_dict,
    verify_user_credentials,
)
from app.deps import get_db

router = APIRouter(tags=["auth"])


class LoginRequest(BaseModel):
    identifier: Optional[str] = Field(default=None, max_length=200)
    email: Optional[str] = Field(default=None, max_length=200)
    password: str = Field(..., min_length=1, max_length=200)


class UserCreateRequest(BaseModel):
    account_id: str = Field(..., min_length=3, max_length=60)
    email: str = Field(..., min_length=5, max_length=200)
    name: str = Field(..., min_length=2, max_length=150)
    role: str = Field(..., pattern="^(cfo|security_admin|accounts_dept|technical_ops|employee)$")
    department: str = Field(..., min_length=2, max_length=120)
    max_approval_usd: float = Field(default=0.0, ge=0.0)
    password: str = Field(..., min_length=8, max_length=200)


class UserUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    role: Optional[str] = Field(default=None, pattern="^(cfo|security_admin|accounts_dept|technical_ops|employee)$")
    department: Optional[str] = Field(default=None, min_length=2, max_length=120)
    status: Optional[str] = Field(default=None, pattern="^(active|suspended)$")
    max_approval_usd: Optional[float] = Field(default=None, ge=0.0)
    password: Optional[str] = Field(default=None, min_length=8, max_length=200)


@router.post("/api/auth/login")
def login(body: LoginRequest, conn: sqlite3.Connection = Depends(get_db)) -> dict:
    ident = (body.identifier or body.email or "").strip()
    if not ident:
        raise HTTPException(status_code=400, detail="Account ID or corporate email is required")
    user = verify_user_credentials(conn, ident, body.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid Account ID / email or password")
    token = issue_session_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user_to_public_dict(user),
    }


@router.get("/api/auth/me")
def get_me(user: CorporateUser = Depends(get_current_user)) -> dict:
    return user_to_public_dict(user)


@router.get("/api/users")
def list_users(
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("users:read")),
) -> list[dict]:
    rows = conn.execute("SELECT * FROM users ORDER BY created_at ASC").fetchall()
    return [
        {
            **user_to_public_dict(row_to_corporate_user(r)),
            "created_at": str(r["created_at"]),
            "updated_at": str(r["updated_at"]),
        }
        for r in rows
    ]


@router.post("/api/users", status_code=201)
def create_user(
    body: UserCreateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("users:write")),
) -> dict:
    account_id = body.account_id.strip().upper()
    email = body.email.strip().lower()
    existing = conn.execute(
        "SELECT account_id FROM users WHERE upper(account_id) = ? OR lower(email) = ?",
        (account_id, email),
    ).fetchone()
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail=f"Account ID '{account_id}' or email '{email}' is already provisioned",
        )

    salt = secrets.token_hex(16)
    pw_hash = hash_password(body.password, salt)
    now = datetime.now(timezone.utc).isoformat()
    role_label = ROLE_LABELS.get(body.role, body.role)

    conn.execute(
        """
        INSERT INTO users (
            account_id, email, name, role, role_label, department, status,
            max_approval_usd, password_salt, password_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
        """,
        (
            account_id,
            email,
            body.name.strip(),
            body.role,
            role_label,
            body.department.strip(),
            round(float(body.max_approval_usd), 2),
            salt,
            pw_hash,
            now,
            now,
        ),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM users WHERE account_id = ?", (account_id,)).fetchone()
    assert row is not None
    return {
        **user_to_public_dict(row_to_corporate_user(row)),
        "created_at": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


@router.put("/api/users/{account_id}")
def update_user(
    account_id: str,
    body: UserUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("users:write")),
) -> dict:
    row = conn.execute(
        "SELECT * FROM users WHERE upper(account_id) = upper(?)",
        (account_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Account '{account_id}' not found")

    new_role = body.role if body.role is not None else str(row["role"])
    new_role_label = ROLE_LABELS.get(new_role, str(row["role_label"]))
    new_name = body.name.strip() if body.name is not None else str(row["name"])
    new_dept = body.department.strip() if body.department is not None else str(row["department"])
    new_status = body.status if body.status is not None else str(row["status"])
    new_max = (
        round(float(body.max_approval_usd), 2)
        if body.max_approval_usd is not None
        else float(row["max_approval_usd"])
    )
    new_salt = str(row["password_salt"])
    new_hash = str(row["password_hash"])
    if body.password is not None:
        new_salt = secrets.token_hex(16)
        new_hash = hash_password(body.password, new_salt)

    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        UPDATE users
        SET name = ?, role = ?, role_label = ?, department = ?, status = ?,
            max_approval_usd = ?, password_salt = ?, password_hash = ?, updated_at = ?
        WHERE account_id = ?
        """,
        (
            new_name,
            new_role,
            new_role_label,
            new_dept,
            new_status,
            new_max,
            new_salt,
            new_hash,
            now,
            str(row["account_id"]),
        ),
    )
    conn.commit()
    updated = conn.execute(
        "SELECT * FROM users WHERE account_id = ?",
        (str(row["account_id"]),),
    ).fetchone()
    assert updated is not None
    return {
        **user_to_public_dict(row_to_corporate_user(updated)),
        "created_at": str(updated["created_at"]),
        "updated_at": str(updated["updated_at"]),
    }
