import { useCallback, useEffect, useState } from "react";
import { Sidebar, type NavTab } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { ActionDetailDialog } from "@/components/ActionDetailDialog";
import { LoginPage } from "@/pages/LoginPage";
import { OverviewPage } from "@/pages/OverviewPage";
import { SimulatorPage } from "@/pages/SimulatorPage";
import { PolicyEnginePage } from "@/pages/PolicyEnginePage";
import { ApprovalsPage } from "@/pages/ApprovalsPage";
import { ReceiptsPage } from "@/pages/ReceiptsPage";
import { AgentsPage } from "@/pages/AgentsPage";
import { PoliciesPage } from "@/pages/PoliciesPage";
import {
  api,
  clearAuthToken,
  getAuthToken,
  setUnauthorizedHandler,
  type ActionRecord,
  type AgentRecord,
  type ApprovalRecord,
  type CorporateUser,
  type DashboardStatsResponse,
  type PolicyAuditRecord,
  type PolicyRecord,
  type PublicKeyInfo,
  type ReceiptRecord,
} from "@/lib/api";

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  overview: {
    title: "Enterprise Security Overview",
    subtitle: "Real-time AI action authorization telemetry, risk breakdown, and recent activity",
  },
  simulator: {
    title: "Agent Action Simulator",
    subtitle: "Propose simulated autonomous AI actions against the deterministic backend policy engine",
  },
  "policy-engine": {
    title: "Deterministic Policy Engine",
    subtitle: "LLM-independent rule matrix and exact rule-by-rule decision attribution",
  },
  approvals: {
    title: "Human Approval Center",
    subtitle: "Authorize or reject escalated high-risk AI actions with Ed25519 signing",
  },
  receipts: {
    title: "Cryptographic Receipt Ledger",
    subtitle: "Append-only audit trail with SHA-256 payload binding and Ed25519 tamper verification",
  },
  agents: {
    title: "Agent Management",
    subtitle: "Register, configure, enable, or disable autonomous AI agent identities",
  },
  policies: {
    title: "Policy Management",
    subtitle: "Configure spending thresholds, vendor allowlists, restrictions, and audit history",
  },
};

function ActionProofShell() {
  const { toast } = useToast();
  const [currentUser, setCurrentUser] = useState<CorporateUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [actions, setActions] = useState<ActionRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [policyAudit, setPolicyAudit] = useState<PolicyAuditRecord[]>([]);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [publicKey, setPublicKey] = useState<PublicKeyInfo | null>(null);

  const [inspectAction, setInspectAction] = useState<ActionRecord | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCurrentUser(null);
    });
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .getMe()
      .then((user) => setCurrentUser(user))
      .catch(() => {
        clearAuthToken();
        setCurrentUser(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  const loadAll = useCallback(
    async (isManual = false) => {
      if (!currentUser) return;
      if (isManual) setRefreshing(true);
      try {
        const [
          statsRes,
          actionsRes,
          approvalsRes,
          receiptsRes,
          policiesRes,
          auditRes,
          agentsRes,
          pubKeyRes,
        ] = await Promise.all([
          api.getDashboardStats(),
          api.listActions(),
          api.listApprovals(),
          api.listReceipts(),
          api.listPolicies(),
          api.listPolicyAudit(),
          api.listAgents(),
          api.getPublicKey(),
        ]);
        setStats(statsRes);
        setActions(actionsRes);
        setApprovals(approvalsRes);
        setReceipts(receiptsRes);
        setPolicies(policiesRes);
        setPolicyAudit(auditRes);
        setAgents(agentsRes);
        setPublicKey(pubKeyRes);
      } catch (err) {
        toast({
          title: "Backend synchronization failed",
          description: err instanceof Error ? err.message : "Failed to fetch live telemetry",
          variant: "error",
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentUser, toast]
  );

  useEffect(() => {
    if (currentUser) {
      setLoading(true);
      loadAll(false);
    }
  }, [currentUser, loadAll]);

  const handleLogout = () => {
    clearAuthToken();
    setCurrentUser(null);
    setStats(null);
    toast({ title: "Signed out", description: "Select a corporate role to sign back in.", variant: "info" });
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#07070b] text-xs text-zinc-400">
        Verifying corporate session...
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onAuthenticated={(user) => setCurrentUser(user)} />;
  }

  const pendingApprovalsCount = approvals.filter((a) => a.status === "PENDING").length;
  const meta = TAB_META[activeTab];

  return (
    <div className="min-h-screen flex bg-[#07070b] text-zinc-100 relative overflow-x-hidden">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-violet-900/20 via-purple-950/5 to-transparent" />

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        pendingCount={pendingApprovalsCount}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <Topbar
          title={meta.title}
          subtitle={meta.subtitle}
          publicKey={publicKey}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onRefresh={() => loadAll(true)}
          refreshing={refreshing}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1480px] w-full mx-auto">
          {activeTab === "overview" && (
            <OverviewPage
              stats={stats}
              loading={loading}
              onInspectAction={setInspectAction}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === "simulator" && (
            <SimulatorPage
              agents={agents}
              onSubmitted={() => loadAll(false)}
              onInspectAction={setInspectAction}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === "policy-engine" && (
            <PolicyEnginePage
              policies={policies}
              actions={actions}
              onInspectAction={setInspectAction}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === "approvals" && (
            <ApprovalsPage
              approvals={approvals}
              currentUser={currentUser}
              onResolved={() => loadAll(false)}
            />
          )}
          {activeTab === "receipts" && (
            <ReceiptsPage receipts={receipts} publicKey={publicKey} />
          )}
          {activeTab === "agents" && (
            <AgentsPage
              agents={agents}
              policies={policies}
              currentUser={currentUser}
              onUpdated={() => loadAll(false)}
            />
          )}
          {activeTab === "policies" && (
            <PoliciesPage
              policies={policies}
              auditHistory={policyAudit}
              currentUser={currentUser}
              onUpdated={() => loadAll(false)}
            />
          )}
        </main>
      </div>

      <ActionDetailDialog action={inspectAction} onClose={() => setInspectAction(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <ActionProofShell />
    </ToastProvider>
  );
}
