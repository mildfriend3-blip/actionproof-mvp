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
import { IamUsersPage } from "@/pages/IamUsersPage";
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
    title: "Executive Security Overview",
    subtitle: "Real-time AI action authorization telemetry, risk breakdown, and audit activity",
  },
  simulator: {
    title: "Action Gateway",
    subtitle: "Evaluate and authorize autonomous AI proposals against deterministic corporate policy",
  },
  "policy-engine": {
    title: "Deterministic Policy Engine",
    subtitle: "Rule evaluation matrix and exact decision attribution",
  },
  approvals: {
    title: "Human Approval Center",
    subtitle: "Authorize or reject escalated high-risk AI actions with Ed25519 signatures",
  },
  receipts: {
    title: "Cryptographic Receipt Ledger",
    subtitle: "Append-only audit trail with SHA-256 payload binding and Ed25519 verification",
  },
  agents: {
    title: "Agent Directory",
    subtitle: "Manage registered autonomous AI agent identities and policy bindings",
  },
  policies: {
    title: "Policy Management",
    subtitle: "Configure spending thresholds, vendor allowlists, restrictions, and audit history",
  },
  iam: {
    title: "Identity & Access Management",
    subtitle: "Provision corporate Account IDs, department roles, and approval authority limits",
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
  const [users, setUsers] = useState<CorporateUser[]>([]);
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
        const canReadUsers = currentUser.permissions.includes("users:read");
        const [
          statsRes,
          actionsRes,
          approvalsRes,
          receiptsRes,
          policiesRes,
          auditRes,
          agentsRes,
          pubKeyRes,
          usersRes,
        ] = await Promise.all([
          api.getDashboardStats(),
          api.listActions(),
          api.listApprovals(),
          api.listReceipts(),
          api.listPolicies(),
          api.listPolicyAudit(),
          api.listAgents(),
          api.getPublicKey(),
          canReadUsers ? api.listUsers() : Promise.resolve([] as CorporateUser[]),
        ]);
        setStats(statsRes);
        setActions(actionsRes);
        setApprovals(approvalsRes);
        setReceipts(receiptsRes);
        setPolicies(policiesRes);
        setPolicyAudit(auditRes);
        setAgents(agentsRes);
        setPublicKey(pubKeyRes);
        setUsers(usersRes);
      } catch (err) {
        toast({
          title: "Synchronization error",
          description: err instanceof Error ? err.message : "Failed to fetch telemetry",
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
    setUsers([]);
    setActiveTab("overview");
    toast({ title: "Signed out", description: "Your session has been closed.", variant: "info" });
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060608] text-xs text-zinc-500">
        Verifying corporate session...
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onAuthenticated={(user) => setCurrentUser(user)} />;
  }

  const pendingApprovalsCount = approvals.filter((a) => a.status === "PENDING").length;
  const canViewIam = currentUser.permissions.includes("users:read");
  const meta = TAB_META[activeTab];

  return (
    <div className="min-h-screen flex bg-[#060608] text-zinc-100 relative overflow-x-hidden">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_55%_40%_at_50%_0%,rgba(124,108,240,0.06),transparent)]" />

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        pendingCount={pendingApprovalsCount}
        canViewIam={canViewIam}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <Topbar
          title={meta.title}
          subtitle={meta.subtitle}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onRefresh={() => loadAll(true)}
          refreshing={refreshing}
        />

        <main className="flex-1 p-5 sm:p-8 max-w-[1360px] w-full mx-auto">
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
          {activeTab === "iam" && (
            <IamUsersPage
              users={users}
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
