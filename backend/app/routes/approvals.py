"""Human Approval Center endpoints with integrity check, Ed25519 signing, and replay protection."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query

from app.config import AUTHORIZED_REVIEWERS
from app.crypto.signing import Ed25519KeyManager, compute_sha256_digest
from app.database import repositories as repo
from app.deps import get_db, get_key_manager
from app.execution.adapter import execute_simulated_action
from app.models.schemas import (
    ApprovalRecord,
    ApproveRequest,
    ReceiptRecord,
    RejectRequest,
)

router = APIRouter(prefix="/api/approvals", tags=["approvals"])


@router.get("", response_model=list[ApprovalRecord])
def list_approvals(
    status: Optional[str] = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
) -> list[ApprovalRecord]:
    return repo.list_approvals(conn, status=status)


@router.post("/{approval_id}/approve")
def approve_action(
    approval_id: str,
    body: ApproveRequest,
    conn: sqlite3.Connection = Depends(get_db),
    key_manager: Ed25519KeyManager = Depends(get_key_manager),
) -> dict:
    """Approve a pending high-risk action:
    1. Authorize reviewer identity.
    2. Require explicit confirmation.
    3. Enforce single-use approval record (prevent replay).
    4. Verify original request payload has not changed & verify SHA-256 digest.
    5. Sign exact digest with server-side Ed25519 private key.
    6. Verify signature independently.
    7. Mark approval completed, record append-only receipt, and execute via isolated simulation adapter.
    """
    if not body.confirmation:
        raise HTTPException(status_code=400, detail="Explicit approval confirmation is required")

    reviewer = AUTHORIZED_REVIEWERS.get(body.reviewer_email.strip().lower())
    if reviewer is None:
        raise HTTPException(
            status_code=403,
            detail=f"Reviewer '{body.reviewer_email}' is not authorized to approve escalated actions",
        )

    approval = repo.get_approval(conn, approval_id)
    if approval is None:
        raise HTTPException(status_code=404, detail=f"Approval '{approval_id}' not found")

    if approval.status.value != "PENDING":
        raise HTTPException(
            status_code=409,
            detail=f"Approval '{approval_id}' is already {approval.status.value}; replay is prohibited",
        )

    if approval.amount > reviewer["max_approval_usd"]:
        raise HTTPException(
            status_code=403,
            detail=(
                f"Reviewer '{reviewer['name']}' max approval authority is "
                f"${reviewer['max_approval_usd']:,.2f}"
            ),
        )

    action = repo.get_action(conn, approval.action_id)
    if action is None:
        raise HTTPException(status_code=404, detail="Associated action record not found")

    # Steps 1 & 2: Verify original request has not changed and verify payload digest
    recomputed_digest = compute_sha256_digest(action.canonical_payload)
    if recomputed_digest != action.payload_digest or recomputed_digest != approval.payload_digest:
        raise HTTPException(
            status_code=409,
            detail="Payload integrity check failed: canonical action payload does not match original SHA-256 digest",
        )

    # Step 3: Sign the exact digest using server-side Ed25519 private key
    signature = key_manager.sign_digest(recomputed_digest)

    # Step 4: Verify signature before executing
    if not key_manager.verify_digest_signature(recomputed_digest, signature):
        raise HTTPException(status_code=500, detail="Ed25519 signature verification failed")

    now = datetime.now(timezone.utc).isoformat()
    receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
    approval_identity = f"{reviewer['name']} ({reviewer['role']}) <{body.reviewer_email.strip().lower()}>"

    # Step 5: Atomic single-use transition (prevents concurrent replay)
    cursor = conn.execute(
        """
        UPDATE approvals
        SET status = 'APPROVED',
            reviewer_email = ?,
            reviewer_name = ?,
            reviewer_role = ?,
            decision_note = ?,
            receipt_id = ?,
            resolved_at = ?
        WHERE id = ? AND status = 'PENDING'
        """,
        (
            body.reviewer_email.strip().lower(),
            reviewer["name"],
            reviewer["role"],
            body.note or "Approved after human security review",
            receipt_id,
            now,
            approval_id,
        ),
    )
    if cursor.rowcount != 1:
        conn.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Approval '{approval_id}' was already consumed; replay rejected",
        )

    # Step 7: Execute ONLY through isolated simulated execution adapter
    exec_result = execute_simulated_action(
        action_id=action.id,
        agent_id=action.agent_id,
        action_type=action.action_type,
        recipient=action.recipient,
        amount=action.amount,
        currency=action.currency,
        requested_operation=action.requested_operation,
        payload_digest=recomputed_digest,
        signature=signature,
    )

    # Step 6: Record result in append-only receipt ledger
    conn.execute(
        """
        INSERT INTO receipts (
            id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
            requested_operation, decision, triggered_rule_id, triggered_policy_id,
            canonical_payload_json, payload_hash, signature, public_key_fingerprint,
            approval_identity, execution_result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            receipt_id,
            action.id,
            approval.id,
            action.agent_id,
            action.action_type,
            action.recipient,
            action.amount,
            action.currency,
            action.requested_operation,
            action.decision.value,
            action.triggered_rule_id,
            action.triggered_policy_id,
            json.dumps(action.canonical_payload),
            recomputed_digest,
            signature,
            key_manager.public_key_fingerprint(),
            approval_identity,
            json.dumps(exec_result),
            now,
        ),
    )

    conn.execute(
        """
        UPDATE actions
        SET execution_status = 'EXECUTED_SIMULATED',
            execution_result_json = ?,
            receipt_id = ?
        WHERE id = ?
        """,
        (json.dumps(exec_result), receipt_id, action.id),
    )
    conn.commit()

    updated_approval = repo.get_approval(conn, approval_id)
    created_receipt: Optional[ReceiptRecord] = repo.get_receipt(conn, receipt_id)
    return {
        "approval": updated_approval,
        "receipt": created_receipt,
        "execution_result": exec_result,
    }


@router.post("/{approval_id}/reject")
def reject_action(
    approval_id: str,
    body: RejectRequest,
    conn: sqlite3.Connection = Depends(get_db),
    key_manager: Ed25519KeyManager = Depends(get_key_manager),
) -> dict:
    """Reject a pending approval request, record reason and tamper-evident receipt, and never execute."""
    reviewer = AUTHORIZED_REVIEWERS.get(body.reviewer_email.strip().lower())
    if reviewer is None:
        raise HTTPException(
            status_code=403,
            detail=f"Reviewer '{body.reviewer_email}' is not authorized to reject escalated actions",
        )

    approval = repo.get_approval(conn, approval_id)
    if approval is None:
        raise HTTPException(status_code=404, detail=f"Approval '{approval_id}' not found")

    if approval.status.value != "PENDING":
        raise HTTPException(
            status_code=409,
            detail=f"Approval '{approval_id}' is already {approval.status.value}; replay is prohibited",
        )

    action = repo.get_action(conn, approval.action_id)
    if action is None:
        raise HTTPException(status_code=404, detail="Associated action record not found")

    now = datetime.now(timezone.utc).isoformat()
    receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
    approval_identity = f"REJECTED by {reviewer['name']} ({reviewer['role']}) <{body.reviewer_email.strip().lower()}>"
    digest = compute_sha256_digest(action.canonical_payload)
    signature = key_manager.sign_digest(digest)

    cursor = conn.execute(
        """
        UPDATE approvals
        SET status = 'REJECTED',
            reviewer_email = ?,
            reviewer_name = ?,
            reviewer_role = ?,
            decision_note = ?,
            receipt_id = ?,
            resolved_at = ?
        WHERE id = ? AND status = 'PENDING'
        """,
        (
            body.reviewer_email.strip().lower(),
            reviewer["name"],
            reviewer["role"],
            body.reason,
            receipt_id,
            now,
            approval_id,
        ),
    )
    if cursor.rowcount != 1:
        conn.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Approval '{approval_id}' was already consumed; replay rejected",
        )

    rejection_record = {
        "mode": "ISOLATED_SIMULATION_ADAPTER",
        "status": "REJECTED_BY_HUMAN",
        "reason": body.reason,
        "rejected_by": approval_identity,
        "rejected_at": now,
    }

    conn.execute(
        """
        INSERT INTO receipts (
            id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
            requested_operation, decision, triggered_rule_id, triggered_policy_id,
            canonical_payload_json, payload_hash, signature, public_key_fingerprint,
            approval_identity, execution_result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            receipt_id,
            action.id,
            approval.id,
            action.agent_id,
            action.action_type,
            action.recipient,
            action.amount,
            action.currency,
            action.requested_operation,
            action.decision.value,
            action.triggered_rule_id,
            action.triggered_policy_id,
            json.dumps(action.canonical_payload),
            digest,
            signature,
            key_manager.public_key_fingerprint(),
            approval_identity,
            json.dumps(rejection_record),
            now,
        ),
    )

    conn.execute(
        """
        UPDATE actions
        SET execution_status = 'REJECTED_BY_HUMAN',
            execution_result_json = ?,
            receipt_id = ?
        WHERE id = ?
        """,
        (json.dumps(rejection_record), receipt_id, action.id),
    )
    conn.commit()

    return {
        "approval": repo.get_approval(conn, approval_id),
        "receipt": repo.get_receipt(conn, receipt_id),
    }
