import { useMemo, useState } from "react";
import { UserPlus, Users, Search, Power, Lock } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api, type CorporateUser } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

interface IamUsersPageProps {
  users: CorporateUser[];
  currentUser: CorporateUser;
  onUpdated: () => void;
}

export function IamUsersPage({ users, currentUser, onUpdated }: IamUsersPageProps) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [accountId, setAccountId] = useState("AP-EMP-006");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<CorporateUser["role"]>("employee");
  const [department, setDepartment] = useState("Procurement Operations");
  const [maxApproval, setMaxApproval] = useState("0");
  const [password, setPassword] = useState("");

  const canManageUsers = currentUser.permissions.includes("users:write");

  const filtered = useMemo(() => {
    if (!search.trim()) return users;
    const q = search.toLowerCase();
    return users.filter(
      (u) =>
        u.account_id.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q) ||
        u.role_label.toLowerCase().includes(q)
    );
  }, [users, search]);

  if (!currentUser.permissions.includes("users:read")) {
    return (
      <Card className="p-10 text-center space-y-2">
        <Lock className="mx-auto h-7 w-7 text-zinc-500" />
        <p className="text-sm font-medium text-zinc-200">Restricted to Executive &amp; Security IAM</p>
        <p className="text-xs text-zinc-500">
          Corporate account provisioning is restricted to the CFO and CISO roles.
        </p>
      </Card>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await api.createUser({
        account_id: accountId.trim().toUpperCase(),
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        department: department.trim(),
        max_approval_usd: Number(maxApproval) || 0,
        password,
      });
      toast({
        title: `Provisioned ${created.account_id}`,
        description: `${created.name} (${created.role_label}) can now sign in.`,
        variant: "success",
      });
      setModalOpen(false);
      setName("");
      setEmail("");
      setPassword("");
      onUpdated();
    } catch (err) {
      toast({
        title: "Provisioning failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (u: CorporateUser) => {
    const next = u.status === "active" ? "suspended" : "active";
    try {
      await api.updateUser(u.account_id, { status: next });
      toast({
        title: `${u.account_id} ${next === "active" ? "activated" : "suspended"}`,
        variant: "info",
      });
      onUpdated();
    } catch (err) {
      toast({
        title: "Status update failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#b5a9ff]" />
              Corporate Identity Directory ({users.length})
            </CardTitle>
            <CardDescription>
              Company-issued Account IDs, departmental RBAC bindings, and financial approval authorities
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Account ID, name..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            <Button size="sm" onClick={() => setModalOpen(true)} disabled={!canManageUsers}>
              <UserPlus className="h-3.5 w-3.5" />
              Provision Account
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-500">
                  <th className="py-3 pr-4">Account ID</th>
                  <th className="py-3 pr-4">Employee</th>
                  <th className="py-3 pr-4">Role &amp; Department</th>
                  <th className="py-3 pr-4">Approval Limit</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filtered.map((u) => (
                  <tr key={u.account_id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 pr-4 font-mono text-[#b5a9ff] font-medium">
                      {u.account_id}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-medium text-zinc-200">{u.name}</div>
                      <div className="text-[11px] text-zinc-500">{u.email}</div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="text-zinc-200">{u.role_label}</div>
                      <div className="text-[11px] text-zinc-500">{u.department}</div>
                    </td>
                    <td className="py-3.5 pr-4 font-mono text-zinc-200 tabular-nums">
                      {u.max_approval_usd > 0 ? formatCurrency(u.max_approval_usd) : "None"}
                    </td>
                    <td className="py-3.5 pr-4">
                      <Badge variant={u.status === "active" ? "success" : "destructive"}>
                        {u.status === "active" ? "Active" : "Suspended"}
                      </Badge>
                    </td>
                    <td className="py-3.5 text-right">
                      <Button
                        size="sm"
                        variant={u.status === "active" ? "destructive" : "success"}
                        disabled={!canManageUsers || u.account_id === currentUser.account_id}
                        onClick={() => handleToggleStatus(u)}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {u.status === "active" ? "Suspend" : "Activate"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={handleCreate} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Provision Corporate Account</DialogTitle>
              <DialogDescription>
                Assign a unique company Account ID, corporate role, and initial password.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Account ID</Label>
                <Input
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="AP-ACC-009"
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as CorporateUser["role"])}
                  className="flex h-9 w-full rounded-lg border border-white/[0.09] bg-[#08080b] px-3 text-sm text-zinc-100"
                >
                  <option value="employee">Corporate Employee</option>
                  <option value="accounts_dept">Accounts &amp; Treasury</option>
                  <option value="technical_ops">Technical Engineering</option>
                  <option value="security_admin">CISO / Security</option>
                  <option value="cfo">CFO</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Corporate Email</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Input value={department} onChange={(e) => setDepartment(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Approval Limit (USD)</Label>
                <Input
                  type="number"
                  min={0}
                  step="1000"
                  value={maxApproval}
                  onChange={(e) => setMaxApproval(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Initial Password (min 8 characters)</Label>
              <Input
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Provisioning..." : "Create Account"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
