import { KeyRound, LogOut, Menu, RefreshCw, Shield, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CorporateUser, PublicKeyInfo } from "@/lib/api";

interface TopbarProps {
  title: string;
  subtitle: string;
  publicKey: PublicKeyInfo | null;
  currentUser: CorporateUser;
  onLogout: () => void;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function Topbar({
  title,
  subtitle,
  publicKey,
  currentUser,
  onLogout,
  onOpenMobileMenu,
  onRefresh,
  refreshing,
}: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#07070b]/85 px-4 py-3.5 backdrop-blur-md sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white truncate">
            {title}
          </h1>
          <p className="text-xs text-zinc-400 truncate">{subtitle}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {publicKey && (
          <div
            title={`Ed25519 Public Key Fingerprint: ${publicKey.fingerprint}`}
            className="hidden xl:flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0d0d15] px-2.5 py-1.5 text-[11px] text-zinc-300"
          >
            <KeyRound className="h-3.5 w-3.5 text-violet-400" />
            <span className="font-mono text-violet-300">{publicKey.fingerprint}</span>
          </div>
        )}
        <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-950/20 px-2.5 py-1.5 text-[11px] text-violet-200">
          <Shield className="h-3.5 w-3.5 text-violet-400" />
          <span>Simulation Adapter</span>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#0d0d16] px-2.5 py-1 text-xs">
          <UserCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <div className="leading-tight">
            <div className="font-medium text-white">{currentUser.name}</div>
            <div className="text-[10px] text-violet-300">{currentUser.role_label}</div>
          </div>
        </div>

        <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>

        <Button variant="outline" size="sm" onClick={onLogout} title="Switch corporate account">
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Switch Role</span>
        </Button>
      </div>
    </header>
  );
}
