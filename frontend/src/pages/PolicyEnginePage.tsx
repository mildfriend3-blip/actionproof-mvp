import { useMemo, useState } from "react";
import { Scale, ShieldCheck, Search, ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DecisionBadge } from "@/components/StatusBadge";
import { formatCurrency, formatTimestamp } from "@/lib/utils";
import type { ActionRecord, PolicyRecord } from "@/lib/api";
import type { NavTab } from "@/components/layout/Sidebar";

interface PolicyEnginePageProps {
  policies: PolicyRecord[];
  actions: ActionRecord[];
  onInspectAction: (action: ActionRecord) => void;
  onNavigate: (tab: NavTab) => void;
}

export function PolicyEnginePage({
  policies,
  actions,
  onInspectAction,
  onNavigate,
}: PolicyEnginePageProps) {
  const [search, setSearch] = useState("");
  const [policyFilter, setPolicyFilter] = useState<string>("ALL");

  const filteredActions = useMemo(() => {
    return actions.filter((a) => {
      if (policyFilter !== "ALL" && a.triggered_policy_id !== policyFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        a.id.toLowerCase().includes(q) ||
        a.triggered_rule_id.toLowerCase().includes(q) ||
        a.agent_id.toLowerCase().includes(q) ||
        a.recipient.toLowerCase().includes(q)
      );
    });
  }, [actions, policyFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0d0d15] p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-lg border border-violet-500/30 bg-violet-500/15 p-2 text-violet-300">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Deterministic Policy Engine (LLM-Independent)
            </h2>
            <p className="text-xs text-zinc-400">
              Evaluates identity registry, RBAC action scope, restricted operations, vendor allowlists, and spending bands in strict fail-closed order.
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => onNavigate("policies")}>
          Configure Policies & Thresholds
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Active Policy Rule Matrix */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {policies.map((p) => (
          <Card key={p.id} className={!p.enabled ? "opacity-60" : ""}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-violet-300">{p.id}</span>
                <Badge variant={p.enabled ? "success" : "secondary"}>
                  {p.enabled ? "ACTIVE" : "DISABLED"} • v{p.version}
                </Badge>
              </div>
              <CardTitle className="text-sm pt-1">{p.name}</CardTitle>
              <CardDescription>{p.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                <span className="text-zinc-400">Auto-Allow Limit</span>
                <span className="font-mono font-semibold text-emerald-400">
                  {p.auto_approve_limit !== null ? formatCurrency(p.auto_approve_limit) : "Unbounded"}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                <span className="text-zinc-400">Human Approval Band</span>
                <span className="font-mono font-semibold text-amber-300">
                  {p.auto_approve_limit !== null && p.human_approval_max_limit !== null
                    ? `${formatCurrency(p.auto_approve_limit)} – ${formatCurrency(p.human_approval_max_limit)}`
                    : "Configured"}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                <span className="text-zinc-400">Vendor Allowlist</span>
                <span className="font-mono text-zinc-200">
                  {p.enforce_vendor_allowlist ? `${p.approved_vendors.length} approved` : "Not enforced"}
                </span>
              </div>
              <div className="pt-1">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                  Approved Vendors
                </div>
                <div className="flex flex-wrap gap-1">
                  {p.approved_vendors.length === 0 ? (
                    <span className="text-[11px] text-zinc-500">None configured</span>
                  ) : (
                    p.approved_vendors.map((v) => (
                      <Badge key={v} variant="secondary" className="text-[10px]">
                        {v}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Rule Attribution Ledger */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-400" />
              Rule-by-Rule Decision Attribution
            </CardTitle>
            <CardDescription>
              Exact policy and rule ID responsible for every evaluated action
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rule ID, action..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            <select
              value={policyFilter}
              onChange={(e) => setPolicyFilter(e.target.value)}
              className="h-8 rounded-lg border border-zinc-800 bg-[#09090f] px-2.5 text-xs text-zinc-200"
            >
              <option value="ALL">All Policies</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Decision</th>
                  <th className="py-2.5 pr-4">Policy</th>
                  <th className="py-2.5 pr-4">Triggered Rule</th>
                  <th className="py-2.5 pr-4">Explanation</th>
                  <th className="py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filteredActions.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => onInspectAction(a)}
                    className="hover:bg-violet-950/15 cursor-pointer"
                  >
                    <td className="py-3 pr-4">
                      <div className="font-mono text-violet-300 font-medium">{a.id}</div>
                      <div className="text-[11px] text-zinc-500">{a.agent_id}</div>
                    </td>
                    <td className="py-3 pr-4">
                      <DecisionBadge decision={a.decision} />
                    </td>
                    <td className="py-3 pr-4 font-mono text-zinc-200">{a.triggered_policy_id}</td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-violet-300">
                      {a.triggered_rule_id}
                    </td>
                    <td className="py-3 pr-4 max-w-md text-zinc-300">{a.reason}</td>
                    <td className="py-3 text-zinc-400 whitespace-nowrap">
                      {formatTimestamp(a.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
