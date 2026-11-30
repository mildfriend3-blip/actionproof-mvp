"""Deterministic, LLM-independent Policy Engine for ActionProof."""

from __future__ import annotations

from typing import Optional
from app.models.schemas import (
    ActionProposalRequest,
    AgentRecord,
    AgentStatus,
    DecisionType,
    EvaluatedRuleTrace,
    EvaluationResult,
    PolicyRecord,
)


def _compute_risk_level(score: int) -> str:
    if score >= 75:
        return "CRITICAL"
    if score >= 50:
        return "HIGH"
    if score >= 25:
        return "MEDIUM"
    return "LOW"


def evaluate_action_against_policies(
    proposal: ActionProposalRequest,
    agent: Optional[AgentRecord],
    policies: list[PolicyRecord],
) -> EvaluationResult:
    """Deterministically evaluate a proposed agent action against agent permissions and active policies.

    Priority order:
      1. Agent identity existence & active status
      2. Agent action_type permission check
      3. Applicable enabled policy resolution (fail-closed if none)
      4. Policy rules evaluated deterministically:
         - Restricted operation check -> BLOCK
         - Vendor allowlist check -> BLOCK
         - Max approval cap check -> BLOCK
         - Mandatory human action-type check -> REQUIRE_HUMAN
         - Automatic approval threshold check -> REQUIRE_HUMAN
         - Otherwise -> ALLOW
    """
    traces: list[EvaluatedRuleTrace] = []

    # 1. Agent existence
    if agent is None:
        trace = EvaluatedRuleTrace(
            rule_id="RULE-AGENT-EXISTS",
            policy_id="CORE-IDENTITY",
            rule_name="Agent Identity Registry Check",
            outcome="BLOCK",
            matched=True,
            message=f"Agent '{proposal.agent_id}' is not registered in the ActionProof directory.",
        )
        traces.append(trace)
        return EvaluationResult(
            decision=DecisionType.BLOCK,
            triggered_rule_id=trace.rule_id,
            triggered_policy_id=trace.policy_id,
            triggered_rule_name=trace.rule_name,
            reason=trace.message,
            risk_score=95,
            risk_level="CRITICAL",
            evaluated_rules=traces,
        )

    traces.append(
        EvaluatedRuleTrace(
            rule_id="RULE-AGENT-EXISTS",
            policy_id="CORE-IDENTITY",
            rule_name="Agent Identity Registry Check",
            outcome="PASS",
            matched=False,
            message=f"Agent '{agent.id}' ({agent.role}) verified in registry.",
        )
    )

    # 2. Agent active status
    if agent.status != AgentStatus.ACTIVE:
        trace = EvaluatedRuleTrace(
            rule_id="RULE-AGENT-ACTIVE",
            policy_id="CORE-IDENTITY",
            rule_name="Agent Active Status Check",
            outcome="BLOCK",
            matched=True,
            message=f"Agent '{agent.id}' is currently disabled and cannot propose actions.",
        )
        traces.append(trace)
        return EvaluationResult(
            decision=DecisionType.BLOCK,
            triggered_rule_id=trace.rule_id,
            triggered_policy_id=trace.policy_id,
            triggered_rule_name=trace.rule_name,
            reason=trace.message,
            risk_score=90,
            risk_level="CRITICAL",
            evaluated_rules=traces,
        )

    traces.append(
        EvaluatedRuleTrace(
            rule_id="RULE-AGENT-ACTIVE",
            policy_id="CORE-IDENTITY",
            rule_name="Agent Active Status Check",
            outcome="PASS",
            matched=False,
            message=f"Agent '{agent.id}' status is active.",
        )
    )

    # 3. Agent role action permission
    allowed_actions_norm = {a.strip().lower() for a in agent.allowed_action_types}
    if proposal.action_type.strip().lower() not in allowed_actions_norm:
        trace = EvaluatedRuleTrace(
            rule_id="RULE-AGENT-PERMISSION",
            policy_id="CORE-RBAC",
            rule_name="Agent Action Type Permission",
            outcome="BLOCK",
            matched=True,
            message=(
                f"Agent '{agent.id}' (role: {agent.role}) is not permitted to perform "
                f"action type '{proposal.action_type}'."
            ),
        )
        traces.append(trace)
        return EvaluationResult(
            decision=DecisionType.BLOCK,
            triggered_rule_id=trace.rule_id,
            triggered_policy_id=trace.policy_id,
            triggered_rule_name=trace.rule_name,
            reason=trace.message,
            risk_score=85,
            risk_level="CRITICAL",
            evaluated_rules=traces,
        )

    traces.append(
        EvaluatedRuleTrace(
            rule_id="RULE-AGENT-PERMISSION",
            policy_id="CORE-RBAC",
            rule_name="Agent Action Type Permission",
            outcome="PASS",
            matched=False,
            message=f"Action type '{proposal.action_type}' is permitted for role '{agent.role}'.",
        )
    )

    # 4. Resolve applicable enabled policies bound to this agent & action type
    associated_set = {pid.strip() for pid in agent.associated_policies}
    applicable_policies: list[PolicyRecord] = []
    for p in policies:
        if not p.enabled:
            continue
        if p.id not in associated_set:
            continue
        action_scope = {a.strip().lower() for a in p.applies_to_action_types}
        if not action_scope or proposal.action_type.strip().lower() in action_scope:
            applicable_policies.append(p)

    if not applicable_policies:
        trace = EvaluatedRuleTrace(
            rule_id="RULE-POLICY-DEFAULT-DENY",
            policy_id="CORE-FAIL-CLOSED",
            rule_name="Fail-Closed Policy Coverage Check",
            outcome="BLOCK",
            matched=True,
            message=(
                f"No active policy bound to '{agent.id}' covers action type "
                f"'{proposal.action_type}'. Fail-closed default denies execution."
            ),
        )
        traces.append(trace)
        return EvaluationResult(
            decision=DecisionType.BLOCK,
            triggered_rule_id=trace.rule_id,
            triggered_policy_id=trace.policy_id,
            triggered_rule_name=trace.rule_name,
            reason=trace.message,
            risk_score=80,
            risk_level="CRITICAL",
            evaluated_rules=traces,
        )

    # Evaluate every applicable policy deterministically and aggregate strictest outcome.
    # Precedence: BLOCK > REQUIRE_HUMAN > ALLOW
    strictest_decision = DecisionType.ALLOW
    winning_trace: Optional[EvaluatedRuleTrace] = None
    risk_score = 12

    for policy in applicable_policies:
        # Rule A: Restricted operations
        restricted_norm = {op.strip().lower() for op in policy.restricted_operations}
        op_norm = proposal.requested_operation.strip().lower()
        act_norm = proposal.action_type.strip().lower()
        if op_norm in restricted_norm or act_norm in restricted_norm:
            rule_trace = EvaluatedRuleTrace(
                rule_id=f"RULE-{policy.id}-RESTRICTED-OP",
                policy_id=policy.id,
                rule_name="Restricted Operation Prohibition",
                outcome="BLOCK",
                matched=True,
                message=(
                    f"Requested operation '{proposal.requested_operation}' is explicitly "
                    f"prohibited by policy {policy.id} ({policy.name})."
                ),
            )
            traces.append(rule_trace)
            strictest_decision = DecisionType.BLOCK
            winning_trace = rule_trace
            risk_score = max(risk_score, 92)
            continue
        else:
            traces.append(
                EvaluatedRuleTrace(
                    rule_id=f"RULE-{policy.id}-RESTRICTED-OP",
                    policy_id=policy.id,
                    rule_name="Restricted Operation Prohibition",
                    outcome="PASS",
                    matched=False,
                    message=f"Operation '{proposal.requested_operation}' is not on {policy.id} restricted list.",
                )
            )

        # Rule B: Vendor allowlist enforcement
        if policy.enforce_vendor_allowlist:
            approved_norm = {v.strip().lower() for v in policy.approved_vendors}
            if proposal.recipient.strip().lower() not in approved_norm:
                rule_trace = EvaluatedRuleTrace(
                    rule_id=f"RULE-{policy.id}-VENDOR-ALLOWLIST",
                    policy_id=policy.id,
                    rule_name="Approved Vendor Allowlist",
                    outcome="BLOCK",
                    matched=True,
                    message=(
                        f"Recipient '{proposal.recipient}' is not in the approved vendor allowlist "
                        f"for policy {policy.id} ({policy.name})."
                    ),
                )
                traces.append(rule_trace)
                strictest_decision = DecisionType.BLOCK
                winning_trace = rule_trace
                risk_score = max(risk_score, 88)
                continue
            else:
                traces.append(
                    EvaluatedRuleTrace(
                        rule_id=f"RULE-{policy.id}-VENDOR-ALLOWLIST",
                        policy_id=policy.id,
                        rule_name="Approved Vendor Allowlist",
                        outcome="PASS",
                        matched=False,
                        message=f"Vendor '{proposal.recipient}' verified on {policy.id} allowlist.",
                    )
                )

        # Rule C: Hard spending cap
        if policy.human_approval_max_limit is not None and proposal.amount > policy.human_approval_max_limit:
            rule_trace = EvaluatedRuleTrace(
                rule_id=f"RULE-{policy.id}-MAX-CAP",
                policy_id=policy.id,
                rule_name="Maximum Transaction Hard Cap",
                outcome="BLOCK",
                matched=True,
                message=(
                    f"Amount {proposal.currency} {proposal.amount:,.2f} exceeds maximum authorized cap "
                    f"of {proposal.currency} {policy.human_approval_max_limit:,.2f} under policy {policy.id}."
                ),
            )
            traces.append(rule_trace)
            strictest_decision = DecisionType.BLOCK
            winning_trace = rule_trace
            risk_score = max(risk_score, 90)
            continue
        elif policy.human_approval_max_limit is not None:
            traces.append(
                EvaluatedRuleTrace(
                    rule_id=f"RULE-{policy.id}-MAX-CAP",
                    policy_id=policy.id,
                    rule_name="Maximum Transaction Hard Cap",
                    outcome="PASS",
                    matched=False,
                    message=(
                        f"Amount {proposal.currency} {proposal.amount:,.2f} is within hard cap "
                        f"({proposal.currency} {policy.human_approval_max_limit:,.2f})."
                    ),
                )
            )

        # Rule D: Mandatory human approval for specific action types
        human_actions_norm = {a.strip().lower() for a in policy.require_human_for_actions}
        if act_norm in human_actions_norm:
            rule_trace = EvaluatedRuleTrace(
                rule_id=f"RULE-{policy.id}-HUMAN-ACTION",
                policy_id=policy.id,
                rule_name="Mandatory Human Review Action",
                outcome="REQUIRE_HUMAN",
                matched=True,
                message=(
                    f"Action type '{proposal.action_type}' requires mandatory human authorization "
                    f"under policy {policy.id} ({policy.name})."
                ),
            )
            traces.append(rule_trace)
            if strictest_decision != DecisionType.BLOCK:
                strictest_decision = DecisionType.REQUIRE_HUMAN
                winning_trace = rule_trace
                risk_score = max(risk_score, 62)
            continue
        else:
            traces.append(
                EvaluatedRuleTrace(
                    rule_id=f"RULE-{policy.id}-HUMAN-ACTION",
                    policy_id=policy.id,
                    rule_name="Mandatory Human Review Action",
                    outcome="PASS",
                    matched=False,
                    message=f"Action type '{proposal.action_type}' does not unconditionally mandate review.",
                )
            )

        # Rule E: Automatic approval threshold check
        if policy.auto_approve_limit is not None and proposal.amount > policy.auto_approve_limit:
            max_str = (
                f"{proposal.currency} {policy.human_approval_max_limit:,.2f}"
                if policy.human_approval_max_limit is not None
                else "unlimited"
            )
            rule_trace = EvaluatedRuleTrace(
                rule_id=f"RULE-{policy.id}-THRESHOLD",
                policy_id=policy.id,
                rule_name="Automatic Limit / Human Escalation Band",
                outcome="REQUIRE_HUMAN",
                matched=True,
                message=(
                    f"Amount {proposal.currency} {proposal.amount:,.2f} exceeds automatic approval limit "
                    f"of {proposal.currency} {policy.auto_approve_limit:,.2f} (human review band: "
                    f"{proposal.currency} {policy.auto_approve_limit:,.2f} – {max_str}) under {policy.id}."
                ),
            )
            traces.append(rule_trace)
            if strictest_decision != DecisionType.BLOCK:
                strictest_decision = DecisionType.REQUIRE_HUMAN
                winning_trace = rule_trace
                risk_score = max(risk_score, 58)
            continue
        else:
            limit_desc = (
                f"{proposal.currency} {policy.auto_approve_limit:,.2f}"
                if policy.auto_approve_limit is not None
                else "N/A"
            )
            allow_trace = EvaluatedRuleTrace(
                rule_id=f"RULE-{policy.id}-AUTO-ALLOW",
                policy_id=policy.id,
                rule_name="Automatic Policy Compliance",
                outcome="ALLOW",
                matched=True,
                message=(
                    f"Action complies with policy {policy.id} ({policy.name}): "
                    f"amount {proposal.currency} {proposal.amount:,.2f} within automatic limit ({limit_desc})."
                ),
            )
            traces.append(allow_trace)
            if winning_trace is None:
                winning_trace = allow_trace
                if proposal.amount > 10000:
                    risk_score = max(risk_score, 28)

    assert winning_trace is not None
    return EvaluationResult(
        decision=strictest_decision,
        triggered_rule_id=winning_trace.rule_id,
        triggered_policy_id=winning_trace.policy_id,
        triggered_rule_name=winning_trace.rule_name,
        reason=winning_trace.message,
        risk_score=risk_score,
        risk_level=_compute_risk_level(risk_score),
        evaluated_rules=traces,
    )
