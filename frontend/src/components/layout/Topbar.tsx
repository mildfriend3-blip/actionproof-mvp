import { KeyRound, Menu, RefreshCw, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicKeyInfo } from "@/lib/api";

interface TopbarProps {
  title: string;
  subtitle: string;
  publicKey: PublicKeyInfo | null;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function Topbar({
  title,
  subtitle,
  publicKey,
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

      <div className="flex items-center gap-2.5">
        {publicKey && (
          <div
            title={`Ed25519 Public Key Fingerprint: ${publicKey.fingerprint}`}
            className="hidden md:flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0d0d15] px-2.5 py-1.5 text-[11px] text-zinc-300"
          >
            <KeyRound className="h-3.5 w-3.5 text-violet-400" />
            <span className="text-zinc-500">Ed25519 Key:</span>
            <span className="font-mono text-violet-300">{publicKey.fingerprint}</span>
          </div>
        )}
        <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-950/20 px-2.5 py-1.5 text-[11px] text-violet-200">
          <Shield className="h-3.5 w-3.5 text-violet-400" />
          <span>Isolated Simulation Adapter</span>
        </div>
        <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>
    </header>
  );
}
