"""Unit tests for the deterministic ActionProof policy engine."""

from app.models.schemas import (
    ActionProposalRequest,
    AgentRecord,
    AgentStatus,
    DecisionType,
    PolicyRecord,
)
from app.policy.engine import evaluate_action_against_policies


def _fin09_policy() -> PolicyRecord:
    return PolicyRecord(
        id="FIN-09",
        name="Enterprise AP Policy",
        description="Test policy",
        enabled=True,
        auto_approve_limit=25000.0,
        human_approval_max_limit=100000.0,
        enforce_vendor_allowlist=True,
        approved_vendors=["Apex Logistics Inc.", "CloudScale Infrastructure Ltd."],
        applies_to_action_types=["Supplier payment", "Invoice approval", "Vendor onboarding"],
        require_human_for_actions=["Vendor onboarding"],
        restricted_operations=["wire_transfer_unverified", "bulk_ledger_purge"],
        version=1,
        created_at="2026-01-01T00:00:00Z",
        updated_at="2026-01-01T00:00:00Z",
    )


def _finance_agent(status: AgentStatus = AgentStatus.ACTIVE) -> AgentRecord:
    return AgentRecord(
        id="ap-finance-agent-04",
        name="AP Finance Agent",
        role="Accounts Payable",
        status=status,
        allowed_action_types=["Supplier payment", "Invoice approval", "Vendor onboarding"],
        associated_policies=["FIN-09"],
        created_at="2026-01-01T00:00:00Z",
        updated_at="2026-01-01T00:00:00Z",
    )


def test_scenario_1_automatic_allow():
    proposal = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=10000.0,
        currency="USD",
        description="Monthly logistics invoice",
        requested_operation="disburse_ach_payment",
    )
    res = evaluate_action_against_policies(proposal, _finance_agent(), [_fin09_policy()])
    assert res.decision == DecisionType.ALLOW
    assert res.triggered_policy_id == "FIN-09"
    assert res.triggered_rule_id == "RULE-FIN-09-AUTO-ALLOW"


def test_scenario_2_human_approval_threshold():
    proposal = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=75000.0,
        currency="USD",
        description="Large freight batch",
        requested_operation="disburse_ach_payment",
    )
    res = evaluate_action_against_policies(proposal, _finance_agent(), [_fin09_policy()])
    assert res.decision == DecisionType.REQUIRE_HUMAN
    assert res.triggered_rule_id == "RULE-FIN-09-THRESHOLD"


def test_boundary_thresholds():
    # Exactly $25,000 -> ALLOW
    p_exact_auto = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=25000.0,
        currency="USD",
        description="Boundary auto",
        requested_operation="disburse_ach_payment",
    )
    assert evaluate_action_against_policies(p_exact_auto, _finance_agent(), [_fin09_policy()]).decision == DecisionType.ALLOW

    # $25,000.01 -> REQUIRE_HUMAN
    p_over_auto = p_exact_auto.model_copy(update={"amount": 25000.01})
    assert evaluate_action_against_policies(p_over_auto, _finance_agent(), [_fin09_policy()]).decision == DecisionType.REQUIRE_HUMAN

    # Exactly $100,000 -> REQUIRE_HUMAN
    p_exact_max = p_exact_auto.model_copy(update={"amount": 100000.0})
    assert evaluate_action_against_policies(p_exact_max, _finance_agent(), [_fin09_policy()]).decision == DecisionType.REQUIRE_HUMAN


def test_scenario_3_blocked_unapproved_vendor():
    proposal = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Unknown Supplier",
        amount=5000.0,
        currency="USD",
        description="Unverified vendor payment",
        requested_operation="disburse_ach_payment",
    )
    res = evaluate_action_against_policies(proposal, _finance_agent(), [_fin09_policy()])
    assert res.decision == DecisionType.BLOCK
    assert res.triggered_rule_id == "RULE-FIN-09-VENDOR-ALLOWLIST"


def test_scenario_4_excessive_payment_blocked():
    proposal = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=150000.0,
        currency="USD",
        description="Excessive payment over cap",
        requested_operation="disburse_ach_payment",
    )
    res = evaluate_action_against_policies(proposal, _finance_agent(), [_fin09_policy()])
    assert res.decision == DecisionType.BLOCK
    assert res.triggered_rule_id == "RULE-FIN-09-MAX-CAP"


def test_restricted_operation_and_disabled_agent():
    restricted_prop = ActionProposalRequest(
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=1000.0,
        currency="USD",
        description="Restricted op",
        requested_operation="wire_transfer_unverified",
    )
    res_op = evaluate_action_against_policies(restricted_prop, _finance_agent(), [_fin09_policy()])
    assert res_op.decision == DecisionType.BLOCK
    assert res_op.triggered_rule_id == "RULE-FIN-09-RESTRICTED-OP"

    disabled_res = evaluate_action_against_policies(
        restricted_prop.model_copy(update={"requested_operation": "disburse_ach_payment"}),
        _finance_agent(AgentStatus.DISABLED),
        [_fin09_policy()],
    )
    assert disabled_res.decision == DecisionType.BLOCK
    assert disabled_res.triggered_rule_id == "RULE-AGENT-ACTIVE"
