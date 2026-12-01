import { useMemo, useState } from "react";
import { Search, ArrowUpRight } from "lucide-react";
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
import { DecisionBadge } from "@/components/StatusBadge";
import { formatCurrency, formatTimestamp } from "@/lib/utils";
import type { ActionRecord, DashboardStatsResponse } from "@/lib/api";
import type { NavTab } from "@/components/layout/Sidebar";

interface OverviewPageProps {
  stats: DashboardStatsResponse | null;
  loading: boolean;
  onInspectAction: (action: ActionRecord) => void;
  onNavigate: (tab: NavTab) => void;
}

const DECISION_COLORS: Record<string, string> = {
  ALLOW: "#34d399",
  REQUIRE_HUMAN: "#fbbf24",
  BLOCK: "#fb7185",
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
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]" />
      </div>
    );
  }

  if (!stats) {
    return (
      <Card className="p-10 text-center">
        <p className="text-sm text-zinc-400">Unable to load telemetry from backend.</p>
      </Card>
    );
  }

  const kpis = [
    {
      label: "Actions Evaluated",
      value: stats.total_actions,
      note: `${stats.active_agents} agents • ${stats.active_policies} active policies`,
    },
    {
      label: "Allowed Automatically",
      value: stats.allowed_actions,
      note: `${stats.total_receipts} cryptographic receipts`,
      dot: "bg-emerald-400",
    },
    {
      label: "Human Review",
      value: stats.require_human_actions,
      note: `${stats.pending_approvals} awaiting sign-off`,
      dot: "bg-amber-400",
    },
    {
      label: "Blocked Violations",
      value: stats.blocked_actions,
      note: "Prevented prior to execution",
      dot: "bg-rose-400",
    },
  ];

  return (
    <div className="space-y-7">
      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">{kpi.label}</span>
              {kpi.dot && <span className={`h-2 w-2 rounded-full ${kpi.dot}`} />}
            </div>
            <div className="mt-3 text-3xl font-semibold tracking-tight text-white tabular-nums">
              {kpi.value}
            </div>
            <p className="mt-2 text-[11px] text-zinc-500">{kpi.note}</p>
          </Card>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Authorization Volume</CardTitle>
              <CardDescription>Daily evaluation decisions across all agents</CardDescription>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onNavigate("simulator")}>
              Simulate Action
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="h-64">
            {stats.action_volume.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                No telemetry yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.action_volume} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="date" stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0c0c10",
                      borderColor: "rgba(255,255,255,0.1)",
                      borderRadius: "10px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="ALLOW" stackId="a" fill="#34d399" />
                  <Bar dataKey="REQUIRE_HUMAN" stackId="a" fill="#fbbf24" />
                  <Bar dataKey="BLOCK" stackId="a" fill="#fb7185" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Decision & Risk Split</CardTitle>
            <CardDescription>Outcome ratio and risk posture summary</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col justify-between h-64">
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.decision_distribution}
                    dataKey="count"
                    nameKey="decision"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={66}
                    paddingAngle={4}
                    stroke="none"
                  >
                    {stats.decision_distribution.map((entry) => (
                      <Cell key={entry.decision} fill={DECISION_COLORS[entry.decision] || "#8b7cf6"} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0c0c10",
                      borderColor: "rgba(255,255,255,0.1)",
                      borderRadius: "10px",
                      fontSize: "12px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center pt-2 border-t border-white/[0.06]">
              {stats.decision_distribution.map((d) => (
                <div key={d.decision}>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: DECISION_COLORS[d.decision] }}
                    />
                    {d.decision === "REQUIRE_HUMAN" ? "Human" : d.decision === "ALLOW" ? "Allow" : "Block"}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">{d.count}</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Select any row to inspect payload digest and rule evaluation trace</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter actions..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            {(["ALL", "ALLOW", "REQUIRE_HUMAN", "BLOCK"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setDecisionFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  decisionFilter === f
                    ? "bg-white/[0.1] text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {f === "REQUIRE_HUMAN" ? "Human" : f === "ALL" ? "All" : f === "ALLOW" ? "Allow" : "Block"}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filteredActivity.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              No actions match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-500">
                    <th className="py-3 pr-4">Action</th>
                    <th className="py-3 pr-4">Agent</th>
                    <th className="py-3 pr-4">Recipient</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Decision</th>
                    <th className="py-3 pr-4">Rule</th>
                    <th className="py-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredActivity.map((act) => (
                    <tr
                      key={act.id}
                      onClick={() => onInspectAction(act)}
                      className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 pr-4">
                        <div className="font-mono text-zinc-200">{act.id}</div>
                        <div className="text-[11px] text-zinc-500">{act.action_type}</div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-zinc-400">{act.agent_id}</td>
                      <td className="py-3.5 pr-4 text-zinc-200">{act.recipient}</td>
                      <td className="py-3.5 pr-4 font-mono text-zinc-200 tabular-nums">
                        {formatCurrency(act.amount, act.currency)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <DecisionBadge decision={act.decision} />
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-[11px] text-zinc-500">
                        {act.triggered_rule_id}
                      </td>
                      <td className="py-3.5 text-right text-zinc-500 whitespace-nowrap">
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
