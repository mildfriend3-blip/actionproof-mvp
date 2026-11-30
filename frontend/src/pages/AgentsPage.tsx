import { useMemo, useState } from "react";
import { Bot, Plus, Edit3, Power, Search } from "lucide-react";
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
import { api, type AgentRecord, type AgentStatus, type CorporateUser, type PolicyRecord } from "@/lib/api";

interface AgentsPageProps {
  agents: AgentRecord[];
  policies: PolicyRecord[];
  currentUser: CorporateUser;
  onUpdated: () => void;
}

const ACTION_OPTIONS = [
  "Supplier payment",
  "Invoice approval",
  "Vendor onboarding",
  "Customer record modification",
  "Data deletion",
];

export function AgentsPage({ agents, policies, currentUser, onUpdated }: AgentsPageProps) {
  const { toast } = useToast();
  const canEditAgents = currentUser.permissions.includes("agents:write");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [formId, setFormId] = useState("");
  const [formName, setFormName] = useState("");
  const [formRole, setFormRole] = useState("");
  const [formStatus, setFormStatus] = useState<AgentStatus>("active");
  const [formActions, setFormActions] = useState<string[]>(["Supplier payment"]);
  const [formPolicies, setFormPolicies] = useState<string[]>(["FIN-09"]);

  const filtered = useMemo(() => {
    if (!search.trim()) return agents;
    const q = search.toLowerCase();
    return agents.filter(
      (a) =>
        a.id.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q)
    );
  }, [agents, search]);

  const openCreate = () => {
    setEditing(null);
    setFormId("");
    setFormName("");
    setFormRole("");
    setFormStatus("active");
    setFormActions(["Supplier payment", "Invoice approval"]);
    setFormPolicies(policies.length > 0 ? [policies[0].id] : []);
    setModalOpen(true);
  };

  const openEdit = (agent: AgentRecord) => {
    setEditing(agent);
    setFormId(agent.id);
    setFormName(agent.name);
    setFormRole(agent.role);
    setFormStatus(agent.status);
    setFormActions(agent.allowed_action_types);
    setFormPolicies(agent.associated_policies);
    setModalOpen(true);
  };

  const toggleItem = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((i) => i !== value));
    } else {
      setter([...list, value]);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateAgent(editing.id, {
          name: formName,
          role: formRole,
          status: formStatus,
          allowed_action_types: formActions,
          associated_policies: formPolicies,
        });
        toast({ title: `Updated agent ${editing.id}`, variant: "success" });
      } else {
        await api.createAgent({
          id: formId,
          name: formName,
          role: formRole,
          status: formStatus,
          allowed_action_types: formActions,
          associated_policies: formPolicies,
        });
        toast({ title: `Registered agent ${formId}`, variant: "success" });
      }
      setModalOpen(false);
      onUpdated();
    } catch (err) {
      toast({
        title: "Failed to save agent",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (agent: AgentRecord) => {
    const nextStatus: AgentStatus = agent.status === "active" ? "disabled" : "active";
    try {
      await api.updateAgent(agent.id, { status: nextStatus });
      toast({
        title: `Agent ${agent.id} ${nextStatus === "active" ? "enabled" : "disabled"}`,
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
              <Bot className="h-4 w-4 text-violet-400" />
              Autonomous Agent Directory ({agents.length})
            </CardTitle>
            <CardDescription>
              Manage agent identities, role-based action permissions, and policy bindings (zero standing credentials)
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search agents..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            <Button size="sm" onClick={openCreate} disabled={!canEditAgents} title={!canEditAgents ? "Requires Technical Engineering, CISO, or CFO role" : undefined}>
              <Plus className="h-4 w-4" />
              Register Agent
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 pr-4">Agent ID & Name</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Allowed Action Types</th>
                  <th className="py-2.5 pr-4">Associated Policies</th>
                  <th className="py-2.5 pr-4">Total / Blocked</th>
                  <th className="py-2.5 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-zinc-900/40">
                    <td className="py-3.5 pr-4">
                      <div className="font-mono font-semibold text-violet-300">{a.id}</div>
                      <div className="text-zinc-300">{a.name}</div>
                    </td>
                    <td className="py-3.5 pr-4 text-zinc-300">{a.role}</td>
                    <td className="py-3.5 pr-4">
                      <Badge variant={a.status === "active" ? "success" : "destructive"}>
                        {a.status.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {a.allowed_action_types.map((t) => (
                          <Badge key={t} variant="secondary" className="text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex flex-wrap gap-1">
                        {a.associated_policies.map((p) => (
                          <Badge key={p} variant="default" className="font-mono text-[10px]">
                            {p}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 font-mono">
                      <span className="text-zinc-100">{a.total_requests}</span>
                      <span className="text-zinc-500"> / </span>
                      <span className="text-rose-400">{a.blocked_requests}</span>
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(a)} disabled={!canEditAgents}>
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={a.status === "active" ? "destructive" : "success"}
                          disabled={!canEditAgents}
                          onClick={() => handleToggleStatus(a)}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {a.status === "active" ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl">
          <form onSubmit={handleSave} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editing ? `Edit Agent: ${editing.id}` : "Register Demo AI Agent"}</DialogTitle>
              <DialogDescription>
                Configure agent identity, permitted actions, and bound authorization policies.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Agent ID</Label>
                <Input
                  value={formId}
                  onChange={(e) => setFormId(e.target.value)}
                  disabled={Boolean(editing)}
                  placeholder="e.g. treasury-agent-07"
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as AgentStatus)}
                  className="flex h-9 w-full rounded-lg border border-zinc-800 bg-[#09090f] px-3 text-sm text-zinc-100"
                >
                  <option value="active">active</option>
                  <option value="disabled">disabled</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Display Name</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Treasury Payment Agent"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Input
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value)}
                  placeholder="Accounts Payable Automation"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Allowed Action Types</Label>
              <div className="flex flex-wrap gap-2">
                {ACTION_OPTIONS.map((opt) => {
                  const active = formActions.includes(opt);
                  return (
                    <button
                      type="button"
                      key={opt}
                      onClick={() => toggleItem(formActions, opt, setFormActions)}
                      className={`rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                        active
                          ? "border-violet-500/50 bg-violet-600/25 text-violet-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Associated Policies</Label>
              <div className="flex flex-wrap gap-2">
                {policies.map((p) => {
                  const active = formPolicies.includes(p.id);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => toggleItem(formPolicies, p.id, setFormPolicies)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs cursor-pointer ${
                        active
                          ? "border-violet-500/50 bg-violet-600/25 text-violet-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {p.id}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Create Agent"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
