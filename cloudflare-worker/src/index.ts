import {
  ROLE_LABELS,
  hashPasswordPbkdf2,
  issueSessionToken,
  rowToCorporateUser,
  verifyDbCredentials,
  verifySessionToken,
  type CorporateRole,
} from "./auth";
import {
  buildActionCanonicalPayload,
  computeSha256Digest,
  loadEd25519Keys,
  type Ed25519KeyContext,
} from "./crypto";
import {
  ensureDbReady,
  executeSimulatedAdapter,
  rowToAction,
  rowToAgent,
  rowToApproval,
  rowToPolicy,
  rowToReceipt,
} from "./db";
import { evaluateActionAgainstPolicies } from "./policy";
import type { ActionProposalRequest, AgentRecord, Env, PolicyRecord } from "./types";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(detail: string, status = 400): Response {
  return jsonResponse({ detail }, status);
}

function genId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

function validateProposal(raw: unknown): ActionProposalRequest {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid JSON body");
  }
  const b = raw as Record<string, unknown>;
  const reqStr = (k: string) => {
    const v = typeof b[k] === "string" ? b[k].trim() : "";
    if (!v) throw new Error(`Field '${k}' is required and cannot be blank`);
    return v;
  };
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Field 'amount' must be a non-negative number");
  }
  const currency = typeof b.currency === "string" && b.currency.trim() ? b.currency.trim().toUpperCase() : "USD";
  return {
    agent_id: reqStr("agent_id"),
    action_type: reqStr("action_type"),
    recipient: reqStr("recipient"),
    amount,
    currency,
    description: reqStr("description"),
    requested_operation: reqStr("requested_operation"),
  };
}

async function listPolicies(db: D1Database): Promise<PolicyRecord[]> {
  const { results } = await db.prepare("SELECT * FROM policies ORDER BY id ASC").all();
  return (results || []).map((r) => rowToPolicy(r as Record<string, unknown>));
}

async function getAgent(db: D1Database, id: string): Promise<AgentRecord | null> {
  const row = await db
    .prepare(
      `SELECT a.*,
              COALESCE(stats.total_requests, 0) AS total_requests,
              COALESCE(stats.blocked_requests, 0) AS blocked_requests
       FROM agents a
       LEFT JOIN (
         SELECT agent_id,
                COUNT(*) AS total_requests,
                SUM(CASE WHEN decision = 'BLOCK' THEN 1 ELSE 0 END) AS blocked_requests
         FROM actions GROUP BY agent_id
       ) stats ON a.id = stats.agent_id
       WHERE a.id = ?`
    )
    .bind(id)
    .first();
  return row ? rowToAgent(row as Record<string, unknown>) : null;
}

async function listAgents(db: D1Database): Promise<AgentRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT a.*,
              COALESCE(stats.total_requests, 0) AS total_requests,
              COALESCE(stats.blocked_requests, 0) AS blocked_requests
       FROM agents a
       LEFT JOIN (
         SELECT agent_id,
                COUNT(*) AS total_requests,
                SUM(CASE WHEN decision = 'BLOCK' THEN 1 ELSE 0 END) AS blocked_requests
         FROM actions GROUP BY agent_id
       ) stats ON a.id = stats.agent_id
       ORDER BY a.created_at ASC`
    )
    .all();
  return (results || []).map((r) => rowToAgent(r as Record<string, unknown>));
}

let cachedKeyCtx: { raw: string; ctx: Ed25519KeyContext } | null = null;

async function getKeyContext(env: Env): Promise<Ed25519KeyContext> {
  if (!env.ED25519_PRIVATE_KEY_JWK) {
    throw new Error("Server Ed25519 secret key is not configured");
  }
  if (cachedKeyCtx && cachedKeyCtx.raw === env.ED25519_PRIVATE_KEY_JWK) {
    return cachedKeyCtx.ctx;
  }
  const ctx = await loadEd25519Keys(env.ED25519_PRIVATE_KEY_JWK);
  cachedKeyCtx = { raw: env.ED25519_PRIVATE_KEY_JWK, ctx };
  return ctx;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api")) {
      return env.ASSETS.fetch(request);
    }

    try {
      const keys = await getKeyContext(env);
      await ensureDbReady(env.DB, keys);

      // Health
      if (path === "/api/health" && request.method === "GET") {
        return jsonResponse({
          status: "ok",
          service: "actionproof-api",
          environment: "cloudflare-workers-d1-simulation",
        });
      }

      // Public Key
      if (path === "/api/crypto/public-key" && request.method === "GET") {
        return jsonResponse({
          algorithm: "Ed25519",
          digest_algorithm: "SHA-256 (Canonical JSON)",
          fingerprint: keys.publicKeyFingerprint,
          public_key_pem: keys.publicKeyPem,
        });
      }

      // Auth: Corporate Login (Account ID or Corporate Email + Password)
      if (path === "/api/auth/login" && request.method === "POST") {
        const body = (await request.json()) as {
          identifier?: string;
          email?: string;
          password?: string;
        };
        const ident = (body.identifier || body.email || "").trim();
        if (!ident || !body.password) {
          return errorResponse("Account ID / email and password are required", 400);
        }
        const user = await verifyDbCredentials(env.DB, ident, body.password);
        if (!user) {
          return errorResponse("Invalid Account ID / email or password", 401);
        }
        const access_token = await issueSessionToken(user, env.ED25519_PRIVATE_KEY_JWK);
        return jsonResponse({
          access_token,
          token_type: "bearer",
          user,
        });
      }

      // All remaining /api/* routes require valid Bearer token
      const authHeader = request.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) {
        return errorResponse("Authentication required: missing Bearer token", 401);
      }
      const currentUser = await verifySessionToken(
        env.DB,
        authHeader.slice(7).trim(),
        env.ED25519_PRIVATE_KEY_JWK
      );
      if (!currentUser) {
        return errorResponse("Invalid or expired session token", 401);
      }

      const checkPermission = (perm: string): Response | null => {
        if (!currentUser.permissions.includes(perm)) {
          return errorResponse(
            `Access denied for ${currentUser.role_label} (${currentUser.department}): missing required permission '${perm}'.`,
            403
          );
        }
        return null;
      };

      // Auth: Current user
      if (path === "/api/auth/me" && request.method === "GET") {
        return jsonResponse(currentUser);
      }

      // IAM: List Corporate Accounts
      if (path === "/api/users" && request.method === "GET") {
        const denied = checkPermission("users:read");
        if (denied) return denied;
        const { results } = await env.DB.prepare("SELECT * FROM users ORDER BY created_at ASC").all();
        return jsonResponse((results || []).map((r) => rowToCorporateUser(r as Record<string, unknown>)));
      }

      // IAM: Provision Corporate Account
      if (path === "/api/users" && request.method === "POST") {
        const denied = checkPermission("users:write");
        if (denied) return denied;
        const body = (await request.json()) as Record<string, unknown>;
        const accountId = String(body.account_id || "").trim().toUpperCase();
        const email = String(body.email || "").trim().toLowerCase();
        const name = String(body.name || "").trim();
        const role = String(body.role || "") as CorporateRole;
        const department = String(body.department || "").trim();
        const password = String(body.password || "");
        const maxApproval = Number(body.max_approval_usd ?? 0);

        if (!accountId || !email || !name || !department || password.length < 8 || !(role in ROLE_LABELS)) {
          return errorResponse("Valid account_id, email, name, role, department, and password (min 8 chars) required", 400);
        }

        const existing = await env.DB.prepare(
          "SELECT account_id FROM users WHERE upper(account_id) = ? OR lower(email) = ?"
        )
          .bind(accountId, email)
          .first();
        if (existing) {
          return errorResponse(`Account ID '${accountId}' or email '${email}' is already provisioned`, 409);
        }

        const saltBytes = crypto.getRandomValues(new Uint8Array(16));
        const salt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
        const pwHash = await hashPasswordPbkdf2(password, salt);
        const now = new Date().toISOString();

        await env.DB.prepare(
          `INSERT INTO users (
            account_id, email, name, role, role_label, department, status,
            max_approval_usd, password_salt, password_hash, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
        )
          .bind(
            accountId,
            email,
            name,
            role,
            ROLE_LABELS[role],
            department,
            Math.round(maxApproval * 100) / 100,
            salt,
            pwHash,
            now,
            now
          )
          .run();

        const created = await env.DB.prepare("SELECT * FROM users WHERE account_id = ?")
          .bind(accountId)
          .first();
        return jsonResponse(rowToCorporateUser(created as Record<string, unknown>), 201);
      }

      // IAM: Update / Suspend / Activate Corporate Account
      const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && request.method === "PUT") {
        const denied = checkPermission("users:write");
        if (denied) return denied;
        const targetId = decodeURIComponent(userMatch[1]);
        const row = await env.DB.prepare("SELECT * FROM users WHERE upper(account_id) = upper(?)")
          .bind(targetId)
          .first();
        if (!row) return errorResponse(`Account '${targetId}' not found`, 404);
        const body = (await request.json()) as Record<string, unknown>;

        const newRole =
          typeof body.role === "string" && body.role in ROLE_LABELS
            ? (body.role as CorporateRole)
            : (String(row.role) as CorporateRole);
        const newName = typeof body.name === "string" ? body.name.trim() : String(row.name);
        const newDept =
          typeof body.department === "string" ? body.department.trim() : String(row.department);
        const newStatus =
          body.status === "active" || body.status === "suspended"
            ? body.status
            : String(row.status);
        const newMax =
          body.max_approval_usd !== undefined
            ? Math.round(Number(body.max_approval_usd) * 100) / 100
            : Number(row.max_approval_usd);

        let newSalt = String(row.password_salt);
        let newHash = String(row.password_hash);
        if (typeof body.password === "string" && body.password.length >= 8) {
          const saltBytes = crypto.getRandomValues(new Uint8Array(16));
          newSalt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
          newHash = await hashPasswordPbkdf2(body.password, newSalt);
        }

        const now = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE users
           SET name = ?, role = ?, role_label = ?, department = ?, status = ?,
               max_approval_usd = ?, password_salt = ?, password_hash = ?, updated_at = ?
           WHERE account_id = ?`
        )
          .bind(
            newName,
            newRole,
            ROLE_LABELS[newRole],
            newDept,
            newStatus,
            newMax,
            newSalt,
            newHash,
            now,
            String(row.account_id)
          )
          .run();

        const updated = await env.DB.prepare("SELECT * FROM users WHERE account_id = ?")
          .bind(String(row.account_id))
          .first();
        return jsonResponse(rowToCorporateUser(updated as Record<string, unknown>));
      }

      // Reviewers
      if (path === "/api/reviewers" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM users WHERE status = 'active' AND role IN ('cfo', 'security_admin', 'accounts_dept') ORDER BY max_approval_usd DESC"
        ).all();
        return jsonResponse(
          (results || []).map((r) => {
            const u = rowToCorporateUser(r as Record<string, unknown>);
            return {
              account_id: u.account_id,
              email: u.email,
              name: u.name,
              role: u.role_label,
              max_approval_usd: u.max_approval_usd,
            };
          })
        );
      }

      // Dashboard stats
      if (path === "/api/dashboard/stats" && request.method === "GET") {
        const { results: actRows } = await env.DB.prepare(
          "SELECT * FROM actions ORDER BY created_at DESC"
        ).all();
        const actions = (actRows || []).map((r) => rowToAction(r as Record<string, unknown>));

        const allowed = actions.filter((a) => a.decision === "ALLOW").length;
        const reqHuman = actions.filter((a) => a.decision === "REQUIRE_HUMAN").length;
        const blocked = actions.filter((a) => a.decision === "BLOCK").length;

        const pendingRow = await env.DB.prepare(
          "SELECT COUNT(*) as c FROM approvals WHERE status = 'PENDING'"
        ).first<{ c: number }>();
        const receiptsRow = await env.DB.prepare("SELECT COUNT(*) as c FROM receipts").first<{
          c: number;
        }>();
        const agentsRow = await env.DB.prepare(
          "SELECT COUNT(*) as c FROM agents WHERE status = 'active'"
        ).first<{ c: number }>();
        const policiesRow = await env.DB.prepare(
          "SELECT COUNT(*) as c FROM policies WHERE enabled = 1"
        ).first<{ c: number }>();

        const volMap = new Map<string, { ALLOW: number; REQUIRE_HUMAN: number; BLOCK: number }>();
        for (const a of actions) {
          const day = a.created_at.slice(0, 10);
          const entry = volMap.get(day) || { ALLOW: 0, REQUIRE_HUMAN: 0, BLOCK: 0 };
          entry[a.decision] += 1;
          volMap.set(day, entry);
        }
        const action_volume = Array.from(volMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, counts]) => ({
            date,
            ...counts,
            total: counts.ALLOW + counts.REQUIRE_HUMAN + counts.BLOCK,
          }));

        const riskCounts: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
        for (const a of actions) {
          const lvl = a.risk_level in riskCounts ? a.risk_level : "MEDIUM";
          riskCounts[lvl] += 1;
        }

        return jsonResponse({
          total_actions: actions.length,
          allowed_actions: allowed,
          require_human_actions: reqHuman,
          blocked_actions: blocked,
          policy_violations: blocked,
          pending_approvals: pendingRow?.c ?? 0,
          total_receipts: receiptsRow?.c ?? 0,
          active_agents: agentsRow?.c ?? 0,
          active_policies: policiesRow?.c ?? 0,
          action_volume,
          decision_distribution: [
            { decision: "ALLOW", count: allowed },
            { decision: "REQUIRE_HUMAN", count: reqHuman },
            { decision: "BLOCK", count: blocked },
          ],
          risk_overview: ["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((level) => ({
            level,
            count: riskCounts[level],
          })),
          recent_activity: actions.slice(0, 10),
        });
      }

      // Evaluate action (dry-run)
      if (path === "/api/actions/evaluate" && request.method === "POST") {
        const denied = checkPermission("actions:propose");
        if (denied) return denied;
        const proposal = validateProposal(await request.json());
        const [agent, policies] = await Promise.all([
          getAgent(env.DB, proposal.agent_id),
          listPolicies(env.DB),
        ]);
        const evaluation = evaluateActionAgainstPolicies(proposal, agent, policies);
        const canonical_payload = buildActionCanonicalPayload({
          action_id: "PREVIEW",
          agent_id: proposal.agent_id,
          action_type: proposal.action_type,
          recipient: proposal.recipient,
          amount: proposal.amount,
          currency: proposal.currency || "USD",
          description: proposal.description,
          requested_operation: proposal.requested_operation,
        });
        const payload_digest = await computeSha256Digest(canonical_payload);
        return jsonResponse({ evaluation, canonical_payload, payload_digest });
      }

      // Submit action
      if (path === "/api/actions/submit" && request.method === "POST") {
        const denied = checkPermission("actions:propose");
        if (denied) return denied;
        const proposal = validateProposal(await request.json());
        const [agent, policies] = await Promise.all([
          getAgent(env.DB, proposal.agent_id),
          listPolicies(env.DB),
        ]);
        const evaluation = evaluateActionAgainstPolicies(proposal, agent, policies);
        const action_id = genId("ACT");
        const now = new Date().toISOString();
        const currency = proposal.currency || "USD";
        const canonical = buildActionCanonicalPayload({
          action_id,
          agent_id: proposal.agent_id,
          action_type: proposal.action_type,
          recipient: proposal.recipient,
          amount: proposal.amount,
          currency,
          description: proposal.description,
          requested_operation: proposal.requested_operation,
        });
        const digest = await computeSha256Digest(canonical);

        let approvalId: string | null = null;
        let receiptId: string | null = null;
        let execStatus = "BLOCKED";
        let execResult: Record<string, unknown> | null = null;
        const stmts: D1PreparedStatement[] = [];

        if (evaluation.decision === "ALLOW") {
          receiptId = genId("RCP");
          const sig = await keys.signDigest(digest);
          if (!(await keys.verifyDigestSignature(digest, sig))) {
            return errorResponse("Server Ed25519 signature self-check failed", 500);
          }
          execStatus = "EXECUTED_SIMULATED";
          execResult = await executeSimulatedAdapter({
            action_id,
            agent_id: proposal.agent_id,
            action_type: proposal.action_type,
            recipient: proposal.recipient,
            amount: proposal.amount,
            currency,
            requested_operation: proposal.requested_operation,
            payload_digest: digest,
            signature: sig,
          });
          stmts.push(
            env.DB.prepare(
              `INSERT INTO receipts (
                id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                requested_operation, decision, triggered_rule_id, triggered_policy_id,
                canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                approval_identity, execution_result_json, created_at
              ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO-POLICY-ENGINE', ?, ?)`
            ).bind(
              receiptId,
              action_id,
              proposal.agent_id,
              proposal.action_type,
              proposal.recipient,
              Math.round(proposal.amount * 100) / 100,
              currency,
              proposal.requested_operation,
              evaluation.decision,
              evaluation.triggered_rule_id,
              evaluation.triggered_policy_id,
              JSON.stringify(canonical),
              digest,
              sig,
              keys.publicKeyFingerprint,
              JSON.stringify(execResult),
              now
            )
          );
        } else if (evaluation.decision === "REQUIRE_HUMAN") {
          approvalId = genId("APR");
          execStatus = "PENDING_HUMAN_APPROVAL";
          stmts.push(
            env.DB.prepare(
              `INSERT INTO approvals (
                id, action_id, agent_id, action_type, recipient, amount, currency,
                description, requested_operation, escalation_reason, triggered_rule_id,
                triggered_policy_id, payload_digest, status, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
            ).bind(
              approvalId,
              action_id,
              proposal.agent_id,
              proposal.action_type,
              proposal.recipient,
              Math.round(proposal.amount * 100) / 100,
              currency,
              proposal.description,
              proposal.requested_operation,
              evaluation.reason,
              evaluation.triggered_rule_id,
              evaluation.triggered_policy_id,
              digest,
              now
            )
          );
        } else {
          receiptId = genId("RCP");
          const sig = await keys.signDigest(digest);
          execStatus = "BLOCKED";
          execResult = {
            mode: "ISOLATED_SIMULATION_ADAPTER",
            status: "EXECUTION_PREVENTED",
            reason: evaluation.reason,
            blocked_at: now,
          };
          stmts.push(
            env.DB.prepare(
              `INSERT INTO receipts (
                id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
                requested_operation, decision, triggered_rule_id, triggered_policy_id,
                canonical_payload_json, payload_hash, signature, public_key_fingerprint,
                approval_identity, execution_result_json, created_at
              ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
            ).bind(
              receiptId,
              action_id,
              proposal.agent_id,
              proposal.action_type,
              proposal.recipient,
              Math.round(proposal.amount * 100) / 100,
              currency,
              proposal.requested_operation,
              evaluation.decision,
              evaluation.triggered_rule_id,
              evaluation.triggered_policy_id,
              JSON.stringify(canonical),
              digest,
              sig,
              keys.publicKeyFingerprint,
              JSON.stringify(execResult),
              now
            )
          );
        }

        stmts.push(
          env.DB.prepare(
            `INSERT INTO actions (
              id, agent_id, action_type, recipient, amount, currency, description,
              requested_operation, decision, triggered_rule_id, triggered_policy_id,
              triggered_rule_name, reason, risk_score, risk_level, evaluated_rules_json,
              canonical_payload_json, payload_digest, execution_status, execution_result_json,
              approval_id, receipt_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            action_id,
            proposal.agent_id,
            proposal.action_type,
            proposal.recipient,
            Math.round(proposal.amount * 100) / 100,
            currency,
            proposal.description,
            proposal.requested_operation,
            evaluation.decision,
            evaluation.triggered_rule_id,
            evaluation.triggered_policy_id,
            evaluation.triggered_rule_name,
            evaluation.reason,
            evaluation.risk_score,
            evaluation.risk_level,
            JSON.stringify(evaluation.evaluated_rules),
            JSON.stringify(canonical),
            digest,
            execStatus,
            execResult ? JSON.stringify(execResult) : null,
            approvalId,
            receiptId,
            now
          )
        );

        await env.DB.batch(stmts);

        const actionRow = await env.DB.prepare("SELECT * FROM actions WHERE id = ?")
          .bind(action_id)
          .first();
        const approvalRow = approvalId
          ? await env.DB.prepare("SELECT * FROM approvals WHERE id = ?").bind(approvalId).first()
          : null;
        const receiptRow = receiptId
          ? await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(receiptId).first()
          : null;

        return jsonResponse(
          {
            action: rowToAction(actionRow as Record<string, unknown>),
            approval: approvalRow ? rowToApproval(approvalRow as Record<string, unknown>) : null,
            receipt: receiptRow ? rowToReceipt(receiptRow as Record<string, unknown>) : null,
          },
          201
        );
      }

      // List actions
      if (path === "/api/actions" && request.method === "GET") {
        const decision = url.searchParams.get("decision");
        const agentId = url.searchParams.get("agent_id");
        const search = url.searchParams.get("search");
        let sql = "SELECT * FROM actions WHERE 1=1";
        const binds: string[] = [];
        if (decision) {
          sql += " AND decision = ?";
          binds.push(decision);
        }
        if (agentId) {
          sql += " AND agent_id = ?";
          binds.push(agentId);
        }
        if (search) {
          sql += " AND (id LIKE ? OR agent_id LIKE ? OR recipient LIKE ? OR action_type LIKE ? OR description LIKE ?)";
          const like = `%${search}%`;
          binds.push(like, like, like, like, like);
        }
        sql += " ORDER BY created_at DESC";
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        return jsonResponse((results || []).map((r) => rowToAction(r as Record<string, unknown>)));
      }

      // Get action detail
      const actionMatch = path.match(/^\/api\/actions\/([^/]+)$/);
      if (actionMatch && request.method === "GET") {
        const id = decodeURIComponent(actionMatch[1]);
        const row = await env.DB.prepare("SELECT * FROM actions WHERE id = ?").bind(id).first();
        if (!row) return errorResponse(`Action '${id}' not found`, 404);
        return jsonResponse(rowToAction(row as Record<string, unknown>));
      }

      // List approvals
      if (path === "/api/approvals" && request.method === "GET") {
        const status = url.searchParams.get("status");
        const stmt = status
          ? env.DB.prepare("SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC").bind(status)
          : env.DB.prepare("SELECT * FROM approvals ORDER BY created_at DESC");
        const { results } = await stmt.all();
        return jsonResponse((results || []).map((r) => rowToApproval(r as Record<string, unknown>)));
      }

      // Approve action
      const approveMatch = path.match(/^\/api\/approvals\/([^/]+)\/approve$/);
      if (approveMatch && request.method === "POST") {
        const denied = checkPermission("approvals:decide");
        if (denied) return denied;
        const approvalId = decodeURIComponent(approveMatch[1]);
        const body = (await request.json()) as {
          confirmation?: boolean;
          note?: string;
        };
        if (!body.confirmation) {
          return errorResponse("Explicit approval confirmation is required", 400);
        }
        const approvalRow = await env.DB.prepare("SELECT * FROM approvals WHERE id = ?")
          .bind(approvalId)
          .first();
        if (!approvalRow) return errorResponse(`Approval '${approvalId}' not found`, 404);
        const approval = rowToApproval(approvalRow as Record<string, unknown>);
        if (approval.status !== "PENDING") {
          return errorResponse(
            `Approval '${approvalId}' is already ${approval.status}; replay is prohibited`,
            409
          );
        }
        if (approval.amount > currentUser.max_approval_usd) {
          return errorResponse(
            `Role '${currentUser.role_label}' (${currentUser.department}) max approval authority is $${currentUser.max_approval_usd.toLocaleString()}. Escalate to CFO or CISO.`,
            403
          );
        }
        const actionRow = await env.DB.prepare("SELECT * FROM actions WHERE id = ?")
          .bind(approval.action_id)
          .first();
        if (!actionRow) return errorResponse("Associated action record not found", 404);
        const action = rowToAction(actionRow as Record<string, unknown>);

        const recomputedDigest = await computeSha256Digest(action.canonical_payload);
        if (recomputedDigest !== action.payload_digest || recomputedDigest !== approval.payload_digest) {
          return errorResponse(
            "Payload integrity check failed: canonical action payload does not match original SHA-256 digest",
            409
          );
        }

        const signature = await keys.signDigest(recomputedDigest);
        if (!(await keys.verifyDigestSignature(recomputedDigest, signature))) {
          return errorResponse("Ed25519 signature verification failed", 500);
        }

        const now = new Date().toISOString();
        const receiptId = genId("RCP");
        const approvalIdentity = `${currentUser.name} (${currentUser.role_label}) <${currentUser.email}>`;

        const updRes = await env.DB.prepare(
          `UPDATE approvals
           SET status = 'APPROVED',
               reviewer_email = ?,
               reviewer_name = ?,
               reviewer_role = ?,
               decision_note = ?,
               receipt_id = ?,
               resolved_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
          .bind(
            currentUser.email,
            currentUser.name,
            currentUser.role_label,
            body.note || `Approved by ${currentUser.role_label}`,
            receiptId,
            now,
            approvalId
          )
          .run();

        if (!updRes.meta?.changes) {
          return errorResponse(`Approval '${approvalId}' was already consumed; replay rejected`, 409);
        }

        const execResult = await executeSimulatedAdapter({
          action_id: action.id,
          agent_id: action.agent_id,
          action_type: action.action_type,
          recipient: action.recipient,
          amount: action.amount,
          currency: action.currency,
          requested_operation: action.requested_operation,
          payload_digest: recomputedDigest,
          signature,
        });

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO receipts (
              id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
              requested_operation, decision, triggered_rule_id, triggered_policy_id,
              canonical_payload_json, payload_hash, signature, public_key_fingerprint,
              approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            receiptId,
            action.id,
            approval.id,
            action.agent_id,
            action.action_type,
            action.recipient,
            action.amount,
            action.currency,
            action.requested_operation,
            action.decision,
            action.triggered_rule_id,
            action.triggered_policy_id,
            JSON.stringify(action.canonical_payload),
            recomputedDigest,
            signature,
            keys.publicKeyFingerprint,
            approvalIdentity,
            JSON.stringify(execResult),
            now
          ),
          env.DB.prepare(
            `UPDATE actions
             SET execution_status = 'EXECUTED_SIMULATED',
                 execution_result_json = ?,
                 receipt_id = ?
             WHERE id = ?`
          ).bind(JSON.stringify(execResult), receiptId, action.id),
        ]);

        const updatedApproval = await env.DB.prepare("SELECT * FROM approvals WHERE id = ?")
          .bind(approvalId)
          .first();
        const createdReceipt = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?")
          .bind(receiptId)
          .first();

        return jsonResponse({
          approval: rowToApproval(updatedApproval as Record<string, unknown>),
          receipt: rowToReceipt(createdReceipt as Record<string, unknown>),
          execution_result: execResult,
        });
      }

      // Reject action
      const rejectMatch = path.match(/^\/api\/approvals\/([^/]+)\/reject$/);
      if (rejectMatch && request.method === "POST") {
        const denied = checkPermission("approvals:decide");
        if (denied) return denied;
        const approvalId = decodeURIComponent(rejectMatch[1]);
        const body = (await request.json()) as { reason?: string };
        const reason = (body.reason || "").trim();
        if (reason.length < 3) {
          return errorResponse("Rejection reason must be at least 3 characters", 400);
        }

        const approvalRow = await env.DB.prepare("SELECT * FROM approvals WHERE id = ?")
          .bind(approvalId)
          .first();
        if (!approvalRow) return errorResponse(`Approval '${approvalId}' not found`, 404);
        const approval = rowToApproval(approvalRow as Record<string, unknown>);
        if (approval.status !== "PENDING") {
          return errorResponse(
            `Approval '${approvalId}' is already ${approval.status}; replay is prohibited`,
            409
          );
        }

        const actionRow = await env.DB.prepare("SELECT * FROM actions WHERE id = ?")
          .bind(approval.action_id)
          .first();
        if (!actionRow) return errorResponse("Associated action record not found", 404);
        const action = rowToAction(actionRow as Record<string, unknown>);

        const now = new Date().toISOString();
        const receiptId = genId("RCP");
        const approvalIdentity = `REJECTED by ${currentUser.name} (${currentUser.role_label}) <${currentUser.email}>`;
        const digest = await computeSha256Digest(action.canonical_payload);
        const signature = await keys.signDigest(digest);

        const updRes = await env.DB.prepare(
          `UPDATE approvals
           SET status = 'REJECTED',
               reviewer_email = ?,
               reviewer_name = ?,
               reviewer_role = ?,
               decision_note = ?,
               receipt_id = ?,
               resolved_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
          .bind(currentUser.email, currentUser.name, currentUser.role_label, reason, receiptId, now, approvalId)
          .run();

        if (!updRes.meta?.changes) {
          return errorResponse(`Approval '${approvalId}' was already consumed; replay rejected`, 409);
        }

        const rejectionRecord = {
          mode: "ISOLATED_SIMULATION_ADAPTER",
          status: "REJECTED_BY_HUMAN",
          reason,
          rejected_by: approvalIdentity,
          rejected_at: now,
        };

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO receipts (
              id, action_id, approval_id, agent_id, action_type, recipient, amount, currency,
              requested_operation, decision, triggered_rule_id, triggered_policy_id,
              canonical_payload_json, payload_hash, signature, public_key_fingerprint,
              approval_identity, execution_result_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            receiptId,
            action.id,
            approval.id,
            action.agent_id,
            action.action_type,
            action.recipient,
            action.amount,
            action.currency,
            action.requested_operation,
            action.decision,
            action.triggered_rule_id,
            action.triggered_policy_id,
            JSON.stringify(action.canonical_payload),
            digest,
            signature,
            keys.publicKeyFingerprint,
            approvalIdentity,
            JSON.stringify(rejectionRecord),
            now
          ),
          env.DB.prepare(
            `UPDATE actions
             SET execution_status = 'REJECTED_BY_HUMAN',
                 execution_result_json = ?,
                 receipt_id = ?
             WHERE id = ?`
          ).bind(JSON.stringify(rejectionRecord), receiptId, action.id),
        ]);

        const updatedApproval = await env.DB.prepare("SELECT * FROM approvals WHERE id = ?")
          .bind(approvalId)
          .first();
        const createdReceipt = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?")
          .bind(receiptId)
          .first();

        return jsonResponse({
          approval: rowToApproval(updatedApproval as Record<string, unknown>),
          receipt: rowToReceipt(createdReceipt as Record<string, unknown>),
        });
      }

      // List receipts
      if (path === "/api/receipts" && request.method === "GET") {
        const decision = url.searchParams.get("decision");
        const agentId = url.searchParams.get("agent_id");
        const search = url.searchParams.get("search");
        let sql = "SELECT * FROM receipts WHERE 1=1";
        const binds: string[] = [];
        if (decision) {
          sql += " AND decision = ?";
          binds.push(decision);
        }
        if (agentId) {
          sql += " AND agent_id = ?";
          binds.push(agentId);
        }
        if (search) {
          sql += " AND (id LIKE ? OR action_id LIKE ? OR agent_id LIKE ? OR recipient LIKE ? OR payload_hash LIKE ?)";
          const like = `%${search}%`;
          binds.push(like, like, like, like, like);
        }
        sql += " ORDER BY created_at DESC";
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        return jsonResponse((results || []).map((r) => rowToReceipt(r as Record<string, unknown>)));
      }

      // Verify receipt
      const verifyMatch = path.match(/^\/api\/receipts\/([^/]+)\/verify$/);
      if (verifyMatch && request.method === "POST") {
        const receiptId = decodeURIComponent(verifyMatch[1]);
        const row = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?")
          .bind(receiptId)
          .first();
        if (!row) return errorResponse(`Receipt '${receiptId}' not found`, 404);
        const receipt = rowToReceipt(row as Record<string, unknown>);

        let submittedPayload: Record<string, unknown> | undefined;
        try {
          const text = await request.text();
          if (text.trim()) {
            const parsed = JSON.parse(text) as { payload?: Record<string, unknown> };
            submittedPayload = parsed.payload;
          }
        } catch {
          return errorResponse("Invalid JSON body", 400);
        }

        const targetPayload = submittedPayload ?? receipt.canonical_payload;
        const computedHash = await computeSha256Digest(targetPayload);
        const payloadIntegrityValid = computedHash === receipt.payload_hash;
        const signatureValid = await keys.verifyDigestSignature(computedHash, receipt.signature);
        const verified = payloadIntegrityValid && signatureValid;

        const message = verified
          ? "Cryptographic verification PASSED: canonical payload SHA-256 matches stored digest and Ed25519 signature is authentic."
          : !payloadIntegrityValid
          ? "TAMPERING DETECTED: Computed SHA-256 digest of payload does NOT match the stored receipt hash. Ed25519 signature verification failed for the modified payload."
          : "SIGNATURE INVALID: Ed25519 signature does not verify against the receipt digest.";

        return jsonResponse({
          receipt_id: receipt.id,
          verified,
          payload_integrity_valid: payloadIntegrityValid,
          signature_valid: signatureValid,
          stored_hash: receipt.payload_hash,
          computed_hash: computedHash,
          public_key_fingerprint: receipt.public_key_fingerprint,
          message,
        });
      }

      // Single receipt
      const receiptMatch = path.match(/^\/api\/receipts\/([^/]+)$/);
      if (receiptMatch && request.method === "GET") {
        const id = decodeURIComponent(receiptMatch[1]);
        const row = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first();
        if (!row) return errorResponse(`Receipt '${id}' not found`, 404);
        return jsonResponse(rowToReceipt(row as Record<string, unknown>));
      }

      // Policy audit history
      if (path === "/api/policies/audit" && request.method === "GET") {
        const policyId = url.searchParams.get("policy_id");
        const stmt = policyId
          ? env.DB.prepare(
              "SELECT * FROM policy_audit_history WHERE policy_id = ? ORDER BY created_at DESC"
            ).bind(policyId)
          : env.DB.prepare("SELECT * FROM policy_audit_history ORDER BY created_at DESC LIMIT 100");
        const { results } = await stmt.all();
        return jsonResponse(
          (results || []).map((r) => {
            const row = r as Record<string, unknown>;
            return {
              id: String(row.id),
              policy_id: String(row.policy_id),
              change_type: String(row.change_type),
              changed_by: String(row.changed_by),
              summary: String(row.summary),
              previous_state: row.previous_state_json
                ? JSON.parse(String(row.previous_state_json))
                : null,
              new_state: JSON.parse(String(row.new_state_json)),
              created_at: String(row.created_at),
            };
          })
        );
      }

      // List policies
      if (path === "/api/policies" && request.method === "GET") {
        return jsonResponse(await listPolicies(env.DB));
      }

      // Create policy
      if (path === "/api/policies" && request.method === "POST") {
        const denied = checkPermission("policies:write");
        if (denied) return denied;
        const body = (await request.json()) as Record<string, unknown>;
        const policyId =
          typeof body.id === "string" && body.id.trim() ? body.id.trim() : genId("POL");
        const existing = await env.DB.prepare("SELECT id FROM policies WHERE id = ?")
          .bind(policyId)
          .first();
        if (existing) return errorResponse(`Policy '${policyId}' already exists`, 409);

        const autoLimit =
          body.auto_approve_limit !== undefined && body.auto_approve_limit !== null
            ? Number(body.auto_approve_limit)
            : null;
        const maxLimit =
          body.human_approval_max_limit !== undefined && body.human_approval_max_limit !== null
            ? Number(body.human_approval_max_limit)
            : null;
        if (autoLimit !== null && maxLimit !== null && autoLimit > maxLimit) {
          return errorResponse("auto_approve_limit cannot exceed human_approval_max_limit", 400);
        }

        const now = new Date().toISOString();
        const name = String(body.name || "").trim();
        const description = String(body.description || "").trim();
        if (!name || !description) return errorResponse("Name and description are required", 400);

        const enabled = body.enabled !== false;
        const enforceVendors = body.enforce_vendor_allowlist !== false;
        const approvedVendors = Array.isArray(body.approved_vendors) ? body.approved_vendors : [];
        const appliesTo = Array.isArray(body.applies_to_action_types)
          ? body.applies_to_action_types
          : [];
        const humanActions = Array.isArray(body.require_human_for_actions)
          ? body.require_human_for_actions
          : [];
        const restrictedOps = Array.isArray(body.restricted_operations)
          ? body.restricted_operations
          : [];
        const updatedBy = `${currentUser.name} (${currentUser.role_label}) <${currentUser.email}>`;

        await env.DB.prepare(
          `INSERT INTO policies (
            id, name, description, enabled, auto_approve_limit, human_approval_max_limit,
            enforce_vendor_allowlist, approved_vendors_json, applies_to_action_types_json,
            require_human_for_actions_json, restricted_operations_json, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
          .bind(
            policyId,
            name,
            description,
            enabled ? 1 : 0,
            autoLimit,
            maxLimit,
            enforceVendors ? 1 : 0,
            JSON.stringify(approvedVendors),
            JSON.stringify(appliesTo),
            JSON.stringify(humanActions),
            JSON.stringify(restrictedOps),
            now,
            now
          )
          .run();

        const createdRow = await env.DB.prepare("SELECT * FROM policies WHERE id = ?")
          .bind(policyId)
          .first();
        const created = rowToPolicy(createdRow as Record<string, unknown>);

        await env.DB.prepare(
          `INSERT INTO policy_audit_history (
            id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
          ) VALUES (?, ?, 'CREATED', ?, ?, NULL, ?, ?)`
        )
          .bind(
            genId("PAUD"),
            policyId,
            updatedBy,
            `Created policy ${policyId} (${created.name})`,
            JSON.stringify(created),
            now
          )
          .run();

        return jsonResponse(created, 201);
      }

      // Update policy
      const policyMatch = path.match(/^\/api\/policies\/([^/]+)$/);
      if (policyMatch && request.method === "PUT") {
        const denied = checkPermission("policies:write");
        if (denied) return denied;
        const policyId = decodeURIComponent(policyMatch[1]);
        const existingRow = await env.DB.prepare("SELECT * FROM policies WHERE id = ?")
          .bind(policyId)
          .first();
        if (!existingRow) return errorResponse(`Policy '${policyId}' not found`, 404);
        const existing = rowToPolicy(existingRow as Record<string, unknown>);
        const body = (await request.json()) as Record<string, unknown>;

        const newAuto =
          "auto_approve_limit" in body
            ? body.auto_approve_limit === null
              ? null
              : Number(body.auto_approve_limit)
            : existing.auto_approve_limit;
        const newMax =
          "human_approval_max_limit" in body
            ? body.human_approval_max_limit === null
              ? null
              : Number(body.human_approval_max_limit)
            : existing.human_approval_max_limit;
        if (newAuto !== null && newMax !== null && newAuto > newMax) {
          return errorResponse("auto_approve_limit cannot exceed human_approval_max_limit", 400);
        }

        const newName = typeof body.name === "string" ? body.name : existing.name;
        const newDesc =
          typeof body.description === "string" ? body.description : existing.description;
        const newEnabled = typeof body.enabled === "boolean" ? body.enabled : existing.enabled;
        const newEnforceV =
          typeof body.enforce_vendor_allowlist === "boolean"
            ? body.enforce_vendor_allowlist
            : existing.enforce_vendor_allowlist;
        const newVendors = Array.isArray(body.approved_vendors)
          ? (body.approved_vendors as string[])
          : existing.approved_vendors;
        const newActions = Array.isArray(body.applies_to_action_types)
          ? (body.applies_to_action_types as string[])
          : existing.applies_to_action_types;
        const newHuman = Array.isArray(body.require_human_for_actions)
          ? (body.require_human_for_actions as string[])
          : existing.require_human_for_actions;
        const newRestricted = Array.isArray(body.restricted_operations)
          ? (body.restricted_operations as string[])
          : existing.restricted_operations;
        const newVersion = existing.version + 1;
        const now = new Date().toISOString();

        await env.DB.prepare(
          `UPDATE policies
           SET name = ?, description = ?, enabled = ?, auto_approve_limit = ?,
               human_approval_max_limit = ?, enforce_vendor_allowlist = ?,
               approved_vendors_json = ?, applies_to_action_types_json = ?,
               require_human_for_actions_json = ?, restricted_operations_json = ?,
               version = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(
            newName,
            newDesc,
            newEnabled ? 1 : 0,
            newAuto,
            newMax,
            newEnforceV ? 1 : 0,
            JSON.stringify(newVendors),
            JSON.stringify(newActions),
            JSON.stringify(newHuman),
            JSON.stringify(newRestricted),
            newVersion,
            now,
            policyId
          )
          .run();

        const updatedRow = await env.DB.prepare("SELECT * FROM policies WHERE id = ?")
          .bind(policyId)
          .first();
        const updated = rowToPolicy(updatedRow as Record<string, unknown>);

        const changes: string[] = [];
        if (existing.enabled !== updated.enabled) changes.push(`enabled=${updated.enabled}`);
        if (existing.auto_approve_limit !== updated.auto_approve_limit)
          changes.push(`auto_limit=${updated.auto_approve_limit}`);
        if (existing.human_approval_max_limit !== updated.human_approval_max_limit)
          changes.push(`max_limit=${updated.human_approval_max_limit}`);
        if (JSON.stringify(existing.approved_vendors) !== JSON.stringify(updated.approved_vendors))
          changes.push(`vendors(${updated.approved_vendors.length})`);
        if (
          JSON.stringify(existing.restricted_operations) !==
          JSON.stringify(updated.restricted_operations)
        )
          changes.push(`restricted_ops(${updated.restricted_operations.length})`);

        const summary =
          `Updated policy ${policyId} v${updated.version}` +
          (changes.length ? `: ${changes.join(", ")}` : "");

        await env.DB.prepare(
          `INSERT INTO policy_audit_history (
            id, policy_id, change_type, changed_by, summary, previous_state_json, new_state_json, created_at
          ) VALUES (?, ?, 'UPDATED', ?, ?, ?, ?, ?)`
        )
          .bind(
            genId("PAUD"),
            policyId,
            `${currentUser.name} (${currentUser.role_label}) <${currentUser.email}>`,
            summary,
            JSON.stringify(existing),
            JSON.stringify(updated),
            now
          )
          .run();

        return jsonResponse(updated);
      }

      // List agents
      if (path === "/api/agents" && request.method === "GET") {
        return jsonResponse(await listAgents(env.DB));
      }

      // Create agent
      if (path === "/api/agents" && request.method === "POST") {
        const denied = checkPermission("agents:write");
        if (denied) return denied;
        const body = (await request.json()) as Record<string, unknown>;
        const id = String(body.id || "").trim();
        const name = String(body.name || "").trim();
        const role = String(body.role || "").trim();
        if (!id || !name || !role) {
          return errorResponse("id, name, and role are required", 400);
        }
        if (await getAgent(env.DB, id)) {
          return errorResponse(`Agent '${id}' already exists`, 409);
        }
        const status = body.status === "disabled" ? "disabled" : "active";
        const allowed = Array.isArray(body.allowed_action_types) ? body.allowed_action_types : [];
        const assoc = Array.isArray(body.associated_policies) ? body.associated_policies : [];
        const now = new Date().toISOString();

        await env.DB.prepare(
          `INSERT INTO agents (
            id, name, role, status, allowed_action_types_json, associated_policies_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(id, name, role, status, JSON.stringify(allowed), JSON.stringify(assoc), now, now)
          .run();

        return jsonResponse(await getAgent(env.DB, id), 201);
      }

      // Update agent
      const agentMatch = path.match(/^\/api\/agents\/([^/]+)$/);
      if (agentMatch && request.method === "PUT") {
        const denied = checkPermission("agents:write");
        if (denied) return denied;
        const id = decodeURIComponent(agentMatch[1]);
        const existing = await getAgent(env.DB, id);
        if (!existing) return errorResponse(`Agent '${id}' not found`, 404);
        const body = (await request.json()) as Record<string, unknown>;
        const now = new Date().toISOString();

        await env.DB.prepare(
          `UPDATE agents
           SET name = ?, role = ?, status = ?, allowed_action_types_json = ?, associated_policies_json = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(
            typeof body.name === "string" ? body.name : existing.name,
            typeof body.role === "string" ? body.role : existing.role,
            body.status === "disabled" || body.status === "active" ? body.status : existing.status,
            JSON.stringify(
              Array.isArray(body.allowed_action_types)
                ? body.allowed_action_types
                : existing.allowed_action_types
            ),
            JSON.stringify(
              Array.isArray(body.associated_policies)
                ? body.associated_policies
                : existing.associated_policies
            ),
            now,
            id
          )
          .run();

        return jsonResponse(await getAgent(env.DB, id));
      }

      return errorResponse(`Route not found: ${request.method} ${path}`, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Internal server error";
      const status = msg.includes("Field '") || msg.includes("Invalid JSON") ? 400 : 500;
      return errorResponse(msg, status);
    }
  },
};
