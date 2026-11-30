import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Lock,
  Building2,
  Cpu,
  UserCheck,
  Briefcase,
  Shield,
  LogIn,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { api, setAuthToken, type CorporateUser, type DemoPersona } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

interface LoginPageProps {
  onAuthenticated: (user: CorporateUser) => void;
}

const ROLE_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  cfo: Briefcase,
  accounts_dept: Building2,
  security_admin: Shield,
  technical_ops: Cpu,
  employee: UserCheck,
};

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const { toast } = useToast();
  const [personas, setPersonas] = useState<DemoPersona[]>([]);
  const [email, setEmail] = useState("elena.vance@actionproof.corp");
  const [password, setPassword] = useState("ActionProof!CFO2026");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api
      .listPersonas()
      .then(setPersonas)
      .catch(() => {
        // non-fatal if offline briefly
      });
  }, []);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setLoading(true);
    try {
      const res = await api.login(targetEmail, targetPassword);
      setAuthToken(res.access_token);
      toast({
        title: `Signed in as ${res.user.name}`,
        description: `${res.user.role_label} • ${res.user.department}`,
        variant: "success",
      });
      onAuthenticated(res.user);
    } catch (err) {
      toast({
        title: "Authentication failed",
        description: err instanceof Error ? err.message : "Invalid corporate credentials",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(email, password);
  };

  return (
    <div className="min-h-screen bg-[#07070b] text-zinc-100 relative flex items-center justify-center p-4 sm:p-8 overflow-x-hidden">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-violet-900/25 via-purple-950/10 to-transparent" />

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left: Login Form */}
        <Card className="lg:col-span-5 border-violet-500/25">
          <CardHeader className="space-y-3 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-purple-800 shadow-lg shadow-violet-950/60 border border-violet-400/30">
                <ShieldCheck className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="text-base font-bold tracking-wider text-white">ACTIONPROOF</div>
                <div className="text-[11px] font-medium uppercase tracking-widest text-violet-400">
                  Enterprise RBAC Access
                </div>
              </div>
            </div>
            <div>
              <CardTitle className="text-lg">Corporate Sign-In</CardTitle>
              <CardDescription className="pt-1">
                AI can decide. You decide what it is allowed to do. Sign in with a corporate department role to test separation of duties.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Corporate Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@actionproof.corp"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="login-password">Passcode</Label>
                <Input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter corporate passcode"
                  required
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                <LogIn className="h-4 w-4" />
                {loading ? "Verifying Credentials..." : "Sign In to ActionProof"}
              </Button>
            </form>

            <div className="mt-5 rounded-lg border border-zinc-800/80 bg-[#090910] p-3 text-[11px] text-zinc-400 flex items-start gap-2">
              <Lock className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
              <span>
                All roles authenticate against the server-side PBKDF2-SHA256 directory and receive a signed HMAC-SHA256 session token. Role limits are enforced on every backend API endpoint.
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Right: Corporate Personas Quick-Access Directory */}
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Corporate Demo Roles (Select Persona)</CardTitle>
            <CardDescription>
              Demonstrate real RBAC &amp; separation of duties across Finance, Accounts, Security, Technical Engineering, and Employees
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {personas.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                Loading corporate directory...
              </div>
            ) : (
              personas.map((p) => {
                const Icon = ROLE_ICON_MAP[p.role] || UserCheck;
                const isSelected = email.toLowerCase() === p.email.toLowerCase();
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3.5 transition-all ${
                      isSelected
                        ? "border-violet-500/50 bg-violet-950/20"
                        : "border-zinc-800/90 bg-[#090910] hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Icon className="h-4 w-4 text-violet-400 shrink-0" />
                          <span className="text-xs font-semibold text-white">{p.name}</span>
                          <Badge variant="default" className="text-[10px]">
                            {p.role_label}
                          </Badge>
                          <Badge
                            variant={p.max_approval_usd > 0 ? "success" : "secondary"}
                            className="text-[10px]"
                          >
                            {p.max_approval_usd > 0
                              ? `Approve ≤ ${formatCurrency(p.max_approval_usd)}`
                              : "No Approval Authority"}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">{p.description}</p>
                        <div className="flex flex-wrap gap-3 font-mono text-[10px] text-zinc-500">
                          <span>Email: {p.email}</span>
                          <span>Passcode: {p.demo_passcode}</span>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant={isSelected ? "default" : "secondary"}
                        disabled={loading}
                        className="shrink-0"
                        onClick={() => {
                          setEmail(p.email);
                          setPassword(p.demo_passcode);
                          performLogin(p.email, p.demo_passcode);
                        }}
                      >
                        Sign In as {p.role === "cfo" ? "CFO" : p.role === "accounts_dept" ? "Accounts" : p.role === "security_admin" ? "CISO" : p.role === "technical_ops" ? "Tech Eng" : "Employee"}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
