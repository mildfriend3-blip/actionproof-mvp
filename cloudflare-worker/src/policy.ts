import type {
  ActionProposalRequest,
  AgentRecord,
  DecisionType,
  EvaluatedRuleTrace,
  EvaluationResult,
  PolicyRecord,
} from "./types";

function computeRiskLevel(score: number): string {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

function fmtMoney(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function evaluateActionAgainstPolicies(
  proposal: ActionProposalRequest,
  agent: AgentRecord | null,
  policies: PolicyRecord[]
): EvaluationResult {
  const traces: EvaluatedRuleTrace[] = [];
  const currency = (proposal.currency || "USD").toUpperCase();

  // 1. Agent existence
  if (!agent) {
    const trace: EvaluatedRuleTrace = {
      rule_id: "RULE-AGENT-EXISTS",
      policy_id: "CORE-IDENTITY",
      rule_name: "Agent Identity Registry Check",
      outcome: "BLOCK",
      matched: true,
      message: `Agent '${proposal.agent_id}' is not registered in the ActionProof directory.`,
    };
    traces.push(trace);
    return {
      decision: "BLOCK",
      triggered_rule_id: trace.rule_id,
      triggered_policy_id: trace.policy_id,
      triggered_rule_name: trace.rule_name,
      reason: trace.message,
      risk_score: 95,
      risk_level: "CRITICAL",
      evaluated_rules: traces,
    };
  }

  traces.push({
    rule_id: "RULE-AGENT-EXISTS",
    policy_id: "CORE-IDENTITY",
    rule_name: "Agent Identity Registry Check",
    outcome: "PASS",
    matched: false,
    message: `Agent '${agent.id}' (${agent.role}) verified in registry.`,
  });

  // 2. Active status
  if (agent.status !== "active") {
    const trace: EvaluatedRuleTrace = {
      rule_id: "RULE-AGENT-ACTIVE",
      policy_id: "CORE-IDENTITY",
      rule_name: "Agent Active Status Check",
      outcome: "BLOCK",
      matched: true,
      message: `Agent '${agent.id}' is currently disabled and cannot propose actions.`,
    };
    traces.push(trace);
    return {
      decision: "BLOCK",
      triggered_rule_id: trace.rule_id,
      triggered_policy_id: trace.policy_id,
      triggered_rule_name: trace.rule_name,
      reason: trace.message,
      risk_score: 90,
      risk_level: "CRITICAL",
      evaluated_rules: traces,
    };
  }

  traces.push({
    rule_id: "RULE-AGENT-ACTIVE",
    policy_id: "CORE-IDENTITY",
    rule_name: "Agent Active Status Check",
    outcome: "PASS",
    matched: false,
    message: `Agent '${agent.id}' status is active.`,
  });

  // 3. Agent role action permission
  const allowedActions = new Set(agent.allowed_action_types.map((a) => a.trim().toLowerCase()));
  if (!allowedActions.has(proposal.action_type.trim().toLowerCase())) {
    const trace: EvaluatedRuleTrace = {
      rule_id: "RULE-AGENT-PERMISSION",
      policy_id: "CORE-RBAC",
      rule_name: "Agent Action Type Permission",
      outcome: "BLOCK",
      matched: true,
      message: `Agent '${agent.id}' (role: ${agent.role}) is not permitted to perform action type '${proposal.action_type}'.`,
    };
    traces.push(trace);
    return {
      decision: "BLOCK",
      triggered_rule_id: trace.rule_id,
      triggered_policy_id: trace.policy_id,
      triggered_rule_name: trace.rule_name,
      reason: trace.message,
      risk_score: 85,
      risk_level: "CRITICAL",
      evaluated_rules: traces,
    };
  }

  traces.push({
    rule_id: "RULE-AGENT-PERMISSION",
    policy_id: "CORE-RBAC",
    rule_name: "Agent Action Type Permission",
    outcome: "PASS",
    matched: false,
    message: `Action type '${proposal.action_type}' is permitted for role '${agent.role}'.`,
  });

  // 4. Applicable enabled policies
  const associated = new Set(agent.associated_policies.map((p) => p.trim()));
  const actNorm = proposal.action_type.trim().toLowerCase();
  const applicable = policies.filter((p) => {
    if (!p.enabled || !associated.has(p.id)) return false;
    if (!p.applies_to_action_types.length) return true;
    return p.applies_to_action_types.some((a) => a.trim().toLowerCase() === actNorm);
  });

  if (!applicable.length) {
    const trace: EvaluatedRuleTrace = {
      rule_id: "RULE-POLICY-DEFAULT-DENY",
      policy_id: "CORE-FAIL-CLOSED",
      rule_name: "Fail-Closed Policy Coverage Check",
      outcome: "BLOCK",
      matched: true,
      message: `No active policy bound to '${agent.id}' covers action type '${proposal.action_type}'. Fail-closed default denies execution.`,
    };
    traces.push(trace);
    return {
      decision: "BLOCK",
      triggered_rule_id: trace.rule_id,
      triggered_policy_id: trace.policy_id,
      triggered_rule_name: trace.rule_name,
      reason: trace.message,
      risk_score: 80,
      risk_level: "CRITICAL",
      evaluated_rules: traces,
    };
  }

  let strictestDecision: DecisionType = "ALLOW";
  let winningTrace: EvaluatedRuleTrace | null = null;
  let riskScore = 12;

  for (const policy of applicable) {
    // Rule A: Restricted operations
    const restricted = new Set(policy.restricted_operations.map((o) => o.trim().toLowerCase()));
    const opNorm = proposal.requested_operation.trim().toLowerCase();
    if (restricted.has(opNorm) || restricted.has(actNorm)) {
      const ruleTrace: EvaluatedRuleTrace = {
        rule_id: `RULE-${policy.id}-RESTRICTED-OP`,
        policy_id: policy.id,
        rule_name: "Restricted Operation Prohibition",
        outcome: "BLOCK",
        matched: true,
        message: `Requested operation '${proposal.requested_operation}' is explicitly prohibited by policy ${policy.id} (${policy.name}).`,
      };
      traces.push(ruleTrace);
      strictestDecision = "BLOCK";
      winningTrace = ruleTrace;
      riskScore = Math.max(riskScore, 92);
      continue;
    }

    traces.push({
      rule_id: `RULE-${policy.id}-RESTRICTED-OP`,
      policy_id: policy.id,
      rule_name: "Restricted Operation Prohibition",
      outcome: "PASS",
      matched: false,
      message: `Operation '${proposal.requested_operation}' is not on ${policy.id} restricted list.`,
    });

    // Rule B: Vendor allowlist
    if (policy.enforce_vendor_allowlist) {
      const approved = new Set(policy.approved_vendors.map((v) => v.trim().toLowerCase()));
      if (!approved.has(proposal.recipient.trim().toLowerCase())) {
        const ruleTrace: EvaluatedRuleTrace = {
          rule_id: `RULE-${policy.id}-VENDOR-ALLOWLIST`,
          policy_id: policy.id,
          rule_name: "Approved Vendor Allowlist",
          outcome: "BLOCK",
          matched: true,
          message: `Recipient '${proposal.recipient}' is not in the approved vendor allowlist for policy ${policy.id} (${policy.name}).`,
        };
        traces.push(ruleTrace);
        strictestDecision = "BLOCK";
        winningTrace = ruleTrace;
        riskScore = Math.max(riskScore, 88);
        continue;
      }

      traces.push({
        rule_id: `RULE-${policy.id}-VENDOR-ALLOWLIST`,
        policy_id: policy.id,
        rule_name: "Approved Vendor Allowlist",
        outcome: "PASS",
        matched: false,
        message: `Vendor '${proposal.recipient}' verified on ${policy.id} allowlist.`,
      });
    }

    // Rule C: Hard cap
    if (policy.human_approval_max_limit !== null && proposal.amount > policy.human_approval_max_limit) {
      const ruleTrace: EvaluatedRuleTrace = {
        rule_id: `RULE-${policy.id}-MAX-CAP`,
        policy_id: policy.id,
        rule_name: "Maximum Transaction Hard Cap",
        outcome: "BLOCK",
        matched: true,
        message: `Amount ${fmtMoney(proposal.amount, currency)} exceeds maximum authorized cap of ${fmtMoney(policy.human_approval_max_limit, currency)} under policy ${policy.id}.`,
      };
      traces.push(ruleTrace);
      strictestDecision = "BLOCK";
      winningTrace = ruleTrace;
      riskScore = Math.max(riskScore, 90);
      continue;
    } else if (policy.human_approval_max_limit !== null) {
      traces.push({
        rule_id: `RULE-${policy.id}-MAX-CAP`,
        policy_id: policy.id,
        rule_name: "Maximum Transaction Hard Cap",
        outcome: "PASS",
        matched: false,
        message: `Amount ${fmtMoney(proposal.amount, currency)} is within hard cap (${fmtMoney(policy.human_approval_max_limit, currency)}).`,
      });
    }

    // Rule D: Mandatory human action
    const humanActions = new Set(policy.require_human_for_actions.map((a) => a.trim().toLowerCase()));
    if (humanActions.has(actNorm)) {
      const ruleTrace: EvaluatedRuleTrace = {
        rule_id: `RULE-${policy.id}-HUMAN-ACTION`,
        policy_id: policy.id,
        rule_name: "Mandatory Human Review Action",
        outcome: "REQUIRE_HUMAN",
        matched: true,
        message: `Action type '${proposal.action_type}' requires mandatory human authorization under policy ${policy.id} (${policy.name}).`,
      };
      traces.push(ruleTrace);
      if (strictestDecision !== "BLOCK") {
        strictestDecision = "REQUIRE_HUMAN";
        winningTrace = ruleTrace;
        riskScore = Math.max(riskScore, 62);
      }
      continue;
    }

    traces.push({
      rule_id: `RULE-${policy.id}-HUMAN-ACTION`,
      policy_id: policy.id,
      rule_name: "Mandatory Human Review Action",
      outcome: "PASS",
      matched: false,
      message: `Action type '${proposal.action_type}' does not unconditionally mandate review.`,
    });

    // Rule E: Auto limit threshold
    if (policy.auto_approve_limit !== null && proposal.amount > policy.auto_approve_limit) {
      const maxStr =
        policy.human_approval_max_limit !== null
          ? fmtMoney(policy.human_approval_max_limit, currency)
          : "unlimited";
      const ruleTrace: EvaluatedRuleTrace = {
        rule_id: `RULE-${policy.id}-THRESHOLD`,
        policy_id: policy.id,
        rule_name: "Automatic Limit / Human Escalation Band",
        outcome: "REQUIRE_HUMAN",
        matched: true,
        message: `Amount ${fmtMoney(proposal.amount, currency)} exceeds automatic approval limit of ${fmtMoney(policy.auto_approve_limit, currency)} (human review band: ${fmtMoney(policy.auto_approve_limit, currency)} – ${maxStr}) under ${policy.id}.`,
      };
      traces.push(ruleTrace);
      if (strictestDecision !== "BLOCK") {
        strictestDecision = "REQUIRE_HUMAN";
        winningTrace = ruleTrace;
        riskScore = Math.max(riskScore, 58);
      }
      continue;
    }

    const limitDesc =
      policy.auto_approve_limit !== null ? fmtMoney(policy.auto_approve_limit, currency) : "N/A";
    const allowTrace: EvaluatedRuleTrace = {
      rule_id: `RULE-${policy.id}-AUTO-ALLOW`,
      policy_id: policy.id,
      rule_name: "Automatic Policy Compliance",
      outcome: "ALLOW",
      matched: true,
      message: `Action complies with policy ${policy.id} (${policy.name}): amount ${fmtMoney(proposal.amount, currency)} within automatic limit (${limitDesc}).`,
    };
    traces.push(allowTrace);
    if (!winningTrace) {
      winningTrace = allowTrace;
      if (proposal.amount > 10000) {
        riskScore = Math.max(riskScore, 28);
      }
    }
  }

  const finalTrace = winningTrace!;
  return {
    decision: strictestDecision,
    triggered_rule_id: finalTrace.rule_id,
    triggered_policy_id: finalTrace.policy_id,
    triggered_rule_name: finalTrace.rule_name,
    reason: finalTrace.message,
    risk_score: riskScore,
    risk_level: computeRiskLevel(riskScore),
    evaluated_rules: traces,
  };
}
