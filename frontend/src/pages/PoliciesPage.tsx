import { useEffect, useState } from "react";
import { SlidersHorizontal, Plus, Save, History, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { api, type CorporateUser, type PolicyAuditRecord, type PolicyRecord } from "@/lib/api";
import { formatTimestamp } from "@/lib/utils";

interface PoliciesPageProps {
  policies: PolicyRecord[];
  auditHistory: PolicyAuditRecord[];
  currentUser: CorporateUser;
  onUpdated: () => void;
}

const ACTION_TYPE_OPTIONS = [
  "Supplier payment",
  "Invoice approval",
  "Vendor onboarding",
  "Customer record modification",
  "Data deletion",
];

export function PoliciesPage({ policies, auditHistory, currentUser, onUpdated }: PoliciesPageProps) {
  const { toast } = useToast();
  const canWritePolicies = currentUser.permissions.includes("policies:write");
  const [selectedId, setSelectedId] = useState<string>(policies[0]?.id || "FIN-09");
  const [creatingNew, setCreatingNew] = useState(false);

  const [idField, setIdField] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [autoLimit, setAutoLimit] = useState<string>("25000");
  const [maxLimit, setMaxLimit] = useState<string>("100000");
  const [enforceVendors, setEnforceVendors] = useState(true);
  const [vendors, setVendors] = useState<string[]>([]);
  const [newVendor, setNewVendor] = useState("");
  const [appliesTo, setAppliesTo] = useState<string[]>([]);
  const [humanActions, setHumanActions] = useState<string[]>([]);
  const [restrictedOps, setRestrictedOps] = useState<string[]>([]);
  const [newRestrictedOp, setNewRestrictedOp] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (creatingNew) return;
    const target = policies.find((p) => p.id === selectedId) || policies[0];
    if (!target) return;
    setSelectedId(target.id);
    setIdField(target.id);
    setName(target.name);
    setDescription(target.description);
    setEnabled(target.enabled);
    setAutoLimit(target.auto_approve_limit !== null ? String(target.auto_approve_limit) : "");
    setMaxLimit(target.human_approval_max_limit !== null ? String(target.human_approval_max_limit) : "");
    setEnforceVendors(target.enforce_vendor_allowlist);
    setVendors(target.approved_vendors);
    setAppliesTo(target.applies_to_action_types);
    setHumanActions(target.require_human_for_actions);
    setRestrictedOps(target.restricted_operations);
  }, [policies, selectedId, creatingNew]);

  const startNewPolicy = () => {
    setCreatingNew(true);
    setIdField("POL-NEW-01");
    setName("New Enterprise Control Policy");
    setDescription("Deterministic guardrail for autonomous agents");
    setEnabled(true);
    setAutoLimit("10000");
    setMaxLimit("50000");
    setEnforceVendors(true);
    setVendors(["Apex Logistics Inc."]);
    setAppliesTo(["Supplier payment"]);
    setHumanActions([]);
    setRestrictedOps(["wire_transfer_unverified"]);
  };

  const toggleArrayItem = (arr: string[], val: string, setter: (v: string[]) => void) => {
    setter(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const addVendor = () => {
    const clean = newVendor.trim();
    if (!clean || vendors.includes(clean)) return;
    setVendors([...vendors, clean]);
    setNewVendor("");
  };

  const addRestrictedOp = () => {
    const clean = newRestrictedOp.trim();
    if (!clean || restrictedOps.includes(clean)) return;
    setRestrictedOps([...restrictedOps, clean]);
    setNewRestrictedOp("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        enabled,
        auto_approve_limit: autoLimit.trim() === "" ? null : Number(autoLimit),
        human_approval_max_limit: maxLimit.trim() === "" ? null : Number(maxLimit),
        enforce_vendor_allowlist: enforceVendors,
        approved_vendors: vendors,
        applies_to_action_types: appliesTo,
        require_human_for_actions: humanActions,
        restricted_operations: restrictedOps,
        updated_by: "secops-admin@actionproof.demo",
      };
      if (creatingNew) {
        const created = await api.createPolicy({ id: idField.trim(), ...payload });
        setCreatingNew(false);
        setSelectedId(created.id);
        toast({ title: `Created policy ${created.id}`, variant: "success" });
      } else {
        const updated = await api.updatePolicy(selectedId, payload);
        toast({
          title: `Updated ${updated.id} (v${updated.version})`,
          description: "Policy change logged in audit history.",
          variant: "success",
        });
      }
      onUpdated();
    } catch (err) {
      toast({
        title: "Failed to save policy",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Policy Selector Sidebar */}
        <Card className="lg:col-span-4 h-fit">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-sm">Policies</CardTitle>
              <CardDescription>Select a rule set to configure</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={startNewPolicy} disabled={!canWritePolicies}>
              <Plus className="h-3.5 w-3.5" />
              New
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {policies.map((p) => {
              const active = !creatingNew && p.id === selectedId;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setCreatingNew(false);
                    setSelectedId(p.id);
                  }}
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-[#8b7cf6]/40 bg-white/[0.05]"
                      : "border-white/[0.06] bg-[#08080b] hover:border-white/[0.12]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-violet-300">{p.id}</span>
                    <Badge variant={p.enabled ? "success" : "secondary"}>
                      {p.enabled ? "ENABLED" : "DISABLED"} • v{p.version}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs font-medium text-zinc-200">{p.name}</div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Visual Policy Editor */}
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-violet-400" />
              {creatingNew ? "Create New Policy" : `Visual Policy Editor — ${selectedId}`}
            </CardTitle>
            <CardDescription>
              {canWritePolicies
                ? "All threshold, vendor allowlist, and restriction changes take effect immediately and are recorded in the policy audit history."
                : `Read-only mode for ${currentUser.role_label}. Policy modifications require CFO or CISO authority.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Policy ID</Label>
                  <Input
                    value={idField}
                    onChange={(e) => setIdField(e.target.value)}
                    disabled={!creatingNew}
                    className="font-mono"
                    required
                  />
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <Label>Policy Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Description</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Automatic Approval Limit (USD)</Label>
                  <Input
                    type="number"
                    min={0}
                    step="100"
                    value={autoLimit}
                    onChange={(e) => setAutoLimit(e.target.value)}
                  />
                  <p className="text-[11px] text-zinc-500">
                    Payments up to this amount are automatically allowed.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Human Approval Maximum Cap (USD)</Label>
                  <Input
                    type="number"
                    min={0}
                    step="100"
                    value={maxLimit}
                    onChange={(e) => setMaxLimit(e.target.value)}
                  />
                  <p className="text-[11px] text-zinc-500">
                    Above auto-limit up to cap → REQUIRE HUMAN. Above cap → BLOCK.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Policy Enabled
                </label>
                <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enforceVendors}
                    onChange={(e) => setEnforceVendors(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Block Unapproved Vendors (Allowlist Enforcement)
                </label>
              </div>

              {/* Approved Vendors */}
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#090910] p-3.5">
                <Label>Approved Vendor Allowlist</Label>
                <div className="flex flex-wrap gap-1.5">
                  {vendors.map((v) => (
                    <span
                      key={v}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-950/25 px-2 py-1 text-xs text-emerald-200"
                    >
                      {v}
                      <button
                        type="button"
                        onClick={() => setVendors(vendors.filter((x) => x !== v))}
                        className="text-emerald-400 hover:text-white cursor-pointer"
                        aria-label={`Remove ${v}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <Input
                    value={newVendor}
                    onChange={(e) => setNewVendor(e.target.value)}
                    placeholder="Add approved vendor name..."
                    className="h-8 text-xs"
                  />
                  <Button type="button" size="sm" variant="secondary" onClick={addVendor}>
                    Add Vendor
                  </Button>
                </div>
              </div>

              {/* Action Type Scope & Mandatory Human Actions */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Applies To Action Types</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {ACTION_TYPE_OPTIONS.map((opt) => (
                      <button
                        type="button"
                        key={opt}
                        onClick={() => toggleArrayItem(appliesTo, opt, setAppliesTo)}
                        className={`rounded-md border px-2 py-1 text-[11px] cursor-pointer ${
                          appliesTo.includes(opt)
                            ? "border-violet-500/50 bg-violet-600/25 text-violet-200"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Always Require Human Approval For</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {ACTION_TYPE_OPTIONS.map((opt) => (
                      <button
                        type="button"
                        key={opt}
                        onClick={() => toggleArrayItem(humanActions, opt, setHumanActions)}
                        className={`rounded-md border px-2 py-1 text-[11px] cursor-pointer ${
                          humanActions.includes(opt)
                            ? "border-amber-500/50 bg-amber-600/25 text-amber-200"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Restricted Operations */}
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#090910] p-3.5">
                <Label>Restricted Operations (Always BLOCK)</Label>
                <div className="flex flex-wrap gap-1.5">
                  {restrictedOps.map((op) => (
                    <span
                      key={op}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-950/25 px-2 py-1 font-mono text-[11px] text-rose-200"
                    >
                      {op}
                      <button
                        type="button"
                        onClick={() => setRestrictedOps(restrictedOps.filter((x) => x !== op))}
                        className="text-rose-400 hover:text-white cursor-pointer"
                        aria-label={`Remove ${op}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <Input
                    value={newRestrictedOp}
                    onChange={(e) => setNewRestrictedOp(e.target.value)}
                    placeholder="e.g. wire_transfer_unverified"
                    className="h-8 font-mono text-xs"
                  />
                  <Button type="button" size="sm" variant="secondary" onClick={addRestrictedOp}>
                    Add Operation
                  </Button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {creatingNew && (
                  <Button type="button" variant="secondary" onClick={() => setCreatingNew(false)}>
                    Cancel
                  </Button>
                )}
                <Button type="submit" disabled={saving || !canWritePolicies}>
                  <Save className="h-4 w-4" />
                  {saving ? "Saving Policy..." : !canWritePolicies ? "Read-Only (CFO/CISO Required)" : creatingNew ? "Create Policy" : "Save Policy Changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Policy Change Audit History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-violet-400" />
            Policy Change Audit History
          </CardTitle>
          <CardDescription>Immutable log of policy creations, threshold edits, and allowlist modifications</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 pr-4">Audit ID</th>
                  <th className="py-2.5 pr-4">Policy</th>
                  <th className="py-2.5 pr-4">Change Type</th>
                  <th className="py-2.5 pr-4">Changed By</th>
                  <th className="py-2.5 pr-4">Summary</th>
                  <th className="py-2.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {auditHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-900/40">
                    <td className="py-2.5 pr-4 font-mono text-violet-300">{item.id}</td>
                    <td className="py-2.5 pr-4 font-mono text-zinc-200">{item.policy_id}</td>
                    <td className="py-2.5 pr-4">
                      <Badge variant={item.change_type === "CREATED" ? "default" : "warning"}>
                        {item.change_type}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-zinc-400">{item.changed_by}</td>
                    <td className="py-2.5 pr-4 text-zinc-200">{item.summary}</td>
                    <td className="py-2.5 text-zinc-400 whitespace-nowrap">
                      {formatTimestamp(item.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
