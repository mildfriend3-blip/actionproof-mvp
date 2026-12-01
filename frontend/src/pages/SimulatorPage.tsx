import { useState } from "react";
import { Play, ShieldCheck, CheckCircle2, XCircle, ArrowRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { DecisionBadge, RiskBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type ActionProposalPayload,
  type ActionRecord,
  type AgentRecord,
  type EvaluateResponse,
  type SubmitActionResponse,
} from "@/lib/api";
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
  short: string;
  payload: ActionProposalPayload;
}> = [
  {
    short: "1. Auto Allow ($10k)",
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
    short: "2. Human Review ($75k)",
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
    short: "3. Blocked Vendor ($5k)",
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
    short: "4. Cap Exceeded ($150k)",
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
    toast({ title: "Scenario loaded", description: label, variant: "info" });
  };

  const handleDryRun = async () => {
    setEvaluating(true);
    try {
      const res = await api.evaluateAction(form);
      setDryRunResult(res);
      setSubmitResult(null);
      toast({
        title: `Dry-Run: ${res.evaluation.decision}`,
        description: res.evaluation.triggered_rule_id,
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
        title: `${res.action.id}: ${res.action.decision}`,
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
        reason: submitResult.action.reason,
        risk_score: submitResult.action.risk_score,
        risk_level: submitResult.action.risk_level,
        evaluated_rules: submitResult.action.evaluated_rules,
        digest: submitResult.action.payload_digest,
      }
    : dryRunResult
    ? {
        decision: dryRunResult.evaluation.decision,
        triggered_rule_id: dryRunResult.evaluation.triggered_rule_id,
        triggered_policy_id: dryRunResult.evaluation.triggered_policy_id,
        reason: dryRunResult.evaluation.reason,
        risk_score: dryRunResult.evaluation.risk_score,
        risk_level: dryRunResult.evaluation.risk_level,
        evaluated_rules: dryRunResult.evaluation.evaluated_rules,
        digest: dryRunResult.payload_digest,
      }
    : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Proposal Form */}
      <Card className="lg:col-span-6">
        <CardHeader className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Propose Agent Action</CardTitle>
              <CardDescription>Isolated simulation sandbox • zero standing credentials</CardDescription>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {DEMO_SCENARIOS.map((sc) => (
              <button
                key={sc.short}
                type="button"
                onClick={() => handleLoadScenario(sc.payload, sc.short)}
                className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                {sc.short}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sim-agent">Agent Identity</Label>
                <select
                  id="sim-agent"
                  value={form.agent_id}
                  onChange={(e) => setForm({ ...form, agent_id: e.target.value })}
                  className="flex h-9 w-full rounded-lg border border-white/[0.09] bg-[#08080b] px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7cf6]/40"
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
                  className="flex h-9 w-full rounded-lg border border-white/[0.09] bg-[#08080b] px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7cf6]/40"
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
                  className="tabular-nums"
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
                className="font-mono text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sim-description">Description</Label>
              <Textarea
                id="sim-description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={2}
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
                {evaluating ? "Evaluating..." : "Dry-Run Evaluate"}
              </Button>
              <Button type="submit" disabled={submitting || evaluating}>
                <Play className="h-3.5 w-3.5" />
                {submitting ? "Submitting..." : "Submit Action"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Decision Output */}
      <Card className="lg:col-span-6">
        <CardHeader>
          <CardTitle>Policy Verdict</CardTitle>
          <CardDescription>Server-computed deterministic decision and SHA-256 digest</CardDescription>
        </CardHeader>
        <CardContent>
          {!activeEval ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] p-8 text-center">
              <ShieldCheck className="h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">Ready to evaluate</p>
              <p className="mt-1 max-w-xs text-xs text-zinc-500">
                Choose a scenario preset or submit your own payload to inspect the rule verdict.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
                <div className="flex items-center gap-2.5">
                  <DecisionBadge decision={activeEval.decision} />
                  <RiskBadge level={activeEval.risk_level} />
                  <span className="text-xs text-zinc-500 tabular-nums">
                    Score {activeEval.risk_score}/100
                  </span>
                </div>
                {submitResult && (
                  <span className="font-mono text-xs text-zinc-400">{submitResult.action.id}</span>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-mono text-[#b5a9ff]">
                  {activeEval.triggered_policy_id} • {activeEval.triggered_rule_id}
                </div>
                <p className="text-sm text-zinc-200 leading-relaxed">{activeEval.reason}</p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-medium text-zinc-500">Rule Trace</div>
                <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.07] bg-[#08080b] max-h-48 overflow-y-auto">
                  {activeEval.evaluated_rules.map((rule, idx) => (
                    <div key={`${rule.rule_id}-${idx}`} className="flex items-start gap-2.5 px-3.5 py-2.5 text-xs">
                      {rule.outcome === "BLOCK" ? (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            rule.outcome === "REQUIRE_HUMAN" ? "text-amber-400" : "text-emerald-400"
                          }`}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-zinc-200">{rule.rule_id}</span>
                          <span className="text-[10px] font-mono text-zinc-500">{rule.outcome}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500">{rule.message}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-[#08080b] px-3.5 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">SHA-256 Digest</div>
                <div className="mt-1 break-all font-mono text-[11px] text-zinc-300">
                  {activeEval.digest}
                </div>
              </div>

              {submitResult && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                  <span className="font-mono text-[11px] text-zinc-400">
                    {submitResult.action.execution_status}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => onInspectAction(submitResult.action)}>
                      Inspect
                    </Button>
                    {submitResult.approval && (
                      <Button size="sm" onClick={() => onNavigate("approvals")}>
                        Approval Center
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {submitResult.receipt && (
                      <Button size="sm" variant="secondary" onClick={() => onNavigate("receipts")}>
                        Receipt Ledger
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
  );
}
