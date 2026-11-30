"""Dashboard statistics and public cryptographic/reviewer metadata endpoints."""

from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from app.auth import CORPORATE_USERS, CorporateUser, get_current_user
from app.crypto.signing import Ed25519KeyManager
from app.database import repositories as repo
from app.deps import get_db, get_key_manager
from app.models.schemas import DashboardStatsResponse

router = APIRouter(tags=["dashboard"])


@router.get("/api/dashboard/stats", response_model=DashboardStatsResponse)
def dashboard_stats(
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(get_current_user),
) -> DashboardStatsResponse:
    return repo.get_dashboard_stats(conn)


@router.get("/api/crypto/public-key")
def get_public_key(key_manager: Ed25519KeyManager = Depends(get_key_manager)) -> dict:
    """Expose ONLY the Ed25519 public key and fingerprint. Private key remains strictly server-side."""
    return {
        "algorithm": "Ed25519",
        "digest_algorithm": "SHA-256 (Canonical JSON)",
        "fingerprint": key_manager.public_key_fingerprint(),
        "public_key_pem": key_manager.public_key_pem(),
    }


@router.get("/api/reviewers")
def list_authorized_reviewers(_user: CorporateUser = Depends(get_current_user)) -> list[dict]:
    """List corporate reviewers authorized to decide on escalated actions."""
    return [
        {
            "email": u.email,
            "name": u.name,
            "role": u.role_label,
            "max_approval_usd": u.max_approval_usd,
        }
        for u in CORPORATE_USERS.values()
        if "approvals:decide" in u.permissions
    ]
