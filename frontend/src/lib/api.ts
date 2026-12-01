export type DecisionType = "ALLOW" | "REQUIRE_HUMAN" | "BLOCK";
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";
export type AgentStatus = "active" | "disabled";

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

export interface ActionProposalPayload {
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  description: string;
  requested_operation: string;
}

export interface EvaluateResponse {
  evaluation: EvaluationResult;
  canonical_payload: Record<string, unknown>;
  payload_digest: string;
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

export interface SubmitActionResponse {
  action: ActionRecord;
  approval: ApprovalRecord | null;
  receipt: ReceiptRecord | null;
}

export interface ReceiptVerifyResponse {
  receipt_id: string;
  verified: boolean;
  payload_integrity_valid: boolean;
  signature_valid: boolean;
  stored_hash: string;
  computed_hash: string;
  public_key_fingerprint: string;
  message: string;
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

export interface PolicyAuditRecord {
  id: string;
  policy_id: string;
  change_type: string;
  changed_by: string;
  summary: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown>;
  created_at: string;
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

export interface DashboardStatsResponse {
  total_actions: number;
  allowed_actions: number;
  require_human_actions: number;
  blocked_actions: number;
  policy_violations: number;
  pending_approvals: number;
  total_receipts: number;
  active_agents: number;
  active_policies: number;
  action_volume: Array<{
    date: string;
    ALLOW: number;
    REQUIRE_HUMAN: number;
    BLOCK: number;
    total: number;
  }>;
  decision_distribution: Array<{
    decision: string;
    count: number;
  }>;
  risk_overview: Array<{
    level: string;
    count: number;
  }>;
  recent_activity: ActionRecord[];
}

export interface ReviewerInfo {
  email: string;
  name: string;
  role: string;
  max_approval_usd: number;
}

export interface PublicKeyInfo {
  algorithm: string;
  digest_algorithm: string;
  fingerprint: string;
  public_key_pem: string;
}

export interface CorporateUser {
  account_id: string;
  email: string;
  name: string;
  role: "cfo" | "accounts_dept" | "security_admin" | "technical_ops" | "employee";
  role_label: string;
  department: string;
  status: "active" | "suspended";
  max_approval_usd: number;
  permissions: string[];
  created_at?: string;
  updated_at?: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: CorporateUser;
}

const TOKEN_STORAGE_KEY = "actionproof_session_token";
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: () => void) {
  unauthorizedHandler = fn;
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (res.status === 401 && path !== "/api/auth/login") {
    clearAuthToken();
    unauthorizedHandler?.();
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (typeof err?.detail === "string") {
        message = err.detail;
      } else if (Array.isArray(err?.detail)) {
        message = err.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join("; ");
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (identifier: string, password: string) =>
    apiRequest<LoginResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    }),
  getMe: () => apiRequest<CorporateUser>("/api/auth/me"),

  listUsers: () => apiRequest<CorporateUser[]>("/api/users"),
  createUser: (body: {
    account_id: string;
    email: string;
    name: string;
    role: CorporateUser["role"];
    department: string;
    max_approval_usd: number;
    password: string;
  }) => apiRequest<CorporateUser>("/api/users", { method: "POST", body: JSON.stringify(body) }),
  updateUser: (
    account_id: string,
    body: Partial<{
      name: string;
      role: CorporateUser["role"];
      department: string;
      status: "active" | "suspended";
      max_approval_usd: number;
      password: string;
    }>
  ) =>
    apiRequest<CorporateUser>(`/api/users/${encodeURIComponent(account_id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  getDashboardStats: () => apiRequest<DashboardStatsResponse>("/api/dashboard/stats"),
  getPublicKey: () => apiRequest<PublicKeyInfo>("/api/crypto/public-key"),
  getReviewers: () => apiRequest<ReviewerInfo[]>("/api/reviewers"),

  evaluateAction: (payload: ActionProposalPayload) =>
    apiRequest<EvaluateResponse>("/api/actions/evaluate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitAction: (payload: ActionProposalPayload) =>
    apiRequest<SubmitActionResponse>("/api/actions/submit", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listActions: (params?: { decision?: string; agent_id?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.decision) qs.set("decision", params.decision);
    if (params?.agent_id) qs.set("agent_id", params.agent_id);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<ActionRecord[]>(`/api/actions${suffix}`);
  },
  getAction: (id: string) => apiRequest<ActionRecord>(`/api/actions/${encodeURIComponent(id)}`),

  listApprovals: (status?: string) => {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiRequest<ApprovalRecord[]>(`/api/approvals${suffix}`);
  },
  approveRequest: (id: string, body: { confirmation: boolean; note?: string }) =>
    apiRequest<{ approval: ApprovalRecord; receipt: ReceiptRecord; execution_result: Record<string, unknown> }>(
      `/api/approvals/${encodeURIComponent(id)}/approve`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  rejectRequest: (id: string, body: { reason: string }) =>
    apiRequest<{ approval: ApprovalRecord; receipt: ReceiptRecord }>(
      `/api/approvals/${encodeURIComponent(id)}/reject`,
      { method: "POST", body: JSON.stringify(body) }
    ),

  listReceipts: (params?: { decision?: string; agent_id?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.decision) qs.set("decision", params.decision);
    if (params?.agent_id) qs.set("agent_id", params.agent_id);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<ReceiptRecord[]>(`/api/receipts${suffix}`);
  },
  getReceipt: (id: string) => apiRequest<ReceiptRecord>(`/api/receipts/${encodeURIComponent(id)}`),
  verifyReceipt: (id: string, payload?: Record<string, unknown>) =>
    apiRequest<ReceiptVerifyResponse>(`/api/receipts/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      body: JSON.stringify(payload ? { payload } : {}),
    }),

  listPolicies: () => apiRequest<PolicyRecord[]>("/api/policies"),
  listPolicyAudit: (policyId?: string) => {
    const suffix = policyId ? `?policy_id=${encodeURIComponent(policyId)}` : "";
    return apiRequest<PolicyAuditRecord[]>(`/api/policies/audit${suffix}`);
  },
  createPolicy: (body: Partial<PolicyRecord> & { name: string; description: string; updated_by?: string }) =>
    apiRequest<PolicyRecord>("/api/policies", { method: "POST", body: JSON.stringify(body) }),
  updatePolicy: (id: string, body: Partial<PolicyRecord> & { updated_by?: string }) =>
    apiRequest<PolicyRecord>(`/api/policies/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  listAgents: () => apiRequest<AgentRecord[]>("/api/agents"),
  createAgent: (body: {
    id: string;
    name: string;
    role: string;
    status: AgentStatus;
    allowed_action_types: string[];
    associated_policies: string[];
  }) => apiRequest<AgentRecord>("/api/agents", { method: "POST", body: JSON.stringify(body) }),
  updateAgent: (
    id: string,
    body: Partial<{
      name: string;
      role: string;
      status: AgentStatus;
      allowed_action_types: string[];
      associated_policies: string[];
    }>
  ) =>
    apiRequest<AgentRecord>(`/api/agents/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};
