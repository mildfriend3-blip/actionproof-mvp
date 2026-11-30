const encoder = new TextEncoder();

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortObjectKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministic canonical JSON matching Python's json.dumps(..., sort_keys=True, separators=(",", ":"))
 */
export function canonicalizePayload(payload: Record<string, unknown>): string {
  return JSON.stringify(sortObjectKeys(payload));
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array | null {
  try {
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

export async function computeSha256Digest(payload: Record<string, unknown>): Promise<string> {
  const canonical = canonicalizePayload(payload);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(canonical));
  return bytesToHex(digest);
}

export function buildActionCanonicalPayload(input: {
  action_id: string;
  agent_id: string;
  action_type: string;
  recipient: string;
  amount: number;
  currency: string;
  description: string;
  requested_operation: string;
}): Record<string, unknown> {
  return {
    action_id: input.action_id,
    agent_id: input.agent_id,
    action_type: input.action_type,
    recipient: input.recipient,
    amount: Math.round(Number(input.amount) * 100) / 100,
    currency: input.currency.toUpperCase(),
    description: input.description,
    requested_operation: input.requested_operation,
  };
}

export interface Ed25519KeyContext {
  signDigest: (digestHex: string) => Promise<string>;
  verifyDigestSignature: (digestHex: string, signatureB64: string) => Promise<boolean>;
  publicKeyPem: string;
  publicKeyFingerprint: string;
}

export async function loadEd25519Keys(privateJwkJson: string): Promise<Ed25519KeyContext> {
  const privateJwk = JSON.parse(privateJwkJson) as JsonWebKey;
  const publicJwk: JsonWebKey = {
    kty: privateJwk.kty,
    crv: privateJwk.crv,
    x: privateJwk.x,
    ext: true,
  };

  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "Ed25519" },
    false,
    ["sign"]
  );

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "Ed25519" },
    true,
    ["verify"]
  );

  const spkiBuffer = (await crypto.subtle.exportKey("spki", publicKey)) as ArrayBuffer;
  const spkiB64 = arrayBufferToBase64(spkiBuffer);
  const pemLines = spkiB64.match(/.{1,64}/g)?.join("\n") ?? spkiB64;
  const publicKeyPem = `-----BEGIN PUBLIC KEY-----\n${pemLines}\n-----END PUBLIC KEY-----\n`;

  const fpDigest = await crypto.subtle.digest("SHA-256", spkiBuffer);
  const publicKeyFingerprint = bytesToHex(fpDigest).slice(0, 16);

  return {
    publicKeyPem,
    publicKeyFingerprint,
    async signDigest(digestHex: string): Promise<string> {
      const sig = await crypto.subtle.sign("Ed25519", privateKey, encoder.encode(digestHex));
      return arrayBufferToBase64(sig);
    },
    async verifyDigestSignature(digestHex: string, signatureB64: string): Promise<boolean> {
      const sigBytes = base64ToUint8Array(signatureB64);
      if (!sigBytes) return false;
      try {
        return await crypto.subtle.verify(
          "Ed25519",
          publicKey,
          sigBytes,
          encoder.encode(digestHex)
        );
      } catch {
        return false;
      }
    },
  };
}
