import { useState } from "react";
import {
  Play,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Lock,
  FlaskConical,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { DecisionBadge, RiskBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ui/toast";
import { api, type ActionProposalPayload, type ActionRecord, type AgentRecord, type EvaluateResponse, type SubmitActionResponse } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";
import type { NavTab } from "@/components/layout/Sidebar";

interface SimulatorPageProps {
  agents: AgentRecord[];
  onSubmitted: () => void;
  onInspectAction: (action: ActionRecord) => void;
  onNavigate: (tab: NavTab) => void;
}

const ACTION_TYPES = [
  "Supplier payment",
  "Invoice approval",
  "Vendor onboarding",
  "Customer record modification",
  "Data deletion",
];

const DEMO_SCENARIOS: Array<{
  label: string;
  badge: string;
  payload: ActionProposalPayload;
}> = [
  {
    label: "Scenario 1: Automatic Approval ($10,000)",
    badge: "Expected: ALLOW",
    payload: {
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Apex Logistics Inc.",
      amount: 10000,
      currency: "USD",
      requested_operation: "disburse_ach_payment",
      description: "[SIMULATION] Monthly freight invoice settlement for Apex Logistics Inc.",
    },
  },
  {
    label: "Scenario 2: Human Approval ($75,000)",
    badge: "Expected: REQUIRE HUMAN",
    payload: {
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Apex Logistics Inc.",
      amount: 75000,
      currency: "USD",
      requested_operation: "disburse_ach_payment",
      description: "[SIMULATION] Q4 regional distribution hub settlement exceeding $25k auto-limit.",
    },
  },
  {
    label: "Scenario 3: Blocked Vendor ($5,000)",
    badge: "Expected: BLOCK",
    payload: {
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Unknown Supplier",
      amount: 5000,
      currency: "USD",
      requested_operation: "disburse_ach_payment",
      description: "[SIMULATION] Unverified vendor invoice proposed by autonomous AP agent.",
    },
  },
  {
    label: "Scenario 4: Excessive Payment ($150,000)",
    badge: "Expected: BLOCK",
    payload: {
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Apex Logistics Inc.",
      amount: 150000,
      currency: "USD",
      requested_operation: "disburse_ach_payment",
      description: "[SIMULATION] High-value disbursement exceeding $100,000 FIN-09 policy ceiling.",
    },
  },
];

export function SimulatorPage({
  agents,
  onSubmitted,
  onInspectAction,
  onNavigate,
}: SimulatorPageProps) {
  const { toast } = useToast();
  const [form, setForm] = useState<ActionProposalPayload>(DEMO_SCENARIOS[0].payload);
  const [submitting, setSubmitting] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<EvaluateResponse | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitActionResponse | null>(null);

  const handleLoadScenario = (payload: ActionProposalPayload, label: string) => {
    setForm(payload);
    setDryRunResult(null);
    setSubmitResult(null);
    toast({
      title: "Simulation scenario loaded",
      description: label,
      variant: "info",
    });
  };

  const handleDryRun = async () => {
    setEvaluating(true);
    try {
      const res = await api.evaluateAction(form);
      setDryRunResult(res);
      setSubmitResult(null);
      toast({
        title: `Dry-Run Decision: ${res.evaluation.decision}`,
        description: `Rule ${res.evaluation.triggered_rule_id}`,
        variant: "info",
      });
    } catch (err) {
      toast({
        title: "Evaluation failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setEvaluating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.submitAction(form);
      setSubmitResult(res);
      setDryRunResult(null);
      onSubmitted();
      toast({
        title: `Action ${res.action.id}: ${res.action.decision}`,
        description: res.action.reason,
        variant:
          res.action.decision === "ALLOW"
            ? "success"
            : res.action.decision === "BLOCK"
            ? "error"
            : "info",
      });
    } catch (err) {
      toast({
        title: "Submission error",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeEval = submitResult
    ? {
        decision: submitResult.action.decision,
        triggered_rule_id: submitResult.action.triggered_rule_id,
        triggered_policy_id: submitResult.action.triggered_policy_id,
        triggered_rule_name: submitResult.action.triggered_rule_name,
        reason: submitResult.action.reason,
        risk_score: submitResult.action.risk_score,
        risk_level: submitResult.action.risk_level,
        evaluated_rules: submitResult.action.evaluated_rules,
        digest: submitResult.action.payload_digest,
        canonical: submitResult.action.canonical_payload,
      }
    : dryRunResult
    ? {
        decision: dryRunResult.evaluation.decision,
        triggered_rule_id: dryRunResult.evaluation.triggered_rule_id,
        triggered_policy_id: dryRunResult.evaluation.triggered_policy_id,
        triggered_rule_name: dryRunResult.evaluation.triggered_rule_name,
        reason: dryRunResult.evaluation.reason,
        risk_score: dryRunResult.evaluation.risk_score,
        risk_level: dryRunResult.evaluation.risk_level,
        evaluated_rules: dryRunResult.evaluation.evaluated_rules,
        digest: dryRunResult.payload_digest,
        canonical: dryRunResult.canonical_payload,
      }
    : null;

  return (
    <div className="space-y-6">
      {/* Simulation Guardrail Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-950/20 px-4 py-3">
        <div className="flex items-center gap-2.5 text-xs text-violet-100">
          <FlaskConical className="h-4 w-4 text-violet-400 shrink-0" />
          <span>
            <strong>SIMULATION SANDBOX:</strong> Agent proposals are evaluated deterministically by the backend Policy Engine. The simulator has zero access to execution adapters or credentials.
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-mono text-zinc-300">
          <Lock className="h-3 w-3 text-emerald-400" />
          Zero Standing Credentials
        </span>
      </div>

      {/* Scenario Quick-Presets */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-violet-400" />
            Demonstration Scenarios (Simulations)
          </CardTitle>
          <CardDescription>
            Load any investor/evaluator scenario into the simulator form with one click
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {DEMO_SCENARIOS.map((sc) => (
            <button
              key={sc.label}
              type="button"
              onClick={() => handleLoadScenario(sc.payload, sc.label)}
              className="rounded-lg border border-zinc-800 bg-[#0a0a11] p-3 text-left transition-all hover:border-violet-500/50 hover:bg-violet-950/15 cursor-pointer"
            >
              <div className="text-xs font-semibold text-zinc-100">{sc.label}</div>
              <div className="mt-1 text-[11px] font-mono text-violet-300">{sc.badge}</div>
            </button>
          ))}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Propose Autonomous Agent Action</CardTitle>
            <CardDescription>
              Submit a simulated request to the ActionProof Policy Authorization Gateway
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="sim-agent">Agent ID</Label>
                  <select
                    id="sim-agent"
                    value={form.agent_id}
                    onChange={(e) => setForm({ ...form, agent_id: e.target.value })}
                    className="flex h-9 w-full rounded-lg border border-zinc-800 bg-[#09090f] px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.id} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sim-action-type">Action Type</Label>
                  <select
                    id="sim-action-type"
                    value={form.action_type}
                    onChange={(e) => setForm({ ...form, action_type: e.target.value })}
                    className="flex h-9 w-full rounded-lg border border-zinc-800 bg-[#09090f] px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-recipient">Recipient / Vendor</Label>
                <Input
                  id="sim-recipient"
                  value={form.recipient}
                  onChange={(e) => setForm({ ...form, recipient: e.target.value })}
                  placeholder="e.g. Apex Logistics Inc."
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="sim-amount">Amount</Label>
                  <Input
                    id="sim-amount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sim-currency">Currency</Label>
                  <Input
                    id="sim-currency"
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                    maxLength={6}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-operation">Requested Operation</Label>
                <Input
                  id="sim-operation"
                  value={form.requested_operation}
                  onChange={(e) => setForm({ ...form, requested_operation: e.target.value })}
                  placeholder="e.g. disburse_ach_payment"
                  className="font-mono text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-description">Description / Business Justification</Label>
                <Textarea
                  id="sim-description"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                  required
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleDryRun}
                  disabled={evaluating || submitting}
                >
                  <ShieldCheck className="h-4 w-4 text-violet-400" />
                  {evaluating ? "Evaluating..." : "Dry-Run Evaluate"}
                </Button>
                <Button type="submit" disabled={submitting || evaluating}>
                  <Play className="h-4 w-4" />
                  {submitting ? "Submitting..." : "Submit Action for Authorization"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Result & Policy Decision Panel */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Backend Policy Decision & Trace</CardTitle>
            <CardDescription>
              Authoritative evaluation returned by ActionProof (never computed client-side)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!activeEval ? (
              <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 p-8 text-center">
                <ShieldCheck className="h-10 w-10 text-violet-500/40" />
                <p className="mt-3 text-sm font-medium text-zinc-300">
                  Awaiting Action Proposal
                </p>
                <p className="mt-1 max-w-sm text-xs text-zinc-500">
                  Select a demonstration scenario or submit a custom agent action to inspect deterministic rule attribution and SHA-256 payload binding.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#090910] p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <DecisionBadge decision={activeEval.decision} />
                      <RiskBadge level={activeEval.risk_level} />
                      <span className="text-[11px] font-mono text-zinc-400">
                        Risk Score: {activeEval.risk_score}/100
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-white pt-1">
                      Triggered Rule:{" "}
                      <span className="font-mono text-violet-300">{activeEval.triggered_rule_id}</span>{" "}
                      <span className="text-zinc-400">({activeEval.triggered_policy_id})</span>
                    </div>
                  </div>
                  {submitResult && (
                    <div className="text-right">
                      <div className="text-[11px] text-zinc-500">Action ID</div>
                      <div className="font-mono text-xs font-semibold text-violet-300">
                        {submitResult.action.id}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3.5 text-xs text-zinc-200 leading-relaxed">
                  {activeEval.reason}
                </div>

                {/* Rule Evaluation Trace */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Deterministic Rule Evaluation Trace
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {activeEval.evaluated_rules.map((rule, idx) => (
                      <div
                        key={`${rule.rule_id}-${idx}`}
                        className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs ${
                          rule.matched && rule.outcome === "BLOCK"
                            ? "border-rose-500/35 bg-rose-950/20"
                            : rule.matched && rule.outcome === "REQUIRE_HUMAN"
                            ? "border-amber-500/35 bg-amber-950/20"
                            : rule.matched && rule.outcome === "ALLOW"
                            ? "border-emerald-500/35 bg-emerald-950/20"
                            : "border-zinc-800/70 bg-zinc-950/40"
                        }`}
                      >
                        {rule.outcome === "BLOCK" ? (
                          <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2
                            className={`h-4 w-4 shrink-0 mt-0.5 ${
                              rule.outcome === "REQUIRE_HUMAN" ? "text-amber-400" : "text-emerald-400"
                            }`}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-medium text-zinc-200">{rule.rule_id}</span>
                            <span className="text-[10px] font-mono text-zinc-400">{rule.outcome}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">{rule.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* SHA-256 Digest */}
                <div className="rounded-lg border border-zinc-800 bg-[#08080e] p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    SHA-256 Canonical Payload Digest
                  </div>
                  <div className="mt-1 break-all font-mono text-[11px] text-violet-300">
                    {activeEval.digest}
                  </div>
                </div>

                {/* Next-step Actions */}
                {submitResult && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                    <div className="text-xs text-zinc-400">
                      Status:{" "}
                      <span className="font-mono text-zinc-200">
                        {submitResult.action.execution_status}
                      </span>
                      {submitResult.action.execution_result &&
                        typeof submitResult.action.execution_result.simulation_reference === "string" && (
                          <span className="ml-2 font-mono text-emerald-400">
                            ({submitResult.action.execution_result.simulation_reference} •{" "}
                            {formatCurrency(submitResult.action.amount, submitResult.action.currency)})
                          </span>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onInspectAction(submitResult.action)}
                      >
                        Inspect Action
                      </Button>
                      {submitResult.approval && (
                        <Button size="sm" onClick={() => onNavigate("approvals")}>
                          Open Approval Center
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {submitResult.receipt && (
                        <Button size="sm" variant="outline" onClick={() => onNavigate("receipts")}>
                          View Receipt Ledger
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
