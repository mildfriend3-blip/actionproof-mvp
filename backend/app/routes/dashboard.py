"""Dashboard statistics and public cryptographic/reviewer metadata endpoints."""

from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from app.config import AUTHORIZED_REVIEWERS
from app.crypto.signing import Ed25519KeyManager
from app.database import repositories as repo
from app.deps import get_db, get_key_manager
from app.models.schemas import DashboardStatsResponse

router = APIRouter(tags=["dashboard"])


@router.get("/api/dashboard/stats", response_model=DashboardStatsResponse)
def dashboard_stats(conn: sqlite3.Connection = Depends(get_db)) -> DashboardStatsResponse:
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
def list_authorized_reviewers() -> list[dict]:
    """List authorized human reviewers for the MVP approval center."""
    return [
        {
            "email": email,
            "name": info["name"],
            "role": info["role"],
            "max_approval_usd": info["max_approval_usd"],
        }
        for email, info in AUTHORIZED_REVIEWERS.items()
    ]
