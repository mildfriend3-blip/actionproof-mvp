import { useEffect, useMemo, useState } from "react";
import {
  FileKey2,
  ShieldCheck,
  ShieldAlert,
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
import { Badge } from "@/components/ui/badge";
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
        title: res.verified ? "Cryptographic Verification PASSED" : "TAMPERING DETECTED",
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
      {/* Append-only & MVP honesty banner + Ed25519 Public Key */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-violet-500/25 bg-violet-950/15 p-4 flex items-start gap-3">
          <FileKey2 className="h-5 w-5 text-violet-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-semibold text-white">
              Tamper-Evident Cryptographic Receipt Ledger (SHA-256 + Ed25519)
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Every authorized, rejected, or blocked decision generates a canonical SHA-256 payload digest signed by the backend&apos;s Ed25519 private key. Append-only semantics are enforced at the application and SQLite trigger level for this MVP prototype (local SQLite is not production-grade immutable WORM storage).
            </p>
          </div>
        </div>

        <Card className="lg:col-span-5">
          <CardContent className="p-4 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-zinc-200">
                <KeyRound className="h-4 w-4 text-violet-400" />
                Ed25519 Public Verification Key
              </div>
              <button
                type="button"
                onClick={() => setShowPem((v) => !v)}
                className="text-[11px] text-violet-300 hover:underline cursor-pointer"
              >
                {showPem ? "Hide PEM" : "Show PEM"}
              </button>
            </div>
            <div className="text-zinc-400">
              Fingerprint:{" "}
              <code className="text-violet-300">{publicKey?.fingerprint || "loading..."}</code>{" "}
              • Private key never leaves backend
            </div>
            {showPem && publicKey && (
              <pre className="rounded bg-black/60 p-2 font-mono text-[10px] text-zinc-300 overflow-x-auto">
                {publicKey.public_key_pem}
              </pre>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Interactive Verification Lab */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-violet-400" />
                Receipt Integrity & Tamper Detection Verifier (Scenario 5)
              </CardTitle>
              <CardDescription>
                Select any receipt below, inspect or modify its canonical JSON payload, and verify SHA-256 digest binding + Ed25519 signature
              </CardDescription>
            </div>
            {selected && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="destructive" onClick={simulateTamperScenario5} disabled={verifying}>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Simulate Scenario 5 (Tamper Payload)
                </Button>
                <Button size="sm" variant="secondary" onClick={restoreOriginal} disabled={verifying}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore & Verify Authentic
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {!selected ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              Select a receipt from the ledger table below to verify its signature.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-6 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-300">
                    Editable Payload JSON ({selected.id})
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    Action {selected.action_id}
                  </span>
                </div>
                <Textarea
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  rows={10}
                  className="font-mono text-xs leading-relaxed"
                />
                <Button onClick={() => runVerify()} disabled={verifying} className="w-full">
                  <ShieldCheck className="h-4 w-4" />
                  {verifying ? "Verifying SHA-256 & Ed25519..." : "Verify Signature & Payload Integrity"}
                </Button>
              </div>

              <div className="lg:col-span-6 space-y-3 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-[#090910] p-3 space-y-2">
                  <div>
                    <div className="text-[10px] uppercase text-zinc-500">Stored SHA-256 Digest</div>
                    <div className="font-mono text-[11px] text-violet-300 break-all">
                      {selected.payload_hash}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-zinc-500">Ed25519 Signature (Base64)</div>
                    <div className="font-mono text-[11px] text-zinc-300 break-all">
                      {selected.signature}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-zinc-400">
                    <span>
                      Approval Identity:{" "}
                      <strong className="text-zinc-200">
                        {selected.approval_identity || "N/A (Blocked)"}
                      </strong>
                    </span>
                  </div>
                </div>

                {verifyResult && (
                  <div
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      verifyResult.verified
                        ? "border-emerald-500/35 bg-emerald-950/15"
                        : "border-rose-500/40 bg-rose-950/20"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {verifyResult.verified ? (
                        <>
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                          <span className="text-emerald-300">VERIFICATION SUCCEEDED</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-5 w-5 text-rose-400" />
                          <span className="text-rose-300">VERIFICATION FAILED — TAMPERING DETECTED</span>
                        </>
                      )}
                    </div>
                    <p className="text-zinc-200 leading-relaxed">{verifyResult.message}</p>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Badge variant={verifyResult.payload_integrity_valid ? "success" : "destructive"}>
                        SHA-256 Match: {verifyResult.payload_integrity_valid ? "VALID" : "MISMATCH"}
                      </Badge>
                      <Badge variant={verifyResult.signature_valid ? "success" : "destructive"}>
                        Ed25519 Sig: {verifyResult.signature_valid ? "AUTHENTIC" : "INVALID"}
                      </Badge>
                    </div>
                    <div className="space-y-1 pt-1 font-mono text-[10px]">
                      <div className="text-zinc-400 break-all">
                        Expected: <span className="text-zinc-200">{verifyResult.stored_hash}</span>
                      </div>
                      <div className="text-zinc-400 break-all">
                        Computed:{" "}
                        <span
                          className={
                            verifyResult.payload_integrity_valid ? "text-emerald-300" : "text-rose-300"
                          }
                        >
                          {verifyResult.computed_hash}
                        </span>
                      </div>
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
            <CardTitle>Append-Only Audit Receipt Ledger ({filtered.length})</CardTitle>
            <CardDescription>Click any receipt row to load it into the cryptographic verifier above</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search receipt, hash, agent..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            {(["ALL", "ALLOW", "REQUIRE_HUMAN", "BLOCK"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setDecisionFilter(f)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  decisionFilter === f
                    ? "bg-violet-600/30 text-violet-200 border border-violet-500/40"
                    : "bg-zinc-900 text-zinc-400 border border-zinc-800"
                }`}
              >
                {f === "REQUIRE_HUMAN" ? "HUMAN" : f}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              <ShieldAlert className="mx-auto mb-2 h-6 w-6 text-zinc-600" />
              No cryptographic receipts match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                    <th className="py-2.5 pr-4">Receipt ID</th>
                    <th className="py-2.5 pr-4">Agent & Action</th>
                    <th className="py-2.5 pr-4">Decision</th>
                    <th className="py-2.5 pr-4">Payload Hash (SHA-256)</th>
                    <th className="py-2.5 pr-4">Ed25519 Signature</th>
                    <th className="py-2.5 pr-4">Approval Identity</th>
                    <th className="py-2.5 pr-4">Execution Result</th>
                    <th className="py-2.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {filtered.map((r) => {
                    const isSelected = selected?.id === r.id;
                    const execStatus =
                      r.execution_result && typeof r.execution_result.status === "string"
                        ? r.execution_result.status
                        : "RECORDED";
                    return (
                      <tr
                        key={r.id}
                        onClick={() => selectReceipt(r)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-violet-950/25" : "hover:bg-zinc-900/60"
                        }`}
                      >
                        <td className="py-3 pr-4 font-mono font-semibold text-violet-300">{r.id}</td>
                        <td className="py-3 pr-4">
                          <div className="font-mono text-zinc-200">{r.agent_id}</div>
                          <div className="text-[11px] text-zinc-500">
                            {r.action_type} • {r.recipient} ({formatCurrency(r.amount, r.currency)})
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <DecisionBadge decision={r.decision} />
                        </td>
                        <td className="py-3 pr-4 font-mono text-[11px] text-zinc-400">
                          {shortHash(r.payload_hash, 10)}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[11px] text-zinc-400">
                          {shortHash(r.signature, 10)}
                        </td>
                        <td className="py-3 pr-4 text-[11px] text-zinc-300 max-w-[190px] truncate">
                          {r.approval_identity || "—"}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[11px] text-emerald-300">
                          {execStatus}
                        </td>
                        <td className="py-3 text-zinc-400 whitespace-nowrap">
                          {formatTimestamp(r.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
