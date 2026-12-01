import { useEffect, useState } from "react";
import { ShieldCheck, ArrowRight, Lock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, setAuthToken, type CorporateUser, type DemoPersona } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

interface LoginPageProps {
  onAuthenticated: (user: CorporateUser) => void;
}

const SHORT_ROLE: Record<string, string> = {
  cfo: "CFO",
  accounts_dept: "Accounts Dept",
  security_admin: "CISO",
  technical_ops: "Tech Engineering",
  employee: "Employee",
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
      .catch(() => {});
  }, []);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setLoading(true);
    try {
      const res = await api.login(targetEmail, targetPassword);
      setAuthToken(res.access_token);
      toast({
        title: `Welcome, ${res.user.name}`,
        description: `${res.user.role_label}`,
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
    <div className="min-h-screen bg-[#060608] text-zinc-100 relative flex items-center justify-center p-6 sm:p-10">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_0%,rgba(124,108,240,0.09),transparent)]" />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 gap-8 lg:grid-cols-12 items-center">
        {/* Left: Minimal Sign-In */}
        <div className="lg:col-span-5 space-y-7">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04]">
                <ShieldCheck className="h-4 w-4 text-[#a99cff]" />
              </div>
              <span className="text-xs font-semibold tracking-[0.22em] text-zinc-200 uppercase">
                ActionProof
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              AI Action Authorization
            </h1>
            <p className="text-xs text-zinc-500 leading-relaxed">
              AI can decide. You decide what it is allowed to do.
            </p>
          </div>

          <Card className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Corporate Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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
                  required
                />
              </div>

              <Button type="submit" className="w-full mt-2" disabled={loading}>
                {loading ? "Signing in..." : "Sign In"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </form>
          </Card>

          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <Lock className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
            <span>HMAC-SHA256 sessions • Server-enforced separation of duties</span>
          </div>
        </div>

        {/* Right: Clean Corporate Role Switcher */}
        <Card className="lg:col-span-7 overflow-hidden">
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Corporate Access Directory</h2>
              <p className="text-[11px] text-zinc-500">Select a department identity for one-click sign-in</p>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Demo RBAC
            </span>
          </div>
          <CardContent className="p-0 divide-y divide-white/[0.05]">
            {personas.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">Loading directory...</div>
            ) : (
              personas.map((p) => {
                const isSelected = email.toLowerCase() === p.email.toLowerCase();
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-4 px-6 py-4 transition-colors ${
                      isSelected ? "bg-white/[0.03]" : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-medium text-white">{p.name}</span>
                        <span className="text-[11px] font-medium text-[#b5a9ff]">
                          {SHORT_ROLE[p.role] || p.role_label}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>{p.department}</span>
                        <span>•</span>
                        <span className="tabular-nums">
                          {p.max_approval_usd > 0
                            ? `Approve ≤ ${formatCurrency(p.max_approval_usd)}`
                            : "No Approval Authority"}
                        </span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? "default" : "secondary"}
                      disabled={loading}
                      onClick={() => {
                        setEmail(p.email);
                        setPassword(p.demo_passcode);
                        performLogin(p.email, p.demo_passcode);
                      }}
                    >
                      Enter
                      <ArrowRight className="h-3 w-3" />
                    </Button>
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
