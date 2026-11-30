import { CheckCircle2, XCircle, FileKey2, ShieldCheck } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DecisionBadge, RiskBadge } from "@/components/StatusBadge";
import { formatCurrency, formatTimestamp } from "@/lib/utils";
import type { ActionRecord } from "@/lib/api";

interface ActionDetailDialogProps {
  action: ActionRecord | null;
  onClose: () => void;
}

export function ActionDetailDialog({ action, onClose }: ActionDetailDialogProps) {
  return (
    <Dialog open={Boolean(action)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        {action && (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2 pr-6">
                <DialogTitle className="font-mono text-violet-300">{action.id}</DialogTitle>
                <DecisionBadge decision={action.decision} />
                <RiskBadge level={action.risk_level} />
              </div>
              <DialogDescription>
                Evaluated {formatTimestamp(action.created_at)} • Execution Status:{" "}
                <span className="font-mono text-zinc-200">{action.execution_status}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-zinc-800 bg-[#090910] p-3.5">
                <div>
                  <div className="text-[10px] uppercase text-zinc-500">Agent ID</div>
                  <div className="mt-0.5 font-mono text-zinc-200">{action.agent_id}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-zinc-500">Action Type</div>
                  <div className="mt-0.5 text-zinc-200">{action.action_type}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-zinc-500">Recipient</div>
                  <div className="mt-0.5 text-zinc-200">{action.recipient}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-zinc-500">Amount</div>
                  <div className="mt-0.5 font-mono font-semibold text-white">
                    {formatCurrency(action.amount, action.currency)}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                <div className="text-[10px] uppercase text-zinc-500">Policy Decision Reason</div>
                <p className="mt-1 text-zinc-200 leading-relaxed">{action.reason}</p>
                <div className="mt-2 flex flex-wrap gap-3 font-mono text-[11px] text-violet-300">
                  <span>Policy: {action.triggered_policy_id}</span>
                  <span>Rule: {action.triggered_rule_id}</span>
                  {action.approval_id && <span>Approval: {action.approval_id}</span>}
                  {action.receipt_id && <span>Receipt: {action.receipt_id}</span>}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase text-zinc-500 mb-1.5 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
                  Rule Evaluation Trace
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {action.evaluated_rules.map((r, i) => (
                    <div
                      key={`${r.rule_id}-${i}`}
                      className="flex items-start gap-2 rounded-lg border border-zinc-800/80 bg-[#090910] p-2.5"
                    >
                      {r.outcome === "BLOCK" ? (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2
                          className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${
                            r.outcome === "REQUIRE_HUMAN" ? "text-amber-400" : "text-emerald-400"
                          }`}
                        />
                      )}
                      <div>
                        <span className="font-mono font-semibold text-zinc-200">{r.rule_id}</span>{" "}
                        <span className="text-zinc-500">[{r.outcome}]</span>
                        <p className="text-zinc-400 mt-0.5">{r.message}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-[#08080d] p-3">
                <div className="flex items-center gap-1.5 text-[10px] uppercase text-zinc-500">
                  <FileKey2 className="h-3.5 w-3.5 text-violet-400" />
                  SHA-256 Bound Digest & Canonical Payload
                </div>
                <div className="mt-1 font-mono text-[11px] text-violet-300 break-all">
                  {action.payload_digest}
                </div>
                <pre className="mt-2 overflow-x-auto rounded bg-black/50 p-2.5 font-mono text-[11px] text-zinc-300">
                  {JSON.stringify(action.canonical_payload, null, 2)}
                </pre>
              </div>

              {action.execution_result && (
                <div className="rounded-lg border border-zinc-800 bg-[#08080d] p-3">
                  <div className="text-[10px] uppercase text-zinc-500">
                    Simulated Execution Adapter Record
                  </div>
                  <pre className="mt-1.5 overflow-x-auto rounded bg-black/50 p-2.5 font-mono text-[11px] text-emerald-300">
                    {JSON.stringify(action.execution_result, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
