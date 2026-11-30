"""Pydantic schemas for ActionProof API requests and responses."""

from __future__ import annotations

from enum import Enum
from typing import Any, Optional
from pydantic import BaseModel, Field, field_validator


class DecisionType(str, Enum):
    ALLOW = "ALLOW"
    REQUIRE_HUMAN = "REQUIRE_HUMAN"
    BLOCK = "BLOCK"


class ApprovalStatus(str, Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class AgentStatus(str, Enum):
    ACTIVE = "active"
    DISABLED = "disabled"


class ActionProposalRequest(BaseModel):
    agent_id: str = Field(..., min_length=2, max_length=100)
    action_type: str = Field(..., min_length=2, max_length=100)
    recipient: str = Field(..., min_length=1, max_length=200)
    amount: float = Field(..., ge=0.0)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    description: str = Field(..., min_length=1, max_length=1000)
    requested_operation: str = Field(..., min_length=1, max_length=200)

    @field_validator("agent_id", "action_type", "recipient", "description", "requested_operation")
    @classmethod
    def strip_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank")
        return cleaned

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str) -> str:
        return v.strip().upper()


class EvaluatedRuleTrace(BaseModel):
    rule_id: str
    policy_id: str
    rule_name: str
    outcome: str
    matched: bool
    message: str


class EvaluationResult(BaseModel):
    decision: DecisionType
    triggered_rule_id: str
    triggered_policy_id: str
    triggered_rule_name: str
    reason: str
    risk_score: int = Field(..., ge=0, le=100)
    risk_level: str
    evaluated_rules: list[EvaluatedRuleTrace]


class EvaluateResponse(BaseModel):
    evaluation: EvaluationResult
    canonical_payload: dict[str, Any]
    payload_digest: str


class ActionRecord(BaseModel):
    id: str
    agent_id: str
    action_type: str
    recipient: str
    amount: float
    currency: str
    description: str
    requested_operation: str
    decision: DecisionType
    triggered_rule_id: str
    triggered_policy_id: str
    triggered_rule_name: str
    reason: str
    risk_score: int
    risk_level: str
    evaluated_rules: list[EvaluatedRuleTrace]
    canonical_payload: dict[str, Any]
    payload_digest: str
    execution_status: str
    execution_result: Optional[dict[str, Any]] = None
    approval_id: Optional[str] = None
    receipt_id: Optional[str] = None
    created_at: str


class SubmitActionResponse(BaseModel):
    action: ActionRecord
    approval: Optional["ApprovalRecord"] = None
    receipt: Optional["ReceiptRecord"] = None


class ApprovalRecord(BaseModel):
    id: str
    action_id: str
    agent_id: str
    action_type: str
    recipient: str
    amount: float
    currency: str
    description: str
    requested_operation: str
    escalation_reason: str
    triggered_rule_id: str
    triggered_policy_id: str
    payload_digest: str
    status: ApprovalStatus
    reviewer_email: Optional[str] = None
    reviewer_name: Optional[str] = None
    reviewer_role: Optional[str] = None
    decision_note: Optional[str] = None
    receipt_id: Optional[str] = None
    created_at: str
    resolved_at: Optional[str] = None


class ApproveRequest(BaseModel):
    reviewer_email: Optional[str] = Field(default=None, max_length=200)
    confirmation: bool = Field(..., description="Must be explicitly true to confirm approval")
    note: Optional[str] = Field(default=None, max_length=500)


class RejectRequest(BaseModel):
    reviewer_email: Optional[str] = Field(default=None, max_length=200)
    reason: str = Field(..., min_length=3, max_length=500)


class ReceiptRecord(BaseModel):
    id: str
    action_id: str
    approval_id: Optional[str] = None
    agent_id: str
    action_type: str
    recipient: str
    amount: float
    currency: str
    requested_operation: str
    decision: DecisionType
    triggered_rule_id: str
    triggered_policy_id: str
    canonical_payload: dict[str, Any]
    payload_hash: str
    signature: str
    public_key_fingerprint: str
    approval_identity: Optional[str] = None
    execution_result: Optional[dict[str, Any]] = None
    created_at: str


class ReceiptVerifyRequest(BaseModel):
    """Optional modified payload for tamper-detection verification."""
    payload: Optional[dict[str, Any]] = None


class ReceiptVerifyResponse(BaseModel):
    receipt_id: str
    verified: bool
    payload_integrity_valid: bool
    signature_valid: bool
    stored_hash: str
    computed_hash: str
    public_key_fingerprint: str
    message: str


class PolicyCreateRequest(BaseModel):
    id: Optional[str] = Field(default=None, min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=150)
    description: str = Field(..., min_length=2, max_length=1000)
    enabled: bool = True
    auto_approve_limit: Optional[float] = Field(default=None, ge=0.0)
    human_approval_max_limit: Optional[float] = Field(default=None, ge=0.0)
    enforce_vendor_allowlist: bool = True
    approved_vendors: list[str] = Field(default_factory=list)
    applies_to_action_types: list[str] = Field(default_factory=list)
    require_human_for_actions: list[str] = Field(default_factory=list)
    restricted_operations: list[str] = Field(default_factory=list)
    updated_by: str = Field(default="secops-admin@actionproof.demo", max_length=120)


class PolicyUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, min_length=2, max_length=1000)
    enabled: Optional[bool] = None
    auto_approve_limit: Optional[float] = Field(default=None, ge=0.0)
    human_approval_max_limit: Optional[float] = Field(default=None, ge=0.0)
    enforce_vendor_allowlist: Optional[bool] = None
    approved_vendors: Optional[list[str]] = None
    applies_to_action_types: Optional[list[str]] = None
    require_human_for_actions: Optional[list[str]] = None
    restricted_operations: Optional[list[str]] = None
    updated_by: str = Field(default="secops-admin@actionproof.demo", max_length=120)


class PolicyRecord(BaseModel):
    id: str
    name: str
    description: str
    enabled: bool
    auto_approve_limit: Optional[float] = None
    human_approval_max_limit: Optional[float] = None
    enforce_vendor_allowlist: bool
    approved_vendors: list[str]
    applies_to_action_types: list[str]
    require_human_for_actions: list[str]
    restricted_operations: list[str]
    version: int
    created_at: str
    updated_at: str


class PolicyAuditRecord(BaseModel):
    id: str
    policy_id: str
    change_type: str
    changed_by: str
    summary: str
    previous_state: Optional[dict[str, Any]] = None
    new_state: dict[str, Any]
    created_at: str


class AgentCreateRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=100)
    name: str = Field(..., min_length=2, max_length=150)
    role: str = Field(..., min_length=2, max_length=120)
    status: AgentStatus = AgentStatus.ACTIVE
    allowed_action_types: list[str] = Field(default_factory=list)
    associated_policies: list[str] = Field(default_factory=list)


class AgentUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    role: Optional[str] = Field(default=None, min_length=2, max_length=120)
    status: Optional[AgentStatus] = None
    allowed_action_types: Optional[list[str]] = None
    associated_policies: Optional[list[str]] = None


class AgentRecord(BaseModel):
    id: str
    name: str
    role: str
    status: AgentStatus
    allowed_action_types: list[str]
    associated_policies: list[str]
    total_requests: int = 0
    blocked_requests: int = 0
    created_at: str
    updated_at: str


class VolumePoint(BaseModel):
    date: str
    ALLOW: int
    REQUIRE_HUMAN: int
    BLOCK: int
    total: int


class DecisionDistributionPoint(BaseModel):
    decision: str
    count: int


class RiskBreakdownPoint(BaseModel):
    level: str
    count: int


class DashboardStatsResponse(BaseModel):
    total_actions: int
    allowed_actions: int
    require_human_actions: int
    blocked_actions: int
    policy_violations: int
    pending_approvals: int
    total_receipts: int
    active_agents: int
    active_policies: int
    action_volume: list[VolumePoint]
    decision_distribution: list[DecisionDistributionPoint]
    risk_overview: list[RiskBreakdownPoint]
    recent_activity: list[ActionRecord]
