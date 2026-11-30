"""Cryptographic receipt ledger and verification endpoints."""

from __future__ import annotations

import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import CorporateUser, require_permission
from app.crypto.signing import Ed25519KeyManager, compute_sha256_digest
from app.database import repositories as repo
from app.deps import get_db, get_key_manager
from app.models.schemas import (
    ReceiptRecord,
    ReceiptVerifyRequest,
    ReceiptVerifyResponse,
)

router = APIRouter(prefix="/api/receipts", tags=["receipts"])


@router.get("", response_model=list[ReceiptRecord])
def list_receipts(
    decision: Optional[str] = Query(default=None),
    agent_id: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("receipts:read")),
) -> list[ReceiptRecord]:
    return repo.list_receipts(conn, decision=decision, agent_id=agent_id, search=search)


@router.get("/{receipt_id}", response_model=ReceiptRecord)
def get_receipt(
    receipt_id: str,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("receipts:read")),
) -> ReceiptRecord:
    receipt = repo.get_receipt(conn, receipt_id)
    if receipt is None:
        raise HTTPException(status_code=404, detail=f"Receipt '{receipt_id}' not found")
    return receipt


@router.post("/{receipt_id}/verify", response_model=ReceiptVerifyResponse)
def verify_receipt(
    receipt_id: str,
    body: Optional[ReceiptVerifyRequest] = None,
    conn: sqlite3.Connection = Depends(get_db),
    key_manager: Ed25519KeyManager = Depends(get_key_manager),
    _user: CorporateUser = Depends(require_permission("receipts:verify")),
) -> ReceiptVerifyResponse:
    """Verify SHA-256 payload integrity and Ed25519 digital signature for a receipt.

    If `body.payload` is provided (e.g. during tamper-detection testing), we compute
    the SHA-256 digest of the submitted payload and verify both hash match against
    the stored receipt hash and Ed25519 signature validity over the computed digest.
    """
    receipt = repo.get_receipt(conn, receipt_id)
    if receipt is None:
        raise HTTPException(status_code=404, detail=f"Receipt '{receipt_id}' not found")

    target_payload = body.payload if (body is not None and body.payload is not None) else receipt.canonical_payload
    computed_hash = compute_sha256_digest(target_payload)

    payload_integrity_valid = computed_hash == receipt.payload_hash
    signature_valid = key_manager.verify_digest_signature(computed_hash, receipt.signature)
    verified = payload_integrity_valid and signature_valid

    if verified:
        message = (
            "Cryptographic verification PASSED: canonical payload SHA-256 matches stored digest "
            "and Ed25519 signature is authentic."
        )
    elif not payload_integrity_valid:
        message = (
            "TAMPERING DETECTED: Computed SHA-256 digest of payload does NOT match the stored receipt hash. "
            "Ed25519 signature verification failed for the modified payload."
        )
    else:
        message = "SIGNATURE INVALID: Ed25519 signature does not verify against the receipt digest."

    return ReceiptVerifyResponse(
        receipt_id=receipt.id,
        verified=verified,
        payload_integrity_valid=payload_integrity_valid,
        signature_valid=signature_valid,
        stored_hash=receipt.payload_hash,
        computed_hash=computed_hash,
        public_key_fingerprint=receipt.public_key_fingerprint,
        message=message,
    )
