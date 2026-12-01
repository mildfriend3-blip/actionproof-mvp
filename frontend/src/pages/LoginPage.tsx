import { useEffect, useState } from "react";
import { ShieldCheck, ArrowRight, Lock, Eye, EyeOff, AlertCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, clearAuthToken, setAuthToken, type CorporateUser } from "@/lib/api";

interface LoginPageProps {
  onAuthenticated: (user: CorporateUser) => void;
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    clearAuthToken();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await api.login(identifier.trim(), password.trim());
      setAuthToken(res.access_token);
      toast({
        title: `Authenticated: ${res.user.name}`,
        description: `${res.user.account_id} • ${res.user.role_label}`,
        variant: "success",
      });
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid Account ID or password";
      setErrorMsg(msg);
      toast({
        title: "Authentication Failed",
        description: msg,
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060608] text-zinc-100 relative flex items-center justify-center p-6">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_55%_40%_at_50%_0%,rgba(124,108,240,0.08),transparent)]" />

      <div className="relative z-10 w-full max-w-md space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center h-11 w-11 rounded-2xl border border-white/[0.12] bg-white/[0.04]">
            <ShieldCheck className="h-5 w-5 text-[#a99cff]" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold tracking-[0.24em] text-zinc-300 uppercase">
              ActionProof
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Enterprise Control Plane
            </h1>
            <p className="text-xs text-zinc-500">
              AI can decide. You decide what it is allowed to do.
            </p>
          </div>
        </div>

        <Card className="p-7">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="login-identifier">Company Account ID or Corporate Email</Label>
              <Input
                id="login-identifier"
                type="text"
                autoComplete="username"
                placeholder="e.g. AP-CFO-001 or name@actionproof.io"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your corporate password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Verifying Identity..." : "Sign In"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </form>
        </Card>

        <div className="flex items-center justify-center gap-2 text-[11px] text-zinc-500">
          <Lock className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
          <span>Access provisioned by Corporate IT &amp; Information Security</span>
        </div>
      </div>
    </div>
  );
}
