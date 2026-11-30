"""Action evaluation, submission, and inspection endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import CorporateUser, require_permission
from app.crypto.signing import (
    Ed25519KeyManager,
    build_action_canonical_payload,
    compute_sha256_digest,
)
from app.database import repositories as repo
from app.deps import get_db, get_key_manager
from app.execution.adapter import execute_simulated_action
from app.models.schemas import (
    ActionProposalRequest,
    ActionRecord,
    DecisionType,
    EvaluateResponse,
    SubmitActionResponse,
)
from app.policy.engine import evaluate_action_against_policies

router = APIRouter(prefix="/api/actions", tags=["actions"])


@router.post("/evaluate", response_model=EvaluateResponse)
def evaluate_action(
    proposal: ActionProposalRequest,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("actions:propose")),
) -> EvaluateResponse:
    """Dry-run deterministic policy evaluation and SHA-256 payload binding without persistence."""
    agent = repo.get_agent(conn, proposal.agent_id)
    policies = repo.list_policies(conn)
    evaluation = evaluate_action_against_policies(proposal, agent, policies)

    preview_id = "PREVIEW"
    canonical = build_action_canonical_payload(
        action_id=preview_id,
        agent_id=proposal.agent_id,
        action_type=proposal.action_type,
        recipient=proposal.recipient,
        amount=proposal.amount,
        currency=proposal.currency,
        description=proposal.description,
        requested_operation=proposal.requested_operation,
    )
    digest = compute_sha256_digest(canonical)
    return EvaluateResponse(
        evaluation=evaluation,
        canonical_payload=canonical,
        payload_digest=digest,
    )


@router.post("/submit", response_model=SubmitActionResponse, status_code=201)
def submit_action(
    proposal: ActionProposalRequest,
    conn: sqlite3.Connection = Depends(get_db),
    key_manager: Ed25519KeyManager = Depends(get_key_manager),
    _user: CorporateUser = Depends(require_permission("actions:propose")),
) -> SubmitActionResponse:
    """Evaluate an AI agent action server-side, bind SHA-256 digest, and route to execution, approval, or block."""
    agent = repo.get_agent(conn, proposal.agent_id)
    policies = repo.list_policies(conn)
    evaluation = evaluate_action_against_policies(proposal, agent, policies)

    action_id = f"ACT-{uuid.uuid4().hex[:8].upper()}"
    now = datetime.now(timezone.utc).isoformat()
    canonical = build_action_canonical_payload(
        action_id=action_id,
        agent_id=proposal.agent_id,
        action_type=proposal.action_type,
        recipient=proposal.recipient,
        amount=proposal.amount,
        currency=proposal.currency,
        description=proposal.description,
        requested_operation=proposal.requested_operation,
    )
    digest = compute_sha256_digest(canonical)
    traces_json = json.dumps([t.model_dump() for t in evaluation.evaluated_rules])

    approval_id: Optional[str] = None
    receipt_id: Optional[str] = None
    exec_status = "BLOCKED"
    exec_result: Optional[dict] = None
    fingerprint = key_manager.public_key_fingerprint()

    if evaluation.decision == DecisionType.ALLOW:
        receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
        signature = key_manager.sign_digest(digest)
        if not key_manager.verify_digest_signature(digest, signature):
            raise HTTPException(status_code=500, detail="Server Ed25519 signature self-check failed")

        exec_status = "EXECUTED_SIMULATED"
        exec_result = execute_simulated_action(
            action_id=action_id,
            agent_id=proposal.agent_id,
            action_type=proposal.action_type,
            recipient=proposal.recipient,
            amount=proposal.amount,
            currency=proposal.currency,
            requested_operation=proposal.requested_operation,
            payload_digest=digest,
            signature=signature,
        )
        conn.execute(
            """
            INSERT INTO receipts (
                id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                requested_operation, decision, triggered_rule_id, triggered_policy_id,
                canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                receipt_id,
                action_id,
                proposal.agent_id,
                proposal.action_type,
                proposal.recipient,
                round(float(proposal.amount), 2),
                proposal.currency,
                proposal.requested_operation,
                evaluation.decision.value,
                evaluation.triggered_rule_id,
                evaluation.triggered_policy_id,
                json.dumps(canonical),
                digest,
                signature,
                fingerprint,
                "AUTO-POLICY-ENGINE",
                json.dumps(exec_result),
                now,
            ),
        )

    elif evaluation.decision == DecisionType.REQUIRE_HUMAN:
        approval_id = f"APR-{uuid.uuid4().hex[:8].upper()}"
        exec_status = "PENDING_HUMAN_APPROVAL"
        conn.execute(
            """
            INSERT INTO approvals (
                id, action_id, agent_id, action_type, recipient, amount, currency,
                description, requested_operation, escalation_reason, triggered_rule_id,
                triggered_policy_id, payload_digest, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
            """,
            (
                approval_id,
                action_id,
                proposal.agent_id,
                proposal.action_type,
                proposal.recipient,
                round(float(proposal.amount), 2),
                proposal.currency,
                proposal.description,
                proposal.requested_operation,
                evaluation.reason,
                evaluation.triggered_rule_id,
                evaluation.triggered_policy_id,
                digest,
                now,
            ),
        )

    else:  # BLOCK
        receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
        signature = key_manager.sign_digest(digest)
        exec_status = "BLOCKED"
        exec_result = {
            "mode": "ISOLATED_SIMULATION_ADAPTER",
            "status": "EXECUTION_PREVENTED",
            "reason": evaluation.reason,
            "blocked_at": now,
        }
        conn.execute(
            """
            INSERT INTO receipts (
                id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                requested_operation, decision, triggered_rule_id, triggered_policy_id,
                canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            """,
            (
                receipt_id,
                action_id,
                proposal.agent_id,
                proposal.action_type,
                proposal.recipient,
                round(float(proposal.amount), 2),
                proposal.currency,
                proposal.requested_operation,
                evaluation.decision.value,
                evaluation.triggered_rule_id,
                evaluation.triggered_policy_id,
                json.dumps(canonical),
                digest,
                signature,
                fingerprint,
                json.dumps(exec_result),
                now,
            ),
        )

    conn.execute(
        """
        INSERT INTO actions (
            id, agent_id, action_type, recipient, amount, currency, description,
            requested_operation, decision, triggered_rule_id, triggered_policy_id,
            triggered_rule_name, reason, risk_score, risk_level, evaluated_rules_json,
            canonical_payload_json, payload_digest, execution_status, execution_result_json,
            approval_id, receipt_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            action_id,
            proposal.agent_id,
            proposal.action_type,
            proposal.recipient,
            round(float(proposal.amount), 2),
            proposal.currency,
            proposal.description,
            proposal.requested_operation,
            evaluation.decision.value,
            evaluation.triggered_rule_id,
            evaluation.triggered_policy_id,
            evaluation.triggered_rule_name,
            evaluation.reason,
            evaluation.risk_score,
            evaluation.risk_level,
            traces_json,
            json.dumps(canonical),
            digest,
            exec_status,
            json.dumps(exec_result) if exec_result else None,
            approval_id,
            receipt_id,
            now,
        ),
    )
    conn.commit()

    action_rec = repo.get_action(conn, action_id)
    assert action_rec is not None
    approval_rec = repo.get_approval(conn, approval_id) if approval_id else None
    receipt_rec = repo.get_receipt(conn, receipt_id) if receipt_id else None

    return SubmitActionResponse(
        action=action_rec,
        approval=approval_rec,
        receipt=receipt_rec,
    )


@router.get("", response_model=list[ActionRecord])
def get_actions(
    decision: Optional[str] = Query(default=None),
    agent_id: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("actions:read")),
) -> list[ActionRecord]:
    return repo.list_actions(conn, decision=decision, agent_id=agent_id, search=search)


@router.get("/{action_id}", response_model=ActionRecord)
def get_action_detail(
    action_id: str,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("actions:read")),
) -> ActionRecord:
    action = repo.get_action(conn, action_id)
    if action is None:
        raise HTTPException(status_code=404, detail=f"Action '{action_id}' not found")
    return action
