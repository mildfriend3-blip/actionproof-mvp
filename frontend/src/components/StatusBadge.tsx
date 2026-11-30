import { CheckCircle2, ShieldAlert, ShieldBan, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ApprovalStatus, DecisionType } from "@/lib/api";

export function DecisionBadge({ decision }: { decision: DecisionType }) {
  if (decision === "ALLOW") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        ALLOW
      </Badge>
    );
  }
  if (decision === "REQUIRE_HUMAN") {
    return (
      <Badge variant="warning">
        <ShieldAlert className="h-3 w-3" />
        REQUIRE HUMAN
      </Badge>
    );
  }
  return (
    <Badge variant="destructive">
      <ShieldBan className="h-3 w-3" />
      BLOCK
    </Badge>
  );
}

export function ApprovalStatusBadge({ status }: { status: ApprovalStatus }) {
  if (status === "APPROVED") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        APPROVED
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge variant="destructive">
        <ShieldBan className="h-3 w-3" />
        REJECTED
      </Badge>
    );
  }
  return (
    <Badge variant="warning">
      <Clock className="h-3 w-3" />
      PENDING
    </Badge>
  );
}

export function RiskBadge({ level }: { level: string }) {
  const norm = level.toUpperCase();
  if (norm === "CRITICAL") return <Badge variant="destructive">CRITICAL</Badge>;
  if (norm === "HIGH") return <Badge variant="warning">HIGH</Badge>;
  if (norm === "MEDIUM") return <Badge variant="default">MEDIUM</Badge>;
  return <Badge variant="secondary">LOW</Badge>;
}
