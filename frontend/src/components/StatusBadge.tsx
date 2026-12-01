import { Badge } from "@/components/ui/badge";
import type { ApprovalStatus, DecisionType } from "@/lib/api";

export function DecisionBadge({ decision }: { decision: DecisionType }) {
  if (decision === "ALLOW") {
    return (
      <Badge variant="success">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Allow
      </Badge>
    );
  }
  if (decision === "REQUIRE_HUMAN") {
    return (
      <Badge variant="warning">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Human Review
      </Badge>
    );
  }
  return (
    <Badge variant="destructive">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
      Block
    </Badge>
  );
}

export function ApprovalStatusBadge({ status }: { status: ApprovalStatus }) {
  if (status === "APPROVED") {
    return (
      <Badge variant="success">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Approved
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge variant="destructive">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
        Rejected
      </Badge>
    );
  }
  return (
    <Badge variant="warning">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
      Pending
    </Badge>
  );
}

export function RiskBadge({ level }: { level: string }) {
  const norm = level.toUpperCase();
  if (norm === "CRITICAL") return <Badge variant="destructive">Critical</Badge>;
  if (norm === "HIGH") return <Badge variant="warning">High</Badge>;
  if (norm === "MEDIUM") return <Badge variant="default">Medium</Badge>;
  return <Badge variant="secondary">Low</Badge>;
}
