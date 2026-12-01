import { useMemo, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  ShieldAlert,
  UserCheck,
  KeyRound,
  Lock,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApprovalStatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ui/toast";
import { api, type ApprovalRecord, type CorporateUser } from "@/lib/api";
import { formatCurrency, formatTimestamp } from "@/lib/utils";

interface ApprovalsPageProps {
  approvals: ApprovalRecord[];
  currentUser: CorporateUser;
  onResolved: () => void;
}

export function ApprovalsPage({ approvals, currentUser, onResolved }: ApprovalsPageProps) {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");

  const [approveTarget, setApproveTarget] = useState<ApprovalRecord | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [approveConfirmed, setApproveConfirmed] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<ApprovalRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);

  const canDecide = currentUser.permissions.includes("approvals:decide");

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return approvals;
    return approvals.filter((a) => a.status === statusFilter);
  }, [approvals, statusFilter]);

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget || !approveConfirmed) return;
    setBusy(true);
    try {
      const res = await api.approveRequest(approveTarget.id, {
        confirmation: true,
        note: approveNote || undefined,
      });
      toast({
        title: `Approved & Signed (${res.receipt.id})`,
        description: `Ed25519 receipt issued and simulated execution completed.`,
        variant: "success",
      });
      setApproveTarget(null);
      setApproveNote("");
      setApproveConfirmed(false);
      onResolved();
    } catch (err) {
      toast({
        title: "Approval failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      const res = await api.rejectRequest(rejectTarget.id, {
        reason: rejectReason,
      });
      toast({
        title: `Request ${rejectTarget.id} Rejected`,
        description: `Rejection recorded in receipt ${res.receipt.id}. Action was never executed.`,
        variant: "info",
      });
      setRejectTarget(null);
      setRejectReason("");
      onResolved();
    } catch (err) {
      toast({
        title: "Rejection failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const pendingCount = approvals.filter((a) => a.status === "PENDING").length;

  return (
    <div className="space-y-6">
      {/* Authenticated Reviewer Authority Bar */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/15 p-2 text-amber-300">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">
                Human Approval Center ({pendingCount} Pending)
              </div>
              <div className="text-xs text-zinc-400">
                Signed in as <strong className="text-zinc-200">{currentUser.name}</strong> ({currentUser.role_label}) •{" "}
                {canDecide ? (
                  <span className="text-emerald-400">
                    Approval Authority: up to {formatCurrency(currentUser.max_approval_usd)}
                  </span>
                ) : (
                  <span className="text-amber-300">
                    Read-Only (Separation of Duties: {currentUser.department} cannot approve/reject)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#08080b] p-1">
            {(["PENDING", "APPROVED", "REJECTED", "ALL"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  statusFilter === tab
                    ? "bg-white/[0.1] text-white"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {!canDecide && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 px-4 py-3 text-xs text-amber-200 flex items-center gap-2.5">
          <Lock className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            <strong>RBAC Separation of Duties Active:</strong> Only <strong>CFO</strong>, <strong>Accounts Department</strong> (up to $100,000), or <strong>CISO</strong> can approve or reject escalated actions. Switch role in the top bar to test approval sign-off.
          </span>
        </div>
      )}

      {/* Queue List */}
      {filtered.length === 0 ? (
        <Card className="p-12 text-center">
          <ShieldAlert className="mx-auto h-9 w-9 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-300">
            No {statusFilter === "ALL" ? "" : statusFilter.toLowerCase()} approval requests
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Submit Scenario 2 ($75,000 payment) in the Agent Simulator to generate a human approval request.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((item) => {
            const exceedsLimit = canDecide && item.amount > currentUser.max_approval_usd;
            return (
              <Card key={item.id} className="overflow-hidden">
                <div className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-sm font-bold text-violet-300">{item.id}</span>
                      <ApprovalStatusBadge status={item.status} />
                      <span className="font-mono text-xs text-zinc-400">
                        Action: {item.action_id}
                      </span>
                      <span className="text-xs text-zinc-500">
                        • {formatTimestamp(item.created_at)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs">
                      <div>
                        <span className="text-zinc-500">Agent:</span>{" "}
                        <span className="font-mono text-zinc-200">{item.agent_id}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500">Action:</span>{" "}
                        <span className="text-zinc-200">{item.action_type}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500">Recipient:</span>{" "}
                        <span className="text-zinc-100 font-medium">{item.recipient}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500">Amount:</span>{" "}
                        <span className="font-mono font-bold text-amber-300">
                          {formatCurrency(item.amount, item.currency)}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3 text-xs text-amber-100/90">
                      <span className="font-mono text-amber-300 mr-2">[{item.triggered_rule_id}]</span>
                      {item.escalation_reason}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                      <span>
                        Operation: <code className="text-zinc-300">{item.requested_operation}</code>
                      </span>
                      <span className="break-all">
                        SHA-256 Digest:{" "}
                        <code className="text-violet-300">{item.payload_digest}</code>
                      </span>
                    </div>

                    {item.status !== "PENDING" && (
                      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 text-xs text-zinc-300">
                        Resolved by <strong>{item.reviewer_name}</strong> ({item.reviewer_role}) on{" "}
                        {formatTimestamp(item.resolved_at)} — Note:{" "}
                        <span className="italic">{item.decision_note}</span>
                        {item.receipt_id && (
                          <span className="ml-2 font-mono text-emerald-400">
                            Receipt: {item.receipt_id}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {item.status === "PENDING" ? (
                    <div className="flex shrink-0 flex-col gap-2">
                      <Button
                        variant="success"
                        disabled={!canDecide || exceedsLimit}
                        title={
                          !canDecide
                            ? "Insufficient role permissions"
                            : exceedsLimit
                            ? `Exceeds your ${formatCurrency(currentUser.max_approval_usd)} limit`
                            : undefined
                        }
                        onClick={() => {
                          setApproveTarget(item);
                          setApproveConfirmed(false);
                          setApproveNote("");
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {exceedsLimit ? "Escalate to CFO/CISO" : "Approve & Sign"}
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={!canDecide}
                        onClick={() => {
                          setRejectTarget(item);
                          setRejectReason("");
                        }}
                      >
                        <XCircle className="h-4 w-4" />
                        Reject Action
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs text-zinc-500 shrink-0">
                      <Lock className="h-3.5 w-3.5" />
                      Single-Use Consumed
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Approve Confirmation Dialog */}
      <Dialog open={Boolean(approveTarget)} onOpenChange={(o) => !o && setApproveTarget(null)}>
        <DialogContent>
          {approveTarget && (
            <form onSubmit={handleConfirmApprove} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <KeyRound className="h-5 w-5 text-emerald-400" />
                  Confirm Cryptographic Approval
                </DialogTitle>
                <DialogDescription>
                  Approving {approveTarget.id} will verify payload integrity, sign the SHA-256 digest with the server Ed25519 key, issue an append-only receipt, and run the simulated execution adapter.
                </DialogDescription>
              </DialogHeader>

              <div className="rounded-lg border border-zinc-800 bg-[#090910] p-3 text-xs space-y-1.5">
                <div>
                  <span className="text-zinc-500">Recipient:</span>{" "}
                  <strong className="text-white">{approveTarget.recipient}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">Amount:</span>{" "}
                  <strong className="font-mono text-emerald-400">
                    {formatCurrency(approveTarget.amount, approveTarget.currency)}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500">Authenticated Reviewer:</span>{" "}
                  <span className="text-violet-300">
                    {currentUser.name} ({currentUser.role_label})
                  </span>
                </div>
                <div className="break-all">
                  <span className="text-zinc-500">SHA-256:</span>{" "}
                  <code className="text-zinc-300">{approveTarget.payload_digest}</code>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="approve-note">Approval Justification Note (optional)</Label>
                <Input
                  id="approve-note"
                  value={approveNote}
                  onChange={(e) => setApproveNote(e.target.value)}
                  placeholder="e.g. Verified PO #774 and CFO sign-off"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3 text-xs text-emerald-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveConfirmed}
                  onChange={(e) => setApproveConfirmed(e.target.checked)}
                  className="mt-0.5 accent-emerald-500"
                />
                <span>
                  I confirm I have reviewed the exact canonical payload digest and authorize simulated execution.
                </span>
              </label>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setApproveTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="success" disabled={!approveConfirmed || busy}>
                  {busy ? "Signing & Executing..." : "Confirm & Sign Receipt"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          {rejectTarget && (
            <form onSubmit={handleConfirmReject} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-rose-300">
                  <XCircle className="h-5 w-5" />
                  Reject Escalated Action
                </DialogTitle>
                <DialogDescription>
                  Rejecting {rejectTarget.id} as {currentUser.name} ({currentUser.role_label}) permanently prevents execution and writes a signed rejection receipt.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1.5">
                <Label htmlFor="reject-reason">Rejection Reason (required)</Label>
                <Textarea
                  id="reject-reason"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Explain why this agent request is rejected..."
                  required
                  minLength={3}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="destructive" disabled={busy || rejectReason.trim().length < 3}>
                  {busy ? "Recording Rejection..." : "Confirm Rejection"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
