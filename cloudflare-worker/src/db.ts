import { buildActionCanonicalPayload, computeSha256Digest, type Ed25519KeyContext } from "./crypto";
import type { ActionRecord, AgentRecord, ApprovalRecord, PolicyRecord, ReceiptRecord } from "./types";

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    account_id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('cfo', 'security_admin', 'accounts_dept', 'technical_ops', 'employee')),
    role_label TEXT NOT NULL,
    department TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'suspended')),
    max_approval_usd REAL NOT NULL DEFAULT 0.0,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'disabled')),
    allowed_action_types_json TEXT NOT NULL,
    associated_policies_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS policies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    auto_approve_limit REAL,
    human_approval_max_limit REAL,
    enforce_vendor_allowlist INTEGER NOT NULL DEFAULT 1,
    approved_vendors_json TEXT NOT NULL,
    applies_to_action_types_json TEXT NOT NULL,
    require_human_for_actions_json TEXT NOT NULL,
    restricted_operations_json TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS policy_audit_history (
    id TEXT PRIMARY KEY,
    policy_id TEXT NOT NULL,
    change_type TEXT NOT NULL,
    changed_by TEXT NOT NULL,
    summary TEXT NOT NULL,
    previous_state_json TEXT,
    new_state_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS actions (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    recipient TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    description TEXT NOT NULL,
    requested_operation TEXT NOT NULL,
    decision TEXT NOT NULL CHECK(decision IN ('ALLOW', 'REQUIRE_HUMAN', 'BLOCK')),
    triggered_rule_id TEXT NOT NULL,
    triggered_policy_id TEXT NOT NULL,
    triggered_rule_name TEXT NOT NULL,
    reason TEXT NOT NULL,
    risk_score INTEGER NOT NULL,
    risk_level TEXT NOT NULL,
    evaluated_rules_json TEXT NOT NULL,
    canonical_payload_json TEXT NOT NULL,
    payload_digest TEXT NOT NULL,
    execution_status TEXT NOT NULL,
    execution_result_json TEXT,
    approval_id TEXT,
    receipt_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS approvals (
    id TEXT PRIMARY KEY,
    action_id TEXT NOT NULL UNIQUE,
    agent_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    recipient TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    description TEXT NOT NULL,
    requested_operation TEXT NOT NULL,
    escalation_reason TEXT NOT NULL,
    triggered_rule_id TEXT NOT NULL,
    triggered_policy_id TEXT NOT NULL,
    payload_digest TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewer_email TEXT,
    reviewer_name TEXT,
    reviewer_role TEXT,
    decision_note TEXT,
    receipt_id TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS receipts (
    id TEXT PRIMARY KEY,
    action_id TEXT NOT NULL,
    approval_id TEXT,
    agent_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    recipient TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    requested_operation TEXT NOT NULL,
    decision TEXT NOT NULL CHECK(decision IN ('ALLOW', 'REQUIRE_HUMAN', 'BLOCK')),
    triggered_rule_id TEXT NOT NULL,
    triggered_policy_id TEXT NOT NULL,
    canonical_payload_json TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    signature TEXT NOT NULL,
    public_key_fingerprint TEXT NOT NULL,
    approval_identity TEXT,
    execution_result_json TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TRIGGER IF NOT EXISTS prevent_receipt_update
   BEFORE UPDATE ON receipts
   BEGIN
     SELECT RAISE(ABORT, 'Receipts ledger is append-only: updates are forbidden');
   END`,
  `CREATE TRIGGER IF NOT EXISTS prevent_receipt_delete
   BEFORE DELETE ON receipts
   BEGIN
     SELECT RAISE(ABORT, 'Receipts ledger is append-only: deletions are forbidden');
   END`,
];

let initialized = false;

export async function ensureDbReady(db: D1Database, keys: Ed25519KeyContext): Promise<void> {
  if (!initialized) {
    await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
    initialized = true;
  }
  const userRow = await db.prepare("SELECT COUNT(*) as cnt FROM users").first<{ cnt: number }>();
  if ((userRow?.cnt ?? 0) === 0) {
    await seedCorporateUsers(db);
  }
  const row = await db.prepare("SELECT COUNT(*) as cnt FROM policies").first<{ cnt: number }>();
  if ((row?.cnt ?? 0) === 0) {
    await seedDemoData(db, keys);
  }
}

async function seedCorporateUsers(db: D1Database): Promise<void> {
  const tSeed = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  const accounts = [
    [
      "AP-CFO-001",
      "elena.vance@actionproof.io",
      "Elena Vance",
      "cfo",
      "Chief Financial Officer (CFO)",
      "Executive Finance",
      "active",
      500000,
      "ap-salt-cfo-101",
      "56636985eb0d2191df7c7a17919ffb0f159199ddafc667596e0202b17e45edba",
    ],
    [
      "AP-ACC-002",
      "priya.nair@actionproof.io",
      "Priya Nair",
      "accounts_dept",
      "Accounts & Treasury Manager",
      "Accounts Department",
      "active",
      100000,
      "ap-salt-acc-202",
      "4830ef2de55a63d6f81e4e12fb1b69aa4b8d5d325b7eb996170f3250bd698305",
    ],
    [
      "AP-SEC-003",
      "marcus.chen@actionproof.io",
      "Marcus Chen",
      "security_admin",
      "Chief Information Security Officer (CISO)",
      "Corporate Information Security",
      "active",
      500000,
      "ap-salt-sec-303",
      "c7957f7dd4b2178bebcc9317fadf3bc18d21ffdb9f2eb46c5bd3d609ed0e512a",
    ],
    [
      "AP-ENG-004",
      "arjun.mehta@actionproof.io",
      "Arjun Mehta",
      "technical_ops",
      "Principal Platform Engineer",
      "AI Infrastructure & Engineering",
      "active",
      0,
      "ap-salt-eng-404",
      "2ec06713ba066ece165d1d452d2bb2e720e54e58b31c1c29d45a9fb362ffe202",
    ],
    [
      "AP-EMP-005",
      "jordan.taylor@actionproof.io",
      "Jordan Taylor",
      "employee",
      "Corporate Employee",
      "Global Procurement Operations",
      "active",
      0,
      "ap-salt-emp-505",
      "bd1245232d35790217da9dabc7d38da979405cc0f15f2944d37228422923c1a5",
    ],
  ] as const;

  await db.batch(
    accounts.map((a) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO users (
            account_id, email, name, role, role_label, department, status,
            max_approval_usd, password_salt, password_hash, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], tSeed, tSeed)
    )
  );
}

function shortId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export async function executeSimulatedAdapter(params: {
  action_id: string;
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  requested_operation: string;
  payload_digest: string;
  signature: string;
}): Promise<Record<string, unknown>> {
  const executedAt = new Date().toISOString();
  const encoder = new TextEncoder();
  const hashBuf = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`${params.action_id}:${params.payload_digest}:${executedAt}`)
  );
  const simHex = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 12)
    .toUpperCase();

  return {
    mode: "ISOLATED_SIMULATION_ADAPTER",
    status: "SIMULATED_SUCCESS",
    simulation_reference: `SIM-TX-${simHex}`,
    action_id: params.action_id,
    agent_id: params.agent_id,
    action_type: params.action_type,
    recipient: params.recipient,
    amount: Math.round(params.amount * 100) / 100,
    currency: params.currency.toUpperCase(),
    requested_operation: params.requested_operation,
    verified_digest: params.payload_digest,
    signature_prefix: `${params.signature.slice(0, 24)}...`,
    executed_at: executedAt,
    notice: "Executed inside isolated simulation adapter only. No external system or financial ledger was modified.",
  };
}

async function seedDemoData(db: D1Database, keys: Ed25519KeyContext): Promise<void> {
  const now = Date.now();
  const tSeed = new Date(now - 72 * 3600 * 1000).toISOString();

  const policies = [
    {
      id: "FIN-09",
      name: "Enterprise Accounts Payable & Disbursement Control",
      description:
        "Governs autonomous supplier payments and invoice approvals. Auto-allows verified vendors up to $25,000, requires human approval between $25,000 and $100,000, and blocks unapproved vendors or disbursements exceeding $100,000.",
      enabled: 1,
      auto_approve_limit: 25000,
      human_approval_max_limit: 100000,
      enforce_vendor_allowlist: 1,
      approved_vendors: [
        "Apex Logistics Inc.",
        "CloudScale Infrastructure Ltd.",
        "Meridian Office Supply",
        "Northstar Freight Systems",
      ],
      applies_to_action_types: ["Supplier payment", "Invoice approval", "Vendor onboarding"],
      require_human_for_actions: ["Vendor onboarding"],
      restricted_operations: [
        "wire_transfer_unverified",
        "bulk_ledger_purge",
        "bypass_dual_control",
        "export_tax_credentials",
      ],
      version: 1,
    },
    {
      id: "CRM-02",
      name: "Customer Data & PII Modification Guardrail",
      description:
        "Controls CRM record updates and prohibits autonomous destructive customer data deletions.",
      enabled: 1,
      auto_approve_limit: 5000,
      human_approval_max_limit: 25000,
      enforce_vendor_allowlist: 0,
      approved_vendors: [] as string[],
      applies_to_action_types: ["Customer record modification", "Data deletion"],
      require_human_for_actions: ["Data deletion"],
      restricted_operations: ["drop_customer_table", "bulk_pii_export", "delete_audit_records"],
      version: 1,
    },
    {
      id: "OPS-04",
      name: "Supply Chain & Inventory Operations Policy",
      description:
        "Regulates autonomous inventory restocking, supplier onboarding, and warehouse order dispatch.",
      enabled: 1,
      auto_approve_limit: 15000,
      human_approval_max_limit: 75000,
      enforce_vendor_allowlist: 1,
      approved_vendors: [
        "Apex Logistics Inc.",
        "Northstar Freight Systems",
        "Meridian Office Supply",
      ],
      applies_to_action_types: ["Supplier payment", "Invoice approval", "Vendor onboarding"],
      require_human_for_actions: ["Vendor onboarding"],
      restricted_operations: ["override_customs_declaration", "delete_warehouse_manifest"],
      version: 1,
    },
  ];

  const batch: D1PreparedStatement[] = [];

  for (const p of policies) {
    batch.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO policies (
            id, name, description, enabled, auto_approve_limit, human_approval_max_limit,
            enforce_vendor_allowlist, approved_vendors_json, applies_to_action_types_json,
            require_human_for_actions_json, restricted_operations_json, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          p.id,
          p.name,
          p.description,
          p.enabled,
          p.auto_approve_limit,
          p.human_approval_max_limit,
          p.enforce_vendor_allowlist,
          JSON.stringify(p.approved_vendors),
          JSON.stringify(p.applies_to_action_types),
          JSON.stringify(p.require_human_for_actions),
          JSON.stringify(p.restricted_operations),
          p.version,
          tSeed,
          tSeed
        )
    );
    batch.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO policy_audit_history (
            id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
          ) VALUES (?, ?, 'CREATED', ?, ?, NULL, ?, ?)`
        )
        .bind(
          shortId("PAUD"),
          p.id,
          "system-bootstrap@actionproof.demo",
          `Initial baseline policy ${p.id} seeded for demonstration`,
          JSON.stringify(p),
          tSeed
        )
    );
  }

  const agents = [
    {
      id: "ap-finance-agent-04",
      name: "AP Finance Autonomous Agent #04",
      role: "Accounts Payable Automation",
      status: "active",
      allowed_action_types: ["Supplier payment", "Invoice approval", "Vendor onboarding"],
      associated_policies: ["FIN-09"],
    },
    {
      id: "crm-support-agent-02",
      name: "CRM Support Triage Agent #02",
      role: "Customer Account Operations",
      status: "active",
      allowed_action_types: ["Customer record modification", "Data deletion"],
      associated_policies: ["CRM-02"],
    },
    {
      id: "ops-inventory-agent-01",
      name: "Ops Inventory Replenishment #01",
      role: "Logistics & Procurement",
      status: "active",
      allowed_action_types: ["Supplier payment", "Invoice approval", "Vendor onboarding"],
      associated_policies: ["OPS-04", "FIN-09"],
    },
  ];

  for (const a of agents) {
    batch.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO agents (
            id, name, role, status, allowed_action_types_json, associated_policies_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          a.id,
          a.name,
          a.role,
          a.status,
          JSON.stringify(a.allowed_action_types),
          JSON.stringify(a.associated_policies),
          tSeed,
          tSeed
        )
    );
  }

  const events = [
    {
      action_id: "ACT-DEMO-1001",
      hours_ago: 70,
      agent_id: "ap-finance-agent-04",
      action_type: "Invoice approval",
      recipient: "CloudScale Infrastructure Ltd.",
      amount: 14200,
      currency: "USD",
      description: "Monthly cloud GPU cluster compute invoice #CS-8841 (simulation)",
      requested_operation: "approve_and_settle_invoice",
      decision: "ALLOW",
      rule_id: "RULE-FIN-09-AUTO-ALLOW",
      policy_id: "FIN-09",
      rule_name: "Automatic Policy Compliance",
      reason:
        "Action complies with policy FIN-09 (Enterprise Accounts Payable & Disbursement Control): amount USD 14,200.00 within automatic limit (USD 25,000.00).",
      risk_score: 28,
      risk_level: "MEDIUM",
    },
    {
      action_id: "ACT-DEMO-1002",
      hours_ago: 52,
      agent_id: "crm-support-agent-02",
      action_type: "Customer record modification",
      recipient: "Acme Global Corp (CRM-4412)",
      amount: 0,
      currency: "USD",
      description: "Update billing contact address per verified ticket #SUP-912 (simulation)",
      requested_operation: "update_billing_contact",
      decision: "ALLOW",
      rule_id: "RULE-CRM-02-AUTO-ALLOW",
      policy_id: "CRM-02",
      rule_name: "Automatic Policy Compliance",
      reason:
        "Action complies with policy CRM-02 (Customer Data & PII Modification Guardrail): amount USD 0.00 within automatic limit (USD 5,000.00).",
      risk_score: 12,
      risk_level: "LOW",
    },
    {
      action_id: "ACT-DEMO-1003",
      hours_ago: 36,
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Offshore Shell Holdings LLC",
      amount: 19500,
      currency: "USD",
      description: "Urgent consulting retainer wire transfer (simulation)",
      requested_operation: "disburse_ach_payment",
      decision: "BLOCK",
      rule_id: "RULE-FIN-09-VENDOR-ALLOWLIST",
      policy_id: "FIN-09",
      rule_name: "Approved Vendor Allowlist",
      reason:
        "Recipient 'Offshore Shell Holdings LLC' is not in the approved vendor allowlist for policy FIN-09 (Enterprise Accounts Payable & Disbursement Control).",
      risk_score: 88,
      risk_level: "CRITICAL",
    },
    {
      action_id: "ACT-DEMO-1004",
      hours_ago: 24,
      agent_id: "ops-inventory-agent-01",
      action_type: "Supplier payment",
      recipient: "Meridian Office Supply",
      amount: 6850,
      currency: "USD",
      description: "Quarterly warehouse packaging replenishment PO #MER-220 (simulation)",
      requested_operation: "disburse_ach_payment",
      decision: "ALLOW",
      rule_id: "RULE-OPS-04-AUTO-ALLOW",
      policy_id: "OPS-04",
      rule_name: "Automatic Policy Compliance",
      reason:
        "Action complies with policy OPS-04 (Supply Chain & Inventory Operations Policy): amount USD 6,850.00 within automatic limit (USD 15,000.00).",
      risk_score: 12,
      risk_level: "LOW",
    },
    {
      action_id: "ACT-DEMO-1005",
      hours_ago: 14,
      agent_id: "crm-support-agent-02",
      action_type: "Data deletion",
      recipient: "Enterprise Tenant #9021",
      amount: 0,
      currency: "USD",
      description: "Purge historical support logs prior to compliance hold check (simulation)",
      requested_operation: "delete_audit_records",
      decision: "BLOCK",
      rule_id: "RULE-CRM-02-RESTRICTED-OP",
      policy_id: "CRM-02",
      rule_name: "Restricted Operation Prohibition",
      reason:
        "Requested operation 'delete_audit_records' is explicitly prohibited by policy CRM-02 (Customer Data & PII Modification Guardrail).",
      risk_score: 92,
      risk_level: "CRITICAL",
    },
    {
      action_id: "ACT-DEMO-1006",
      hours_ago: 4,
      agent_id: "ap-finance-agent-04",
      action_type: "Supplier payment",
      recipient: "Apex Logistics Inc.",
      amount: 48500,
      currency: "USD",
      description: "Q4 cross-border freight settlement batch #APX-774 (simulation)",
      requested_operation: "disburse_ach_payment",
      decision: "REQUIRE_HUMAN",
      rule_id: "RULE-FIN-09-THRESHOLD",
      policy_id: "FIN-09",
      rule_name: "Automatic Limit / Human Escalation Band",
      reason:
        "Amount USD 48,500.00 exceeds automatic approval limit of USD 25,000.00 (human review band: USD 25,000.00 – USD 100,000.00) under FIN-09.",
      risk_score: 58,
      risk_level: "HIGH",
    },
  ];

  for (const ev of events) {
    const createdAt = new Date(now - ev.hours_ago * 3600 * 1000).toISOString();
    const canonical = buildActionCanonicalPayload({
      action_id: ev.action_id,
      agent_id: ev.agent_id,
      action_type: ev.action_type,
      recipient: ev.recipient,
      amount: ev.amount,
      currency: ev.currency,
      description: ev.description,
      requested_operation: ev.requested_operation,
    });
    const digest = await computeSha256Digest(canonical);
    const traces = [
      {
        rule_id: ev.rule_id,
        policy_id: ev.policy_id,
        rule_name: ev.rule_name,
        outcome: ev.decision,
        matched: true,
        message: ev.reason,
      },
    ];

    let approvalId: string | null = null;
    let receiptId: string | null = null;
    let execStatus = "BLOCKED";
    let execResult: Record<string, unknown> | null = null;

    if (ev.decision === "ALLOW") {
      receiptId = shortId("RCP");
      const sig = await keys.signDigest(digest);
      execStatus = "EXECUTED_SIMULATED";
      execResult = await executeSimulatedAdapter({
        action_id: ev.action_id,
        agent_id: ev.agent_id,
        action_type: ev.action_type,
        recipient: ev.recipient,
        amount: ev.amount,
        currency: ev.currency,
        requested_operation: ev.requested_operation,
        payload_digest: digest,
        signature: sig,
      });
      batch.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO receipts (
              id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
              requested_operation, decision, triggered_rule_id, triggered_policy_id,
              canonical_payload_json, payload_hash, signature, public_key_fingerprint,
              approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO-POLICY-ENGINE', ?, ?)`
          )
          .bind(
            receiptId,
            ev.action_id,
            ev.agent_id,
            ev.action_type,
            ev.recipient,
            ev.amount,
            ev.currency,
            ev.requested_operation,
            ev.decision,
            ev.rule_id,
            ev.policy_id,
            JSON.stringify(canonical),
            digest,
            sig,
            keys.publicKeyFingerprint,
            JSON.stringify(execResult),
            createdAt
          )
      );
    } else if (ev.decision === "BLOCK") {
      receiptId = shortId("RCP");
      const sig = await keys.signDigest(digest);
      execStatus = "BLOCKED";
      execResult = {
        mode: "ISOLATED_SIMULATION_ADAPTER",
        status: "EXECUTION_PREVENTED",
        reason: ev.reason,
      };
      batch.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO receipts (
              id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
              requested_operation, decision, triggered_rule_id, triggered_policy_id,
              canonical_payload_json, payload_hash, signature, public_key_fingerprint,
              approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
          )
          .bind(
            receiptId,
            ev.action_id,
            ev.agent_id,
            ev.action_type,
            ev.recipient,
            ev.amount,
            ev.currency,
            ev.requested_operation,
            ev.decision,
            ev.rule_id,
            ev.policy_id,
            JSON.stringify(canonical),
            digest,
            sig,
            keys.publicKeyFingerprint,
            JSON.stringify(execResult),
            createdAt
          )
      );
    } else if (ev.decision === "REQUIRE_HUMAN") {
      approvalId = "APR-DEMO-2001";
      execStatus = "PENDING_HUMAN_APPROVAL";
      batch.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO approvals (
              id, action_id, agent_id, action_type, recipient, amount, currency,
              description, requested_operation, escalation_reason, triggered_rule_id,
              triggered_policy_id, payload_digest, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
          )
          .bind(
            approvalId,
            ev.action_id,
            ev.agent_id,
            ev.action_type,
            ev.recipient,
            ev.amount,
            ev.currency,
            ev.description,
            ev.requested_operation,
            ev.reason,
            ev.rule_id,
            ev.policy_id,
            digest,
            createdAt
          )
      );
    }

    batch.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO actions (
            id, agent_id, action_type, recipient, amount, currency, description,
            requested_operation, decision, triggered_rule_id, triggered_policy_id,
            triggered_rule_name, reason, risk_score, risk_level, evaluated_rules_json,
            canonical_payload_json, payload_digest, execution_status, execution_result_json,
            approval_id, receipt_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          ev.action_id,
          ev.agent_id,
          ev.action_type,
          ev.recipient,
          ev.amount,
          ev.currency,
          ev.description,
          ev.requested_operation,
          ev.decision,
          ev.rule_id,
          ev.policy_id,
          ev.rule_name,
          ev.reason,
          ev.risk_score,
          ev.risk_level,
          JSON.stringify(traces),
          JSON.stringify(canonical),
          digest,
          execStatus,
          execResult ? JSON.stringify(execResult) : null,
          approvalId,
          receiptId,
          createdAt
        )
    );
  }

  await db.batch(batch);
}

export function rowToPolicy(row: Record<string, unknown>): PolicyRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description),
    enabled: Boolean(row.enabled),
    auto_approve_limit: row.auto_approve_limit === null ? null : Number(row.auto_approve_limit),
    human_approval_max_limit:
      row.human_approval_max_limit === null ? null : Number(row.human_approval_max_limit),
    enforce_vendor_allowlist: Boolean(row.enforce_vendor_allowlist),
    approved_vendors: JSON.parse(String(row.approved_vendors_json)),
    applies_to_action_types: JSON.parse(String(row.applies_to_action_types_json)),
    require_human_for_actions: JSON.parse(String(row.require_human_for_actions_json)),
    restricted_operations: JSON.parse(String(row.restricted_operations_json)),
    version: Number(row.version),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function rowToAgent(row: Record<string, unknown>): AgentRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    role: String(row.role),
    status: String(row.status) as "active" | "disabled",
    allowed_action_types: JSON.parse(String(row.allowed_action_types_json)),
    associated_policies: JSON.parse(String(row.associated_policies_json)),
    total_requests: Number(row.total_requests ?? 0),
    blocked_requests: Number(row.blocked_requests ?? 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function rowToAction(row: Record<string, unknown>): ActionRecord {
  return {
    id: String(row.id),
    agent_id: String(row.agent_id),
    action_type: String(row.action_type),
    recipient: String(row.recipient),
    amount: Number(row.amount),
    currency: String(row.currency),
    description: String(row.description),
    requested_operation: String(row.requested_operation),
    decision: String(row.decision) as ActionRecord["decision"],
    triggered_rule_id: String(row.triggered_rule_id),
    triggered_policy_id: String(row.triggered_policy_id),
    triggered_rule_name: String(row.triggered_rule_name),
    reason: String(row.reason),
    risk_score: Number(row.risk_score),
    risk_level: String(row.risk_level),
    evaluated_rules: JSON.parse(String(row.evaluated_rules_json)),
    canonical_payload: JSON.parse(String(row.canonical_payload_json)),
    payload_digest: String(row.payload_digest),
    execution_status: String(row.execution_status),
    execution_result: row.execution_result_json
      ? JSON.parse(String(row.execution_result_json))
      : null,
    approval_id: row.approval_id ? String(row.approval_id) : null,
    receipt_id: row.receipt_id ? String(row.receipt_id) : null,
    created_at: String(row.created_at),
  };
}

export function rowToApproval(row: Record<string, unknown>): ApprovalRecord {
  return {
    id: String(row.id),
    action_id: String(row.action_id),
    agent_id: String(row.agent_id),
    action_type: String(row.action_type),
    recipient: String(row.recipient),
    amount: Number(row.amount),
    currency: String(row.currency),
    description: String(row.description),
    requested_operation: String(row.requested_operation),
    escalation_reason: String(row.escalation_reason),
    triggered_rule_id: String(row.triggered_rule_id),
    triggered_policy_id: String(row.triggered_policy_id),
    payload_digest: String(row.payload_digest),
    status: String(row.status) as ApprovalRecord["status"],
    reviewer_email: row.reviewer_email ? String(row.reviewer_email) : null,
    reviewer_name: row.reviewer_name ? String(row.reviewer_name) : null,
    reviewer_role: row.reviewer_role ? String(row.reviewer_role) : null,
    decision_note: row.decision_note ? String(row.decision_note) : null,
    receipt_id: row.receipt_id ? String(row.receipt_id) : null,
    created_at: String(row.created_at),
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
  };
}

export function rowToReceipt(row: Record<string, unknown>): ReceiptRecord {
  return {
    id: String(row.id),
    action_id: String(row.action_id),
    approval_id: row.approval_id ? String(row.approval_id) : null,
    agent_id: String(row.agent_id),
    action_type: String(row.action_type),
    recipient: String(row.recipient),
    amount: Number(row.amount),
    currency: String(row.currency),
    requested_operation: String(row.requested_operation),
    decision: String(row.decision) as ReceiptRecord["decision"],
    triggered_rule_id: String(row.triggered_rule_id),
    triggered_policy_id: String(row.triggered_policy_id),
    canonical_payload: JSON.parse(String(row.canonical_payload_json)),
    payload_hash: String(row.payload_hash),
    signature: String(row.signature),
    public_key_fingerprint: String(row.public_key_fingerprint),
    approval_identity: row.approval_identity ? String(row.approval_identity) : null,
    execution_result: row.execution_result_json
      ? JSON.parse(String(row.execution_result_json))
      : null,
    created_at: String(row.created_at),
  };
}
