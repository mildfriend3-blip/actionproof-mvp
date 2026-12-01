import {
  LayoutDashboard,
  TerminalSquare,
  Scale,
  UserCheck,
  FileKey2,
  Bot,
  SlidersHorizontal,
  ShieldCheck,
  Users,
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
  | "policies"
  | "iam";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  pendingCount: number;
  canViewIam: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iamOnly?: boolean;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "simulator", label: "Action Gateway", icon: TerminalSquare },
  { id: "policy-engine", label: "Policy Engine", icon: Scale },
  { id: "approvals", label: "Approval Center", icon: UserCheck },
  { id: "receipts", label: "Receipt Ledger", icon: FileKey2 },
  { id: "agents", label: "Agent Directory", icon: Bot },
  { id: "policies", label: "Policies", icon: SlidersHorizontal },
  { id: "iam", label: "Access & IAM", icon: Users, iamOnly: true },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  pendingCount,
  canViewIam,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#08080c] border-r border-white/[0.06] w-60">
      <div>
        <div className="flex items-center justify-between px-5 h-16 border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04]">
              <ShieldCheck className="h-4 w-4 text-[#a99cff]" />
            </div>
            <span className="text-xs font-semibold tracking-[0.18em] text-white uppercase">
              ActionProof
            </span>
          </div>
          <button
            onClick={onCloseMobile}
            className="lg:hidden rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="px-3 py-5 space-y-0.5">
          {NAV_ITEMS.filter((i) => !i.iamOnly || canViewIam).map((item) => {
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
                  "w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-[13px] transition-colors cursor-pointer",
                  active
                    ? "bg-white/[0.07] text-white font-medium"
                    : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[#b5a9ff]" : "text-zinc-500"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.id === "approvals" && pendingCount > 0 && (
                  <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500/15 border border-amber-500/30 px-1.5 text-[10px] font-semibold text-amber-300 tabular-nums">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-white/[0.06] space-y-2">
        <p className="text-[11px] leading-relaxed text-zinc-500">
          AI can decide. You decide what it is allowed to do.
        </p>
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span>Ed25519 Hardware-Bound Audit</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
