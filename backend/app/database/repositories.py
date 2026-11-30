"""Database repository functions for ActionProof."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import json
import sqlite3
from typing import Optional
import uuid

from app.models.schemas import (
    ActionRecord,
    AgentCreateRequest,
    AgentRecord,
    AgentStatus,
    AgentUpdateRequest,
    ApprovalRecord,
    ApprovalStatus,
    DashboardStatsResponse,
    DecisionDistributionPoint,
    DecisionType,
    EvaluatedRuleTrace,
    PolicyAuditRecord,
    PolicyCreateRequest,
    PolicyRecord,
    PolicyUpdateRequest,
    ReceiptRecord,
    RiskBreakdownPoint,
    VolumePoint,
)


def _row_to_policy(row: sqlite3.Row) -> PolicyRecord:
    return PolicyRecord(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        enabled=bool(row["enabled"]),
        auto_approve_limit=row["auto_approve_limit"],
        human_approval_max_limit=row["human_approval_max_limit"],
        enforce_vendor_allowlist=bool(row["enforce_vendor_allowlist"]),
        approved_vendors=json.loads(row["approved_vendors_json"]),
        applies_to_action_types=json.loads(row["applies_to_action_types_json"]),
        require_human_for_actions=json.loads(row["require_human_for_actions_json"]),
        restricted_operations=json.loads(row["restricted_operations_json"]),
        version=row["version"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_agent(row: sqlite3.Row) -> AgentRecord:
    return AgentRecord(
        id=row["id"],
        name=row["name"],
        role=row["role"],
        status=AgentStatus(row["status"]),
        allowed_action_types=json.loads(row["allowed_action_types_json"]),
        associated_policies=json.loads(row["associated_policies_json"]),
        total_requests=row["total_requests"] if "total_requests" in row.keys() else 0,
        blocked_requests=row["blocked_requests"] if "blocked_requests" in row.keys() else 0,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_action(row: sqlite3.Row) -> ActionRecord:
    traces_raw = json.loads(row["evaluated_rules_json"])
    return ActionRecord(
        id=row["id"],
        agent_id=row["agent_id"],
        action_type=row["action_type"],
        recipient=row["recipient"],
        amount=row["amount"],
        currency=row["currency"],
        description=row["description"],
        requested_operation=row["requested_operation"],
        decision=DecisionType(row["decision"]),
        triggered_rule_id=row["triggered_rule_id"],
        triggered_policy_id=row["triggered_policy_id"],
        triggered_rule_name=row["triggered_rule_name"],
        reason=row["reason"],
        risk_score=row["risk_score"],
        risk_level=row["risk_level"],
        evaluated_rules=[EvaluatedRuleTrace(**t) for t in traces_raw],
        canonical_payload=json.loads(row["canonical_payload_json"]),
        payload_digest=row["payload_digest"],
        execution_status=row["execution_status"],
        execution_result=json.loads(row["execution_result_json"]) if row["execution_result_json"] else None,
        approval_id=row["approval_id"],
        receipt_id=row["receipt_id"],
        created_at=row["created_at"],
    )


def _row_to_approval(row: sqlite3.Row) -> ApprovalRecord:
    return ApprovalRecord(
        id=row["id"],
        action_id=row["action_id"],
        agent_id=row["agent_id"],
        action_type=row["action_type"],
        recipient=row["recipient"],
        amount=row["amount"],
        currency=row["currency"],
        description=row["description"],
        requested_operation=row["requested_operation"],
        escalation_reason=row["escalation_reason"],
        triggered_rule_id=row["triggered_rule_id"],
        triggered_policy_id=row["triggered_policy_id"],
        payload_digest=row["payload_digest"],
        status=ApprovalStatus(row["status"]),
        reviewer_email=row["reviewer_email"],
        reviewer_name=row["reviewer_name"],
        reviewer_role=row["reviewer_role"],
        decision_note=row["decision_note"],
        receipt_id=row["receipt_id"],
        created_at=row["created_at"],
        resolved_at=row["resolved_at"],
    )


def _row_to_receipt(row: sqlite3.Row) -> ReceiptRecord:
    return ReceiptRecord(
        id=row["id"],
        action_id=row["action_id"],
        approval_id=row["approval_id"],
        agent_id=row["agent_id"],
        action_type=row["action_type"],
        recipient=row["recipient"],
        amount=row["amount"],
        currency=row["currency"],
        requested_operation=row["requested_operation"],
        decision=DecisionType(row["decision"]),
        triggered_rule_id=row["triggered_rule_id"],
        triggered_policy_id=row["triggered_policy_id"],
        canonical_payload=json.loads(row["canonical_payload_json"]),
        payload_hash=row["payload_hash"],
        signature=row["signature"],
        public_key_fingerprint=row["public_key_fingerprint"],
        approval_identity=row["approval_identity"],
        execution_result=json.loads(row["execution_result_json"]) if row["execution_result_json"] else None,
        created_at=row["created_at"],
    )


# --- Agents ---

def list_agents(conn: sqlite3.Connection) -> list[AgentRecord]:
    rows = conn.execute(
        """
        SELECT a.*,
               COALESCE(stats.total_requests, 0) AS total_requests,
               COALESCE(stats.blocked_requests, 0) AS blocked_requests
        FROM agents a
        LEFT JOIN (
            SELECT agent_id,
                   COUNT(*) AS total_requests,
                   SUM(CASE WHEN decision = 'BLOCK' THEN 1 ELSE 0 END) AS blocked_requests
            FROM actions
            GROUP BY agent_id
        ) stats ON a.id = stats.agent_id
        ORDER BY a.created_at ASC
        """
    ).fetchall()
    return [_row_to_agent(r) for r in rows]


def get_agent(conn: sqlite3.Connection, agent_id: str) -> Optional[AgentRecord]:
    row = conn.execute(
        """
        SELECT a.*,
               COALESCE(stats.total_requests, 0) AS total_requests,
               COALESCE(stats.blocked_requests, 0) AS blocked_requests
        FROM agents a
        LEFT JOIN (
            SELECT agent_id,
                   COUNT(*) AS total_requests,
                   SUM(CASE WHEN decision = 'BLOCK' THEN 1 ELSE 0 END) AS blocked_requests
            FROM actions
            GROUP BY agent_id
        ) stats ON a.id = stats.agent_id
        WHERE a.id = ?
        """,
        (agent_id,),
    ).fetchone()
    return _row_to_agent(row) if row else None


def create_agent(conn: sqlite3.Connection, payload: AgentCreateRequest) -> AgentRecord:
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO agents (
            id, name, role, status, allowed_action_types_json, associated_policies_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.id,
            payload.name,
            payload.role,
            payload.status.value,
            json.dumps(payload.allowed_action_types),
            json.dumps(payload.associated_policies),
            now,
            now,
        ),
    )
    conn.commit()
    created = get_agent(conn, payload.id)
    assert created is not None
    return created


def update_agent(conn: sqlite3.Connection, agent_id: str, payload: AgentUpdateRequest) -> Optional[AgentRecord]:
    existing = get_agent(conn, agent_id)
    if existing is None:
        return None
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        UPDATE agents
        SET name = ?,
            role = ?,
            status = ?,
            allowed_action_types_json = ?,
            associated_policies_json = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            payload.name if payload.name is not None else existing.name,
            payload.role if payload.role is not None else existing.role,
            payload.status.value if payload.status is not None else existing.status.value,
            json.dumps(payload.allowed_action_types if payload.allowed_action_types is not None else existing.allowed_action_types),
            json.dumps(payload.associated_policies if payload.associated_policies is not None else existing.associated_policies),
            now,
            agent_id,
        ),
    )
    conn.commit()
    return get_agent(conn, agent_id)


# --- Policies ---

def list_policies(conn: sqlite3.Connection) -> list[PolicyRecord]:
    rows = conn.execute("SELECT * FROM policies ORDER BY id ASC").fetchall()
    return [_row_to_policy(r) for r in rows]


def get_policy(conn: sqlite3.Connection, policy_id: str) -> Optional[PolicyRecord]:
    row = conn.execute("SELECT * FROM policies WHERE id = ?", (policy_id,)).fetchone()
    return _row_to_policy(row) if row else None


def create_policy(conn: sqlite3.Connection, payload: PolicyCreateRequest) -> PolicyRecord:
    now = datetime.now(timezone.utc).isoformat()
    policy_id = payload.id or f"POL-{uuid.uuid4().hex[:6].upper()}"
    conn.execute(
        """
        INSERT INTO policies (
            id, name, description, enabled, auto_approve_limit, human_approval_max_limit,
            enforce_vendor_allowlist, approved_vendors_json, applies_to_action_types_json,
            require_human_for_actions_json, restricted_operations_json, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        """,
        (
            policy_id,
            payload.name,
            payload.description,
            1 if payload.enabled else 0,
            payload.auto_approve_limit,
            payload.human_approval_max_limit,
            1 if payload.enforce_vendor_allowlist else 0,
            json.dumps(payload.approved_vendors),
            json.dumps(payload.applies_to_action_types),
            json.dumps(payload.require_human_for_actions),
            json.dumps(payload.restricted_operations),
            now,
            now,
        ),
    )
    created = get_policy(conn, policy_id)
    assert created is not None
    conn.execute(
        """
        INSERT INTO policy_audit_history (
            id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
        ) VALUES (?, ?, 'CREATED', ?, ?, NULL, ?, ?)
        """,
        (
            f"PAUD-{uuid.uuid4().hex[:8].upper()}",
            policy_id,
            payload.updated_by,
            f"Created policy {policy_id} ({created.name})",
            json.dumps(created.model_dump()),
            now,
        ),
    )
    conn.commit()
    return created


def update_policy(conn: sqlite3.Connection, policy_id: str, payload: PolicyUpdateRequest) -> Optional[PolicyRecord]:
    existing = get_policy(conn, policy_id)
    if existing is None:
        return None
    now = datetime.now(timezone.utc).isoformat()
    prev_dict = existing.model_dump()

    new_name = payload.name if payload.name is not None else existing.name
    new_desc = payload.description if payload.description is not None else existing.description
    new_enabled = payload.enabled if payload.enabled is not None else existing.enabled
    new_auto = payload.auto_approve_limit if "auto_approve_limit" in payload.model_fields_set else existing.auto_approve_limit
    new_max = payload.human_approval_max_limit if "human_approval_max_limit" in payload.model_fields_set else existing.human_approval_max_limit
    new_enforce_v = payload.enforce_vendor_allowlist if payload.enforce_vendor_allowlist is not None else existing.enforce_vendor_allowlist
    new_vendors = payload.approved_vendors if payload.approved_vendors is not None else existing.approved_vendors
    new_actions = payload.applies_to_action_types if payload.applies_to_action_types is not None else existing.applies_to_action_types
    new_human_acts = payload.require_human_for_actions if payload.require_human_for_actions is not None else existing.require_human_for_actions
    new_restricted = payload.restricted_operations if payload.restricted_operations is not None else existing.restricted_operations
    new_version = existing.version + 1

    conn.execute(
        """
        UPDATE policies
        SET name = ?,
            description = ?,
            enabled = ?,
            auto_approve_limit = ?,
            human_approval_max_limit = ?,
            enforce_vendor_allowlist = ?,
            approved_vendors_json = ?,
            applies_to_action_types_json = ?,
            require_human_for_actions_json = ?,
            restricted_operations_json = ?,
            version = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            new_name,
            new_desc,
            1 if new_enabled else 0,
            new_auto,
            new_max,
            1 if new_enforce_v else 0,
            json.dumps(new_vendors),
            json.dumps(new_actions),
            json.dumps(new_human_acts),
            json.dumps(new_restricted),
            new_version,
            now,
            policy_id,
        ),
    )

    updated = get_policy(conn, policy_id)
    assert updated is not None

    changes = []
    if existing.enabled != updated.enabled:
        changes.append(f"enabled={updated.enabled}")
    if existing.auto_approve_limit != updated.auto_approve_limit:
        changes.append(f"auto_limit={updated.auto_approve_limit}")
    if existing.human_approval_max_limit != updated.human_approval_max_limit:
        changes.append(f"max_limit={updated.human_approval_max_limit}")
    if existing.approved_vendors != updated.approved_vendors:
        changes.append(f"vendors({len(updated.approved_vendors)})")
    if existing.restricted_operations != updated.restricted_operations:
        changes.append(f"restricted_ops({len(updated.restricted_operations)})")
    if existing.require_human_for_actions != updated.require_human_for_actions:
        changes.append("human_actions")
    summary = f"Updated policy {policy_id} v{updated.version}" + (f": {', '.join(changes)}" if changes else "")

    conn.execute(
        """
        INSERT INTO policy_audit_history (
            id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
        ) VALUES (?, ?, 'UPDATED', ?, ?, ?, ?, ?)
        """,
        (
            f"PAUD-{uuid.uuid4().hex[:8].upper()}",
            policy_id,
            payload.updated_by,
            summary,
            json.dumps(prev_dict),
            json.dumps(updated.model_dump()),
            now,
        ),
    )
    conn.commit()
    return updated


def list_policy_audit_history(conn: sqlite3.Connection, policy_id: Optional[str] = None) -> list[PolicyAuditRecord]:
    if policy_id:
        rows = conn.execute(
            "SELECT * FROM policy_audit_history WHERE policy_id = ? ORDER BY created_at DESC",
            (policy_id,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM policy_audit_history ORDER BY created_at DESC LIMIT 100").fetchall()
    return [
        PolicyAuditRecord(
            id=r["id"],
            policy_id=r["policy_id"],
            change_type=r["change_type"],
            changed_by=r["changed_by"],
            summary=r["summary"],
            previous_state=json.loads(r["previous_state_json"]) if r["previous_state_json"] else None,
            new_state=json.loads(r["new_state_json"]),
            created_at=r["created_at"],
        )
        for r in rows
    ]


# --- Actions, Approvals, Receipts ---

def list_actions(
    conn: sqlite3.Connection,
    decision: Optional[str] = None,
    agent_id: Optional[str] = None,
    search: Optional[str] = None,
) -> list[ActionRecord]:
    query = "SELECT * FROM actions WHERE 1=1"
    params: list[str] = []
    if decision:
        query += " AND decision = ?"
        params.append(decision)
    if agent_id:
        query += " AND agent_id = ?"
        params.append(agent_id)
    if search:
        query += " AND (id LIKE ? OR agent_id LIKE ? OR recipient LIKE ? OR action_type LIKE ? OR description LIKE ?)"
        like = f"%{search}%"
        params.extend([like, like, like, like, like])
    query += " ORDER BY created_at DESC"
    rows = conn.execute(query, params).fetchall()
    return [_row_to_action(r) for r in rows]


def get_action(conn: sqlite3.Connection, action_id: str) -> Optional[ActionRecord]:
    row = conn.execute("SELECT * FROM actions WHERE id = ?", (action_id,)).fetchone()
    return _row_to_action(row) if row else None


def list_approvals(conn: sqlite3.Connection, status: Optional[str] = None) -> list[ApprovalRecord]:
    if status:
        rows = conn.execute(
            "SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC",
            (status,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM approvals ORDER BY created_at DESC").fetchall()
    return [_row_to_approval(r) for r in rows]


def get_approval(conn: sqlite3.Connection, approval_id: str) -> Optional[ApprovalRecord]:
    row = conn.execute("SELECT * FROM approvals WHERE id = ?", (approval_id,)).fetchone()
    return _row_to_approval(row) if row else None


def list_receipts(
    conn: sqlite3.Connection,
    decision: Optional[str] = None,
    agent_id: Optional[str] = None,
    search: Optional[str] = None,
) -> list[ReceiptRecord]:
    query = "SELECT * FROM receipts WHERE 1=1"
    params: list[str] = []
    if decision:
        query += " AND decision = ?"
        params.append(decision)
    if agent_id:
        query += " AND agent_id = ?"
        params.append(agent_id)
    if search:
        query += " AND (id LIKE ? OR action_id LIKE ? OR agent_id LIKE ? OR recipient LIKE ? OR payload_hash LIKE ?)"
        like = f"%{search}%"
        params.extend([like, like, like, like, like])
    query += " ORDER BY created_at DESC"
    rows = conn.execute(query, params).fetchall()
    return [_row_to_receipt(r) for r in rows]


def get_receipt(conn: sqlite3.Connection, receipt_id: str) -> Optional[ReceiptRecord]:
    row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
    return _row_to_receipt(row) if row else None


# --- Dashboard stats ---

def get_dashboard_stats(conn: sqlite3.Connection) -> DashboardStatsResponse:
    actions = list_actions(conn)
    total_actions = len(actions)
    allowed_actions = sum(1 for a in actions if a.decision == DecisionType.ALLOW)
    require_human_actions = sum(1 for a in actions if a.decision == DecisionType.REQUIRE_HUMAN)
    blocked_actions = sum(1 for a in actions if a.decision == DecisionType.BLOCK)
    policy_violations = blocked_actions

    pending_approvals = conn.execute("SELECT COUNT(*) FROM approvals WHERE status = 'PENDING'").fetchone()[0]
    total_receipts = conn.execute("SELECT COUNT(*) FROM receipts").fetchone()[0]
    active_agents = conn.execute("SELECT COUNT(*) FROM agents WHERE status = 'active'").fetchone()[0]
    active_policies = conn.execute("SELECT COUNT(*) FROM policies WHERE enabled = 1").fetchone()[0]

    # Action volume grouped by YYYY-MM-DD
    vol_map: dict[str, dict[str, int]] = defaultdict(lambda: {"ALLOW": 0, "REQUIRE_HUMAN": 0, "BLOCK": 0})
    for a in actions:
        day = a.created_at[:10]
        vol_map[day][a.decision.value] += 1

    action_volume = [
        VolumePoint(
            date=day,
            ALLOW=counts["ALLOW"],
            REQUIRE_HUMAN=counts["REQUIRE_HUMAN"],
            BLOCK=counts["BLOCK"],
            total=counts["ALLOW"] + counts["REQUIRE_HUMAN"] + counts["BLOCK"],
        )
        for day, counts in sorted(vol_map.items())
    ]

    decision_distribution = [
        DecisionDistributionPoint(decision="ALLOW", count=allowed_actions),
        DecisionDistributionPoint(decision="REQUIRE_HUMAN", count=require_human_actions),
        DecisionDistributionPoint(decision="BLOCK", count=blocked_actions),
    ]

    risk_counts = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0}
    for a in actions:
        lvl = a.risk_level if a.risk_level in risk_counts else "MEDIUM"
        risk_counts[lvl] += 1
    risk_overview = [
        RiskBreakdownPoint(level=lvl, count=risk_counts[lvl])
        for lvl in ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    ]

    return DashboardStatsResponse(
        total_actions=total_actions,
        allowed_actions=allowed_actions,
        require_human_actions=require_human_actions,
        blocked_actions=blocked_actions,
        policy_violations=policy_violations,
        pending_approvals=pending_approvals,
        total_receipts=total_receipts,
        active_agents=active_agents,
        active_policies=active_policies,
        action_volume=action_volume,
        decision_distribution=decision_distribution,
        risk_overview=risk_overview,
        recent_activity=actions[:10],
    )
