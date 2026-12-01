import { useEffect, useMemo, useState } from "react";
import {
  ShieldCheck,
  Search,
  KeyRound,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { DecisionBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type PublicKeyInfo,
  type ReceiptRecord,
  type ReceiptVerifyResponse,
} from "@/lib/api";
import { formatCurrency, formatTimestamp, shortHash } from "@/lib/utils";

interface ReceiptsPageProps {
  receipts: ReceiptRecord[];
  publicKey: PublicKeyInfo | null;
}

export function ReceiptsPage({ receipts, publicKey }: ReceiptsPageProps) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [decisionFilter, setDecisionFilter] = useState("ALL");
  const [selected, setSelected] = useState<ReceiptRecord | null>(receipts[0] || null);
  const [payloadText, setPayloadText] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<ReceiptVerifyResponse | null>(null);
  const [showPem, setShowPem] = useState(false);

  useEffect(() => {
    if (!selected && receipts.length > 0) {
      setSelected(receipts[0]);
      setPayloadText(JSON.stringify(receipts[0].canonical_payload, null, 2));
    }
  }, [receipts, selected]);

  const selectReceipt = (r: ReceiptRecord) => {
    setSelected(r);
    setPayloadText(JSON.stringify(r.canonical_payload, null, 2));
    setVerifyResult(null);
  };

  const filtered = useMemo(() => {
    return receipts.filter((r) => {
      if (decisionFilter !== "ALL" && r.decision !== decisionFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        r.id.toLowerCase().includes(q) ||
        r.action_id.toLowerCase().includes(q) ||
        r.agent_id.toLowerCase().includes(q) ||
        r.recipient.toLowerCase().includes(q) ||
        r.payload_hash.toLowerCase().includes(q)
      );
    });
  }, [receipts, decisionFilter, search]);

  const runVerify = async (overridePayload?: Record<string, unknown>) => {
    if (!selected) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = overridePayload ?? JSON.parse(payloadText);
    } catch {
      toast({
        title: "Invalid JSON payload",
        description: "Fix JSON syntax before running cryptographic verification.",
        variant: "error",
      });
      return;
    }

    setVerifying(true);
    try {
      const res = await api.verifyReceipt(selected.id, parsed);
      setVerifyResult(res);
      toast({
        title: res.verified ? "Verification Passed" : "Tampering Detected",
        description: res.message,
        variant: res.verified ? "success" : "error",
      });
    } catch (err) {
      toast({
        title: "Verification request failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "error",
      });
    } finally {
      setVerifying(false);
    }
  };

  const simulateTamperScenario5 = async () => {
    if (!selected) return;
    const tampered = {
      ...selected.canonical_payload,
      amount: Number(selected.canonical_payload.amount || 0) + 50000,
      recipient: "Tampered Beneficiary Corp",
    };
    setPayloadText(JSON.stringify(tampered, null, 2));
    await runVerify(tampered);
  };

  const restoreOriginal = async () => {
    if (!selected) return;
    setPayloadText(JSON.stringify(selected.canonical_payload, null, 2));
    await runVerify(selected.canonical_payload);
  };

  return (
    <div className="space-y-6">
      {/* Receipt Verifier */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Cryptographic Integrity Verifier</CardTitle>
              <CardDescription>
                Ed25519 Key <code className="text-zinc-300">{publicKey?.fingerprint || "..."}</code> • Append-only MVP ledger (SQLite triggers; not WORM storage)
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {publicKey && (
                <Button size="sm" variant="ghost" onClick={() => setShowPem((v) => !v)}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {showPem ? "Hide Public Key" : "Public Key"}
                </Button>
              )}
              {selected && (
                <>
                  <Button size="sm" variant="destructive" onClick={simulateTamperScenario5} disabled={verifying}>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Simulate Tamper (Scenario 5)
                  </Button>
                  <Button size="sm" variant="secondary" onClick={restoreOriginal} disabled={verifying}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore &amp; Verify
                  </Button>
                </>
              )}
            </div>
          </div>
          {showPem && publicKey && (
            <pre className="mt-3 rounded-xl border border-white/[0.06] bg-[#08080b] p-3 font-mono text-[11px] text-zinc-400 overflow-x-auto">
              {publicKey.public_key_pem}
            </pre>
          )}
        </CardHeader>

        <CardContent>
          {!selected ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              Select a receipt from the ledger below.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Canonical Payload ({selected.id})</span>
                  <span className="font-mono text-zinc-500">{selected.action_id}</span>
                </div>
                <Textarea
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  rows={9}
                  className="font-mono text-xs leading-relaxed"
                />
                <Button onClick={() => runVerify()} disabled={verifying} className="w-full">
                  <ShieldCheck className="h-4 w-4" />
                  {verifying ? "Verifying..." : "Verify SHA-256 & Ed25519 Signature"}
                </Button>
              </div>

              <div className="lg:col-span-6 space-y-3 text-xs">
                <div className="rounded-xl border border-white/[0.06] bg-[#08080b] p-4 space-y-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">SHA-256 Digest</div>
                    <div className="mt-1 font-mono text-[11px] text-zinc-200 break-all">
                      {selected.payload_hash}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">Ed25519 Signature</div>
                    <div className="mt-1 font-mono text-[11px] text-zinc-400 break-all">
                      {selected.signature}
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Approval Identity:{" "}
                    <span className="text-zinc-200">{selected.approval_identity || "N/A (Blocked)"}</span>
                  </div>
                </div>

                {verifyResult && (
                  <div
                    className={`rounded-xl border p-4 space-y-2 ${
                      verifyResult.verified
                        ? "border-emerald-500/25 bg-emerald-500/[0.06]"
                        : "border-rose-500/30 bg-rose-500/[0.06]"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      {verifyResult.verified ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          <span className="text-emerald-300">Authentic &amp; Unmodified</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-rose-400" />
                          <span className="text-rose-300">Tampering Detected</span>
                        </>
                      )}
                    </div>
                    <p className="text-zinc-300 leading-relaxed">{verifyResult.message}</p>
                    <div className="pt-1 font-mono text-[10px] text-zinc-400 space-y-0.5 break-all">
                      <div>Stored:   {verifyResult.stored_hash}</div>
                      <div>Computed: {verifyResult.computed_hash}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Ledger Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Audit Receipt Ledger ({filtered.length})</CardTitle>
            <CardDescription>Click any receipt to load it into the verifier</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search receipts..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            {(["ALL", "ALLOW", "REQUIRE_HUMAN", "BLOCK"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setDecisionFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  decisionFilter === f
                    ? "bg-white/[0.1] text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {f === "REQUIRE_HUMAN" ? "Human" : f === "ALL" ? "All" : f === "ALLOW" ? "Allow" : "Block"}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-500">
                  <th className="py-3 pr-4">Receipt</th>
                  <th className="py-3 pr-4">Action</th>
                  <th className="py-3 pr-4">Decision</th>
                  <th className="py-3 pr-4">SHA-256</th>
                  <th className="py-3 pr-4">Signature</th>
                  <th className="py-3 pr-4">Authority</th>
                  <th className="py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filtered.map((r) => {
                  const isSelected = selected?.id === r.id;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => selectReceipt(r)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-white/[0.05]" : "hover:bg-white/[0.025]"
                      }`}
                    >
                      <td className="py-3.5 pr-4 font-mono text-zinc-200">{r.id}</td>
                      <td className="py-3.5 pr-4">
                        <div className="text-zinc-200">{r.recipient}</div>
                        <div className="text-[11px] text-zinc-500">
                          {r.agent_id} • {formatCurrency(r.amount, r.currency)}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4">
                        <DecisionBadge decision={r.decision} />
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-[11px] text-zinc-500">
                        {shortHash(r.payload_hash, 8)}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-[11px] text-zinc-500">
                        {shortHash(r.signature, 8)}
                      </td>
                      <td className="py-3.5 pr-4 text-[11px] text-zinc-400 max-w-[180px] truncate">
                        {r.approval_identity || "—"}
                      </td>
                      <td className="py-3.5 text-right text-zinc-500 whitespace-nowrap">
                        {formatTimestamp(r.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
