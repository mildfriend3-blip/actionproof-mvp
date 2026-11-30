export type DecisionType = "ALLOW" | "REQUIRE_HUMAN" | "BLOCK";
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";
export type AgentStatus = "active" | "disabled";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ED25519_PRIVATE_KEY_JWK: string;
}

export interface ActionProposalRequest {
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency?: string;
  description: string;
  requested_operation: string;
}

export interface EvaluatedRuleTrace {
  rule_id: string;
  policy_id: string;
  rule_name: string;
  outcome: string;
  matched: boolean;
  message: string;
}

export interface EvaluationResult {
  decision: DecisionType;
  triggered_rule_id: string;
  triggered_policy_id: string;
  triggered_rule_name: string;
  reason: string;
  risk_score: number;
  risk_level: string;
  evaluated_rules: EvaluatedRuleTrace[];
}

export interface PolicyRecord {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  auto_approve_limit: number | null;
  human_approval_max_limit: number | null;
  enforce_vendor_allowlist: boolean;
  approved_vendors: string[];
  applies_to_action_types: string[];
  require_human_for_actions: string[];
  restricted_operations: string[];
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AgentRecord {
  id: string;
  name: string;
  role: string;
  status: AgentStatus;
  allowed_action_types: string[];
  associated_policies: string[];
  total_requests: number;
  blocked_requests: number;
  created_at: string;
  updated_at: string;
}

export interface ActionRecord {
  id: string;
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  description: string;
  requested_operation: string;
  decision: DecisionType;
  triggered_rule_id: string;
  triggered_policy_id: string;
  triggered_rule_name: string;
  reason: string;
  risk_score: number;
  risk_level: string;
  evaluated_rules: EvaluatedRuleTrace[];
  canonical_payload: Record<string, unknown>;
  payload_digest: string;
  execution_status: string;
  execution_result: Record<string, unknown> | null;
  approval_id: string | null;
  receipt_id: string | null;
  created_at: string;
}

export interface ApprovalRecord {
  id: string;
  action_id: string;
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  description: string;
  requested_operation: string;
  escalation_reason: string;
  triggered_rule_id: string;
  triggered_policy_id: string;
  payload_digest: string;
  status: ApprovalStatus;
  reviewer_email: string | null;
  reviewer_name: string | null;
  reviewer_role: string | null;
  decision_note: string | null;
  receipt_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ReceiptRecord {
  id: string;
  action_id: string;
  approval_id: string | null;
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  requested_operation: string;
  decision: DecisionType;
  triggered_rule_id: string;
  triggered_policy_id: string;
  canonical_payload: Record<string, unknown>;
  payload_hash: string;
  signature: string;
  public_key_fingerprint: string;
  approval_identity: string | null;
  execution_result: Record<string, unknown> | null;
  created_at: string;
}
