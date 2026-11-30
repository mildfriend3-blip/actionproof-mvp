export interface CorporateUser {
  id: string;
  email: string;
  name: string;
  role: "cfo" | "accounts_dept" | "security_admin" | "technical_ops" | "employee";
  role_label: string;
  department: string;
  max_approval_usd: number;
  permissions: string[];
  description: string;
  demo_passcode: string;
}

export const CORPORATE_USERS: Record<string, CorporateUser> = {
  "elena.vance@actionproof.corp": {
    id: "USR-CFO-01",
    email: "elena.vance@actionproof.corp",
    name: "Elena Vance",
    role: "cfo",
    role_label: "Chief Financial Officer (CFO)",
    department: "Executive Finance",
    max_approval_usd: 500000,
    permissions: [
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
    ],
    description:
      "Full executive financial authority up to $500,000, policy governance, and audit oversight.",
    demo_passcode: "ActionProof!CFO2026",
  },
  "priya.nair@actionproof.corp": {
    id: "USR-ACC-02",
    email: "priya.nair@actionproof.corp",
    name: "Priya Nair",
    role: "accounts_dept",
    role_label: "Accounts & Treasury Manager",
    department: "Accounts Department",
    max_approval_usd: 100000,
    permissions: [
      "actions:read",
      "actions:propose",
      "approvals:read",
      "approvals:decide",
      "receipts:read",
      "receipts:verify",
      "policies:read",
      "agents:read",
    ],
    description:
      "Can review and approve escalated disbursements up to $100,000; cannot alter enterprise policies.",
    demo_passcode: "ActionProof!ACC2026",
  },
  "marcus.chen@actionproof.corp": {
    id: "USR-SEC-03",
    email: "marcus.chen@actionproof.corp",
    name: "Marcus Chen",
    role: "security_admin",
    role_label: "CISO / Security Governance",
    department: "Corporate Security (SecOps)",
    max_approval_usd: 500000,
    permissions: [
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
    ],
    description:
      "Full security & policy governance, agent kill-switch control, and high-risk approval authority.",
    demo_passcode: "ActionProof!SEC2026",
  },
  "arjun.mehta@actionproof.corp": {
    id: "USR-TECH-04",
    email: "arjun.mehta@actionproof.corp",
    name: "Arjun Mehta",
    role: "technical_ops",
    role_label: "Principal AI Platform Engineer",
    department: "Corporate Technical / Engineering",
    max_approval_usd: 0,
    permissions: [
      "actions:read",
      "actions:propose",
      "approvals:read",
      "receipts:read",
      "receipts:verify",
      "policies:read",
      "agents:read",
      "agents:write",
    ],
    description:
      "Can register/configure AI agents, run simulations, and verify cryptographic receipts; blocked from approving payments (separation of duties).",
    demo_passcode: "ActionProof!TECH2026",
  },
  "jordan.taylor@actionproof.corp": {
    id: "USR-EMP-05",
    email: "jordan.taylor@actionproof.corp",
    name: "Jordan Taylor",
    role: "employee",
    role_label: "Corporate Employee (Requester)",
    department: "Procurement & Operations",
    max_approval_usd: 0,
    permissions: [
      "actions:read",
      "actions:propose",
      "receipts:read",
      "receipts:verify",
      "policies:read",
      "agents:read",
    ],
    description:
      "Can submit simulated agent proposals and inspect audit receipts; read-only on policies/agents and blocked from approval actions.",
    demo_passcode: "ActionProof!EMP2026",
  },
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

export function verifyCredentials(email: string, password: string): CorporateUser | null {
  const user = CORPORATE_USERS[email.trim().toLowerCase()];
  if (!user) return null;
  if (!constantTimeEqual(password, user.demo_passcode)) return null;
  return user;
}

export function userToPublic(user: CorporateUser) {
  const { demo_passcode: _ignored, ...rest } = user;
  void _ignored;
  return rest;
}

export async function issueSessionToken(user: CorporateUser, secretSeed: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.email,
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
    return CORPORATE_USERS[(payload.sub || "").toLowerCase()] || null;
  } catch {
    return null;
  }
}
