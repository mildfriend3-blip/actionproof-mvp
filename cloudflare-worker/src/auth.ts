export type CorporateRole =
  | "cfo"
  | "security_admin"
  | "accounts_dept"
  | "technical_ops"
  | "employee";

export interface CorporateUser {
  account_id: string;
  email: string;
  name: string;
  role: CorporateRole;
  role_label: string;
  department: string;
  status: "active" | "suspended";
  max_approval_usd: number;
  permissions: string[];
  created_at?: string;
  updated_at?: string;
}

export const ROLE_PERMISSIONS: Record<CorporateRole, string[]> = {
  cfo: [
    "actions:read",
    "actions:propose",
    "approvals:read",
    "approvals:decide",
    "receipts:read",
    "receipts:verify",
    "policies:read",
    "policies:write",
    "agents:read",
    "agents:write",
    "users:read",
    "users:write",
  ],
  security_admin: [
    "actions:read",
    "actions:propose",
    "approvals:read",
    "approvals:decide",
    "receipts:read",
    "receipts:verify",
    "policies:read",
    "policies:write",
    "agents:read",
    "agents:write",
    "users:read",
    "users:write",
  ],
  accounts_dept: [
    "actions:read",
    "actions:propose",
    "approvals:read",
    "approvals:decide",
    "receipts:read",
    "receipts:verify",
    "policies:read",
    "agents:read",
  ],
  technical_ops: [
    "actions:read",
    "actions:propose",
    "approvals:read",
    "receipts:read",
    "receipts:verify",
    "policies:read",
    "agents:read",
    "agents:write",
  ],
  employee: [
    "actions:read",
    "actions:propose",
    "receipts:read",
    "receipts:verify",
    "policies:read",
    "agents:read",
  ],
};

export const ROLE_LABELS: Record<CorporateRole, string> = {
  cfo: "Chief Financial Officer (CFO)",
  security_admin: "Chief Information Security Officer (CISO)",
  accounts_dept: "Accounts & Treasury Manager",
  technical_ops: "Principal Platform Engineer",
  employee: "Corporate Employee",
};

const encoder = new TextEncoder();
const TOKEN_TTL_SECONDS = 60 * 60 * 12;

function b64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64UrlDecode(str: string): Uint8Array | null {
  try {
    const pad = "=".repeat((4 - (str.length % 4)) % 4);
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashPasswordPbkdf2(password: string, salt: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function rowToCorporateUser(row: Record<string, unknown>): CorporateUser {
  const role = String(row.role) as CorporateRole;
  return {
    account_id: String(row.account_id),
    email: String(row.email),
    name: String(row.name),
    role,
    role_label: String(row.role_label),
    department: String(row.department),
    status: String(row.status) as "active" | "suspended",
    max_approval_usd: Number(row.max_approval_usd),
    permissions: ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.employee,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

async function deriveHmacKey(secretSeed: string): Promise<CryptoKey> {
  const seedHash = await crypto.subtle.digest("SHA-256", encoder.encode(`${secretSeed}:session-hmac`));
  return crypto.subtle.importKey(
    "raw",
    seedHash,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function verifyDbCredentials(
  db: D1Database,
  identifier: string,
  password: string
): Promise<CorporateUser | null> {
  const ident = identifier.trim();
  const row = await db
    .prepare(
      "SELECT * FROM users WHERE lower(email) = lower(?) OR upper(account_id) = upper(?)"
    )
    .bind(ident, ident)
    .first();
  if (!row) return null;
  if (String(row.status) !== "active") return null;
  const computed = await hashPasswordPbkdf2(password, String(row.password_salt));
  if (!constantTimeEqual(computed, String(row.password_hash))) return null;
  return rowToCorporateUser(row as Record<string, unknown>);
}

export async function issueSessionToken(user: CorporateUser, secretSeed: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.account_id,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const payloadB64 = b64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await deriveHmacKey(secretSeed);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  return `${payloadB64}.${b64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifySessionToken(
  db: D1Database,
  token: string,
  secretSeed: string
): Promise<CorporateUser | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const sigBytes = b64UrlDecode(sigB64);
  if (!sigBytes) return null;
  try {
    const key = await deriveHmacKey(secretSeed);
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(payloadB64));
    if (!valid) return null;
    const payloadBytes = b64UrlDecode(payloadB64);
    if (!payloadBytes) return null;
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      sub?: string;
      exp?: number;
    };
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    const row = await db
      .prepare("SELECT * FROM users WHERE account_id = ? AND status = 'active'")
      .bind(String(payload.sub || ""))
      .first();
    return row ? rowToCorporateUser(row as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
