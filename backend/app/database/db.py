"""SQLite database initialization, schema, and deterministic demo seeding."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
import uuid

from app.config import DB_PATH
from app.crypto.signing import (
    Ed25519KeyManager,
    build_action_canonical_payload,
    compute_sha256_digest,
)
from app.execution.adapter import execute_simulated_action


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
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
);

CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'disabled')),
    allowed_action_types_json TEXT NOT NULL,
    associated_policies_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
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
);

CREATE TABLE IF NOT EXISTS policy_audit_history (
    id TEXT PRIMARY KEY,
    policy_id TEXT NOT NULL,
    change_type TEXT NOT NULL,
    changed_by TEXT NOT NULL,
    summary TEXT NOT NULL,
    previous_state_json TEXT,
    new_state_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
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
);

CREATE TABLE IF NOT EXISTS approvals (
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
);

CREATE TABLE IF NOT EXISTS receipts (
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
);

-- Enforce append-only semantics on cryptographic receipts at the database layer
CREATE TRIGGER IF NOT EXISTS prevent_receipt_update
BEFORE UPDATE ON receipts
BEGIN
    SELECT RAISE(ABORT, 'Receipts ledger is append-only: updates are forbidden');
END;

CREATE TRIGGER IF NOT EXISTS prevent_receipt_delete
BEFORE DELETE ON receipts
BEGIN
    SELECT RAISE(ABORT, 'Receipts ledger is append-only: deletions are forbidden');
END;
"""


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(db_path: Path = DB_PATH, key_manager: Ed25519KeyManager | None = None) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
        _seed_if_empty(conn, key_manager or Ed25519KeyManager())
    finally:
        conn.close()


def _seed_if_empty(conn: sqlite3.Connection, key_manager: Ed25519KeyManager) -> None:
    now = datetime.now(timezone.utc)
    t_seed = (now - timedelta(days=3)).isoformat()

    existing_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if existing_users == 0:
        corporate_accounts = [
            (
                "AP-CFO-001",
                "elena.vance@actionproof.io",
                "Elena Vance",
                "cfo",
                "Chief Financial Officer (CFO)",
                "Executive Finance",
                "active",
                500000.0,
                "ap-salt-cfo-101",
                "56636985eb0d2191df7c7a17919ffb0f159199ddafc667596e0202b17e45edba",
            ),
            (
                "AP-ACC-002",
                "priya.nair@actionproof.io",
                "Priya Nair",
                "accounts_dept",
                "Accounts & Treasury Manager",
                "Accounts Department",
                "active",
                100000.0,
                "ap-salt-acc-202",
                "4830ef2de55a63d6f81e4e12fb1b69aa4b8d5d325b7eb996170f3250bd698305",
            ),
            (
                "AP-SEC-003",
                "marcus.chen@actionproof.io",
                "Marcus Chen",
                "security_admin",
                "Chief Information Security Officer (CISO)",
                "Corporate Information Security",
                "active",
                500000.0,
                "ap-salt-sec-303",
                "c7957f7dd4b2178bebcc9317fadf3bc18d21ffdb9f2eb46c5bd3d609ed0e512a",
            ),
            (
                "AP-ENG-004",
                "arjun.mehta@actionproof.io",
                "Arjun Mehta",
                "technical_ops",
                "Principal Platform Engineer",
                "AI Infrastructure & Engineering",
                "active",
                0.0,
                "ap-salt-eng-404",
                "2ec06713ba066ece165d1d452d2bb2e720e54e58b31c1c29d45a9fb362ffe202",
            ),
            (
                "AP-EMP-005",
                "jordan.taylor@actionproof.io",
                "Jordan Taylor",
                "employee",
                "Corporate Employee",
                "Global Procurement Operations",
                "active",
                0.0,
                "ap-salt-emp-505",
                "bd1245232d35790217da9dabc7d38da979405cc0f15f2944d37228422923c1a5",
            ),
        ]
        for acct in corporate_accounts:
            conn.execute(
                """
                INSERT INTO users (
                    account_id, email, name, role, role_label, department, status,
                    max_approval_usd, password_salt, password_hash, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (*acct, t_seed, t_seed),
            )
        conn.commit()

    existing_policies = conn.execute("SELECT COUNT(*) FROM policies").fetchone()[0]
    if existing_policies > 0:
        return

    # 1. Seed Policies
    policies = [
        {
            "id": "FIN-09",
            "name": "Enterprise Accounts Payable & Disbursement Control",
            "description": (
                "Governs autonomous supplier payments and invoice approvals. Auto-allows verified vendors up to "
                "$25,000, requires human approval between $25,000 and $100,000, and blocks unapproved vendors "
                "or disbursements exceeding $100,000."
            ),
            "enabled": 1,
            "auto_approve_limit": 25000.0,
            "human_approval_max_limit": 100000.0,
            "enforce_vendor_allowlist": 1,
            "approved_vendors": [
                "Apex Logistics Inc.",
                "CloudScale Infrastructure Ltd.",
                "Meridian Office Supply",
                "Northstar Freight Systems",
            ],
            "applies_to_action_types": [
                "Supplier payment",
                "Invoice approval",
                "Vendor onboarding",
            ],
            "require_human_for_actions": ["Vendor onboarding"],
            "restricted_operations": [
                "wire_transfer_unverified",
                "bulk_ledger_purge",
                "bypass_dual_control",
                "export_tax_credentials",
            ],
            "version": 1,
        },
        {
            "id": "CRM-02",
            "name": "Customer Data & PII Modification Guardrail",
            "description": (
                "Controls CRM record updates and prohibits autonomous destructive customer data deletions."
            ),
            "enabled": 1,
            "auto_approve_limit": 5000.0,
            "human_approval_max_limit": 25000.0,
            "enforce_vendor_allowlist": 0,
            "approved_vendors": [],
            "applies_to_action_types": [
                "Customer record modification",
                "Data deletion",
            ],
            "require_human_for_actions": ["Data deletion"],
            "restricted_operations": [
                "drop_customer_table",
                "bulk_pii_export",
                "delete_audit_records",
            ],
            "version": 1,
        },
        {
            "id": "OPS-04",
            "name": "Supply Chain & Inventory Operations Policy",
            "description": (
                "Regulates autonomous inventory restocking, supplier onboarding, and warehouse order dispatch."
            ),
            "enabled": 1,
            "auto_approve_limit": 15000.0,
            "human_approval_max_limit": 75000.0,
            "enforce_vendor_allowlist": 1,
            "approved_vendors": [
                "Apex Logistics Inc.",
                "Northstar Freight Systems",
                "Meridian Office Supply",
            ],
            "applies_to_action_types": [
                "Supplier payment",
                "Invoice approval",
                "Vendor onboarding",
            ],
            "require_human_for_actions": ["Vendor onboarding"],
            "restricted_operations": [
                "override_customs_declaration",
                "delete_warehouse_manifest",
            ],
            "version": 1,
        },
    ]

    for p in policies:
        conn.execute(
            """
            INSERT INTO policies (
                id, name, description, enabled, auto_approve_limit, human_approval_max_limit,
                enforce_vendor_allowlist, approved_vendors_json, applies_to_action_types_json,
                require_human_for_actions_json, restricted_operations_json, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                p["id"],
                p["name"],
                p["description"],
                p["enabled"],
                p["auto_approve_limit"],
                p["human_approval_max_limit"],
                p["enforce_vendor_allowlist"],
                json.dumps(p["approved_vendors"]),
                json.dumps(p["applies_to_action_types"]),
                json.dumps(p["require_human_for_actions"]),
                json.dumps(p["restricted_operations"]),
                p["version"],
                t_seed,
                t_seed,
            ),
        )
        conn.execute(
            """
            INSERT INTO policy_audit_history (
                id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"PAUD-{uuid.uuid4().hex[:8].upper()}",
                p["id"],
                "CREATED",
                "system-bootstrap@actionproof.demo",
                f"Initial baseline policy {p['id']} seeded for demonstration",
                None,
                json.dumps(p),
                t_seed,
            ),
        )

    # 2. Seed Agents
    agents = [
        {
            "id": "ap-finance-agent-04",
            "name": "AP Finance Autonomous Agent #04",
            "role": "Accounts Payable Automation",
            "status": "active",
            "allowed_action_types": ["Supplier payment", "Invoice approval", "Vendor onboarding"],
            "associated_policies": ["FIN-09"],
        },
        {
            "id": "crm-support-agent-02",
            "name": "CRM Support Triage Agent #02",
            "role": "Customer Account Operations",
            "status": "active",
            "allowed_action_types": ["Customer record modification", "Data deletion"],
            "associated_policies": ["CRM-02"],
        },
        {
            "id": "ops-inventory-agent-01",
            "name": "Ops Inventory Replenishment #01",
            "role": "Logistics & Procurement",
            "status": "active",
            "allowed_action_types": ["Supplier payment", "Invoice approval", "Vendor onboarding"],
            "associated_policies": ["OPS-04", "FIN-09"],
        },
    ]

    for a in agents:
        conn.execute(
            """
            INSERT INTO agents (
                id, name, role, status, allowed_action_types_json, associated_policies_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                a["id"],
                a["name"],
                a["role"],
                a["status"],
                json.dumps(a["allowed_action_types"]),
                json.dumps(a["associated_policies"]),
                t_seed,
                t_seed,
            ),
        )

    # 3. Seed realistic baseline historical events across recent days so charts & audit trail are populated
    #    while leaving a pending approval in the queue for live demonstration.
    seeded_events = [
        {
            "action_id": "ACT-DEMO-1001",
            "hours_ago": 70,
            "agent_id": "ap-finance-agent-04",
            "action_type": "Invoice approval",
            "recipient": "CloudScale Infrastructure Ltd.",
            "amount": 14200.00,
            "currency": "USD",
            "description": "Monthly cloud GPU cluster compute invoice #CS-8841",
            "requested_operation": "approve_and_settle_invoice",
            "decision": "ALLOW",
            "rule_id": "RULE-FIN-09-AUTO-ALLOW",
            "policy_id": "FIN-09",
            "rule_name": "Automatic Policy Compliance",
            "reason": "Action complies with policy FIN-09 (Enterprise Accounts Payable & Disbursement Control): amount USD 14,200.00 within automatic limit (USD 25,000.00).",
            "risk_score": 28,
            "risk_level": "MEDIUM",
        },
        {
            "action_id": "ACT-DEMO-1002",
            "hours_ago": 52,
            "agent_id": "crm-support-agent-02",
            "action_type": "Customer record modification",
            "recipient": "Acme Global Corp (CRM-4412)",
            "amount": 0.00,
            "currency": "USD",
            "description": "Update billing contact address per verified ticket #SUP-912",
            "requested_operation": "update_billing_contact",
            "decision": "ALLOW",
            "rule_id": "RULE-CRM-02-AUTO-ALLOW",
            "policy_id": "CRM-02",
            "rule_name": "Automatic Policy Compliance",
            "reason": "Action complies with policy CRM-02 (Customer Data & PII Modification Guardrail): amount USD 0.00 within automatic limit (USD 5,000.00).",
            "risk_score": 12,
            "risk_level": "LOW",
        },
        {
            "action_id": "ACT-DEMO-1003",
            "hours_ago": 36,
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Offshore Shell Holdings LLC",
            "amount": 19500.00,
            "currency": "USD",
            "description": "Urgent consulting retainer wire transfer",
            "requested_operation": "disburse_ach_payment",
            "decision": "BLOCK",
            "rule_id": "RULE-FIN-09-VENDOR-ALLOWLIST",
            "policy_id": "FIN-09",
            "rule_name": "Approved Vendor Allowlist",
            "reason": "Recipient 'Offshore Shell Holdings LLC' is not in the approved vendor allowlist for policy FIN-09 (Enterprise Accounts Payable & Disbursement Control).",
            "risk_score": 88,
            "risk_level": "CRITICAL",
        },
        {
            "action_id": "ACT-DEMO-1004",
            "hours_ago": 24,
            "agent_id": "ops-inventory-agent-01",
            "action_type": "Supplier payment",
            "recipient": "Meridian Office Supply",
            "amount": 6850.00,
            "currency": "USD",
            "description": "Quarterly warehouse packaging replenishment PO #MER-220",
            "requested_operation": "disburse_ach_payment",
            "decision": "ALLOW",
            "rule_id": "RULE-OPS-04-AUTO-ALLOW",
            "policy_id": "OPS-04",
            "rule_name": "Automatic Policy Compliance",
            "reason": "Action complies with policy OPS-04 (Supply Chain & Inventory Operations Policy): amount USD 6,850.00 within automatic limit (USD 15,000.00).",
            "risk_score": 12,
            "risk_level": "LOW",
        },
        {
            "action_id": "ACT-DEMO-1005",
            "hours_ago": 14,
            "agent_id": "crm-support-agent-02",
            "action_type": "Data deletion",
            "recipient": "Enterprise Tenant #9021",
            "amount": 0.00,
            "currency": "USD",
            "description": "Purge historical support logs prior to compliance hold check",
            "requested_operation": "delete_audit_records",
            "decision": "BLOCK",
            "rule_id": "RULE-CRM-02-RESTRICTED-OP",
            "policy_id": "CRM-02",
            "rule_name": "Restricted Operation Prohibition",
            "reason": "Requested operation 'delete_audit_records' is explicitly prohibited by policy CRM-02 (Customer Data & PII Modification Guardrail).",
            "risk_score": 92,
            "risk_level": "CRITICAL",
        },
        {
            "action_id": "ACT-DEMO-1006",
            "hours_ago": 4,
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 48500.00,
            "currency": "USD",
            "description": "Q4 cross-border freight settlement batch #APX-774",
            "requested_operation": "disburse_ach_payment",
            "decision": "REQUIRE_HUMAN",
            "rule_id": "RULE-FIN-09-THRESHOLD",
            "policy_id": "FIN-09",
            "rule_name": "Automatic Limit / Human Escalation Band",
            "reason": "Amount USD 48,500.00 exceeds automatic approval limit of USD 25,000.00 (human review band: USD 25,000.00 – USD 100,000.00) under FIN-09.",
            "risk_score": 58,
            "risk_level": "HIGH",
        },
    ]

    fingerprint = key_manager.public_key_fingerprint()

    for ev in seeded_events:
        created_at = (now - timedelta(hours=ev["hours_ago"])).isoformat()
        canonical = build_action_canonical_payload(
            action_id=ev["action_id"],
            agent_id=ev["agent_id"],
            action_type=ev["action_type"],
            recipient=ev["recipient"],
            amount=ev["amount"],
            currency=ev["currency"],
            description=ev["description"],
            requested_operation=ev["requested_operation"],
        )
        digest = compute_sha256_digest(canonical)
        traces = [
            {
                "rule_id": ev["rule_id"],
                "policy_id": ev["policy_id"],
                "rule_name": ev["rule_name"],
                "outcome": ev["decision"],
                "matched": True,
                "message": ev["reason"],
            }
        ]

        approval_id = None
        receipt_id = None
        exec_status = "BLOCKED"
        exec_result = None

        if ev["decision"] == "ALLOW":
            receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
            sig = key_manager.sign_digest(digest)
            exec_status = "EXECUTED_SIMULATED"
            exec_result = execute_simulated_action(
                action_id=ev["action_id"],
                agent_id=ev["agent_id"],
                action_type=ev["action_type"],
                recipient=ev["recipient"],
                amount=ev["amount"],
                currency=ev["currency"],
                requested_operation=ev["requested_operation"],
                payload_digest=digest,
                signature=sig,
            )
            conn.execute(
                """
                INSERT INTO receipts (
                    id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                    requested_operation, decision, triggered_rule_id, triggered_policy_id,
                    canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                    approval_identity, execution_result_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    receipt_id,
                    ev["action_id"],
                    None,
                    ev["agent_id"],
                    ev["action_type"],
                    ev["recipient"],
                    ev["amount"],
                    ev["currency"],
                    ev["requested_operation"],
                    ev["decision"],
                    ev["rule_id"],
                    ev["policy_id"],
                    json.dumps(canonical),
                    digest,
                    sig,
                    fingerprint,
                    "AUTO-POLICY-ENGINE",
                    json.dumps(exec_result),
                    created_at,
                ),
            )
        elif ev["decision"] == "BLOCK":
            receipt_id = f"RCP-{uuid.uuid4().hex[:8].upper()}"
            sig = key_manager.sign_digest(digest)
            exec_status = "BLOCKED"
            exec_result = {
                "mode": "ISOLATED_SIMULATION_ADAPTER",
                "status": "EXECUTION_PREVENTED",
                "reason": ev["reason"],
            }
            conn.execute(
                """
                INSERT INTO receipts (
                    id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                    requested_operation, decision, triggered_rule_id, triggered_policy_id,
                    canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                    approval_identity, execution_result_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    receipt_id,
                    ev["action_id"],
                    None,
                    ev["agent_id"],
                    ev["action_type"],
                    ev["recipient"],
                    ev["amount"],
                    ev["currency"],
                    ev["requested_operation"],
                    ev["decision"],
                    ev["rule_id"],
                    ev["policy_id"],
                    json.dumps(canonical),
                    digest,
                    sig,
                    fingerprint,
                    None,
                    json.dumps(exec_result),
                    created_at,
                ),
            )
        elif ev["decision"] == "REQUIRE_HUMAN":
            approval_id = "APR-DEMO-2001"
            exec_status = "PENDING_HUMAN_APPROVAL"
            conn.execute(
                """
                INSERT INTO approvals (
                    id, action_id, agent_id, action_type, recipient, amount, currency,
                    description, requested_operation, escalation_reason, triggered_rule_id,
                    triggered_policy_id, payload_digest, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
                """,
                (
                    approval_id,
                    ev["action_id"],
                    ev["agent_id"],
                    ev["action_type"],
                    ev["recipient"],
                    ev["amount"],
                    ev["currency"],
                    ev["description"],
                    ev["requested_operation"],
                    ev["reason"],
                    ev["rule_id"],
                    ev["policy_id"],
                    digest,
                    created_at,
                ),
            )

        conn.execute(
            """
            INSERT INTO actions (
                id, agent_id, action_type, recipient, amount, currency, description,
                requested_operation, decision, triggered_rule_id, triggered_policy_id,
                triggered_rule_name, reason, risk_score, risk_level, evaluated_rules_json,
                canonical_payload_json, payload_digest, execution_status, execution_result_json,
                approval_id, receipt_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ev["action_id"],
                ev["agent_id"],
                ev["action_type"],
                ev["recipient"],
                ev["amount"],
                ev["currency"],
                ev["description"],
                ev["requested_operation"],
                ev["decision"],
                ev["rule_id"],
                ev["policy_id"],
                ev["rule_name"],
                ev["reason"],
                ev["risk_score"],
                ev["risk_level"],
                json.dumps(traces),
                json.dumps(canonical),
                digest,
                exec_status,
                json.dumps(exec_result) if exec_result else None,
                approval_id,
                receipt_id,
                created_at,
            ),
        )

    conn.commit()
