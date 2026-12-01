import { LogOut, Menu, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CorporateUser } from "@/lib/api";

interface TopbarProps {
  title: string;
  subtitle: string;
  currentUser: CorporateUser;
  onLogout: () => void;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function Topbar({
  title,
  subtitle,
  currentUser,
  onLogout,
  onOpenMobileMenu,
  onRefresh,
  refreshing,
}: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/[0.06] bg-[#060608]/85 px-5 h-16 backdrop-blur-md sm:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden rounded-lg border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-sm sm:text-[15px] font-semibold tracking-tight text-white truncate">
            {title}
          </h1>
          <p className="hidden sm:block text-[11px] text-zinc-500 truncate">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden md:flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span className="font-mono text-[11px] text-zinc-400">{currentUser.account_id}</span>
          <span className="text-zinc-600">•</span>
          <span className="font-medium text-zinc-200">{currentUser.name}</span>
          <span className="text-zinc-600">•</span>
          <span className="text-[#b5a9ff]">{currentUser.role_label}</span>
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh data"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </Button>

        <Button variant="secondary" size="sm" onClick={onLogout}>
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </Button>
      </div>
    </header>
  );
}
