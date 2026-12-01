import { useState } from "react";
import { ShieldCheck, ArrowRight, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, setAuthToken, type CorporateUser } from "@/lib/api";

interface LoginPageProps {
  onAuthenticated: (user: CorporateUser) => void;
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.login(identifier, password);
      setAuthToken(res.access_token);
      toast({
        title: `Authenticated: ${res.user.name}`,
        description: `${res.user.account_id} • ${res.user.role_label}`,
        variant: "success",
      });
      onAuthenticated(res.user);
    } catch (err) {
      toast({
        title: "Authentication Failed",
        description: err instanceof Error ? err.message : "Invalid Account ID or password",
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
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your corporate password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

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
