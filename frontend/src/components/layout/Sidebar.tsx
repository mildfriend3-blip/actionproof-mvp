import {
  LayoutDashboard,
  TerminalSquare,
  Scale,
  UserCheck,
  FileKey2,
  Bot,
  SlidersHorizontal,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type NavTab =
  | "overview"
  | "simulator"
  | "policy-engine"
  | "approvals"
  | "receipts"
  | "agents"
  | "policies";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  pendingCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", subtitle: "Telemetry & posture", icon: LayoutDashboard },
  { id: "simulator", label: "Agent Simulator", subtitle: "Propose AI actions", icon: TerminalSquare },
  { id: "policy-engine", label: "Policy Engine", subtitle: "Deterministic trace", icon: Scale },
  { id: "approvals", label: "Approval Center", subtitle: "Human-in-the-loop", icon: UserCheck },
  { id: "receipts", label: "Receipt Ledger", subtitle: "SHA-256 + Ed25519", icon: FileKey2 },
  { id: "agents", label: "Agent Directory", subtitle: "Identities & RBAC", icon: Bot },
  { id: "policies", label: "Policy Management", subtitle: "Rules & audit log", icon: SlidersHorizontal },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  pendingCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#09090f] border-r border-zinc-800/80 w-64">
      <div>
        <div className="flex items-center justify-between px-5 py-5 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-violet-600 to-purple-800 shadow-lg shadow-violet-950/60 border border-violet-400/30">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-wider text-white">ACTIONPROOF</div>
              <div className="text-[10px] font-medium uppercase tracking-widest text-violet-400">
                Authorization Plane
              </div>
            </div>
          </div>
          <button
            onClick={onCloseMobile}
            className="lg:hidden rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 py-4 space-y-1">
          <div className="px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            Control Plane
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={cn(
                  "w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-left transition-all cursor-pointer group",
                  active
                    ? "bg-gradient-to-r from-violet-600/20 to-purple-600/10 border border-violet-500/30 text-white shadow-sm"
                    : "text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-100 border border-transparent"
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      active ? "text-violet-400" : "text-zinc-500 group-hover:text-zinc-300"
                    )}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{item.label}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{item.subtitle}</div>
                  </div>
                </div>
                {item.id === "approvals" && pendingCount > 0 && (
                  <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500/20 border border-amber-500/40 px-1.5 text-[10px] font-semibold text-amber-300">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 border-t border-zinc-800/80 space-y-2.5">
        <div className="rounded-lg border border-violet-500/20 bg-violet-950/15 p-3">
          <p className="text-[11px] font-semibold text-violet-200">Zero Standing Credentials</p>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            AI can decide. You decide what it is allowed to do.
          </p>
        </div>
        <div className="flex items-center justify-between px-1 text-[10px] text-zinc-500">
          <span>MVP Simulation Mode</span>
          <span className="inline-flex items-center gap-1 text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Ed25519 Ready
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
