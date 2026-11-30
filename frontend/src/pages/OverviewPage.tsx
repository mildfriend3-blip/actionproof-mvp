import { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ShieldAlert,
  ShieldBan,
  AlertTriangle,
  Search,
  ArrowUpRight,
  FileKey2,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DecisionBadge, RiskBadge } from "@/components/StatusBadge";
import { formatCurrency, formatTimestamp, shortHash } from "@/lib/utils";
import type { ActionRecord, DashboardStatsResponse } from "@/lib/api";
import type { NavTab } from "@/components/layout/Sidebar";

interface OverviewPageProps {
  stats: DashboardStatsResponse | null;
  loading: boolean;
  onInspectAction: (action: ActionRecord) => void;
  onNavigate: (tab: NavTab) => void;
}

const DECISION_COLORS: Record<string, string> = {
  ALLOW: "#10b981",
  REQUIRE_HUMAN: "#f59e0b",
  BLOCK: "#f43f5e",
};

const RISK_BAR_STYLES: Record<string, string> = {
  CRITICAL: "bg-rose-500",
  HIGH: "bg-amber-500",
  MEDIUM: "bg-violet-500",
  LOW: "bg-emerald-500",
};

export function OverviewPage({
  stats,
  loading,
  onInspectAction,
  onNavigate,
}: OverviewPageProps) {
  const [search, setSearch] = useState("");
  const [decisionFilter, setDecisionFilter] = useState<string>("ALL");

  const filteredActivity = useMemo(() => {
    if (!stats) return [];
    return stats.recent_activity.filter((item) => {
      if (decisionFilter !== "ALL" && item.decision !== decisionFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        item.id.toLowerCase().includes(q) ||
        item.agent_id.toLowerCase().includes(q) ||
        item.recipient.toLowerCase().includes(q) ||
        item.action_type.toLowerCase().includes(q) ||
        item.triggered_rule_id.toLowerCase().includes(q)
      );
    });
  }, [stats, search, decisionFilter]);

  if (loading && !stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/50" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/50" />
      </div>
    );
  }

  if (!stats) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-zinc-400">Unable to load dashboard telemetry from backend.</p>
      </Card>
    );
  }

  const maxRiskCount = Math.max(1, ...stats.risk_overview.map((r) => r.count));

  const kpis = [
    {
      label: "Total Actions Evaluated",
      value: stats.total_actions,
      sub: `${stats.active_agents} active agents • ${stats.active_policies} policies`,
      icon: Activity,
      accent: "text-violet-400 border-violet-500/25 bg-violet-500/10",
    },
    {
      label: "Automatically Allowed",
      value: stats.allowed_actions,
      sub: "Executed via isolated simulator",
      icon: CheckCircle2,
      accent: "text-emerald-400 border-emerald-500/25 bg-emerald-500/10",
    },
    {
      label: "Require Human Approval",
      value: stats.require_human_actions,
      sub: `${stats.pending_approvals} currently pending review`,
      icon: ShieldAlert,
      accent: "text-amber-400 border-amber-500/25 bg-amber-500/10",
    },
    {
      label: "Blocked Actions",
      value: stats.blocked_actions,
      sub: "Prevented prior to execution",
      icon: ShieldBan,
      accent: "text-rose-400 border-rose-500/25 bg-rose-500/10",
    },
    {
      label: "Policy Violations",
      value: stats.policy_violations,
      sub: `${stats.total_receipts} signed receipts issued`,
      icon: AlertTriangle,
      accent: "text-purple-300 border-purple-500/25 bg-purple-500/10",
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/40 to-transparent" />
              <CardContent className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-zinc-400">{kpi.label}</p>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-white">{kpi.value}</p>
                  </div>
                  <div className={`rounded-lg border p-2 ${kpi.accent}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2.5 text-[11px] text-zinc-500">{kpi.sub}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Quick Action Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/25 bg-gradient-to-r from-violet-950/35 via-[#0e0d18] to-[#0d0d14] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <FileKey2 className="h-4 w-4 text-violet-400 shrink-0" />
          <p className="text-xs text-zinc-300">
            All metrics are computed live from SQLite authorization records and Ed25519 receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => onNavigate("simulator")}>
            Launch Agent Simulator
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
          {stats.pending_approvals > 0 && (
            <Button size="sm" variant="outline" onClick={() => onNavigate("approvals")}>
              Review {stats.pending_approvals} Pending Approval{stats.pending_approvals > 1 ? "s" : ""}
            </Button>
          )}
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Action Volume by Decision</CardTitle>
            <CardDescription>Daily authorization decisions across all registered agents</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {stats.action_volume.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                No action telemetry recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.action_volume} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f1f2e" vertical={false} />
                  <XAxis dataKey="date" stroke="#71717a" fontSize={11} tickLine={false} />
                  <YAxis stroke="#71717a" fontSize={11} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0e0e18",
                      borderColor: "#2e244d",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="ALLOW" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="REQUIRE_HUMAN" stackId="a" fill="#f59e0b" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="BLOCK" stackId="a" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Decision Distribution</CardTitle>
            <CardDescription>Deterministic policy outcome breakdown</CardDescription>
          </CardHeader>
          <CardContent className="h-64 flex flex-col justify-between">
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.decision_distribution}
                    dataKey="count"
                    nameKey="decision"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={68}
                    paddingAngle={3}
                  >
                    {stats.decision_distribution.map((entry) => (
                      <Cell key={entry.decision} fill={DECISION_COLORS[entry.decision] || "#8b5cf6"} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0e0e18",
                      borderColor: "#2e244d",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              {stats.decision_distribution.map((d) => (
                <div key={d.decision} className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2 py-1.5">
                  <div className="flex items-center justify-center gap-1.5 text-[10px] text-zinc-400">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: DECISION_COLORS[d.decision] }}
                    />
                    {d.decision === "REQUIRE_HUMAN" ? "HUMAN" : d.decision}
                  </div>
                  <div className="text-sm font-semibold text-white">{d.count}</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Risk Overview</CardTitle>
            <CardDescription>Evaluated action risk classification</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {stats.risk_overview.map((item) => {
              const pct = Math.round((item.count / maxRiskCount) * 100);
              return (
                <div key={item.level} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <RiskBadge level={item.level} />
                    <span className="font-mono text-zinc-300">{item.count}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                    <div
                      className={`h-full rounded-full transition-all ${RISK_BAR_STYLES[item.level] || "bg-violet-500"}`}
                      style={{ width: `${item.count === 0 ? 0 : Math.max(8, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recent Action Authorization Activity</CardTitle>
            <CardDescription>Click any row to inspect canonical payload, rule trace, and cryptographic receipt</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search agent, vendor, rule..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            {(["ALL", "ALLOW", "REQUIRE_HUMAN", "BLOCK"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setDecisionFilter(f)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  decisionFilter === f
                    ? "bg-violet-600/30 text-violet-200 border border-violet-500/40"
                    : "bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200"
                }`}
              >
                {f === "REQUIRE_HUMAN" ? "HUMAN" : f}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filteredActivity.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              No actions match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                    <th className="py-2.5 pr-4">Action ID</th>
                    <th className="py-2.5 pr-4">Agent</th>
                    <th className="py-2.5 pr-4">Type & Recipient</th>
                    <th className="py-2.5 pr-4">Amount</th>
                    <th className="py-2.5 pr-4">Decision</th>
                    <th className="py-2.5 pr-4">Triggered Rule</th>
                    <th className="py-2.5 pr-4">Digest</th>
                    <th className="py-2.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {filteredActivity.map((act) => (
                    <tr
                      key={act.id}
                      onClick={() => onInspectAction(act)}
                      className="hover:bg-violet-950/15 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pr-4 font-mono text-violet-300 font-medium">{act.id}</td>
                      <td className="py-3 pr-4 font-mono text-zinc-200">{act.agent_id}</td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-zinc-200">{act.action_type}</div>
                        <div className="text-[11px] text-zinc-500">{act.recipient}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-zinc-200">
                        {formatCurrency(act.amount, act.currency)}
                      </td>
                      <td className="py-3 pr-4">
                        <DecisionBadge decision={act.decision} />
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-zinc-400">
                        {act.triggered_rule_id}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-zinc-500">
                        {shortHash(act.payload_digest, 8)}
                      </td>
                      <td className="py-3 text-zinc-400 whitespace-nowrap">
                        {formatTimestamp(act.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
