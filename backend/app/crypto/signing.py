"""Cryptographic utilities: canonical JSON serialization, SHA-256 digest binding, and Ed25519 signatures."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

from app.config import KEY_PATH


def canonicalize_payload(payload: dict[str, Any]) -> str:
    """Serialize a dictionary deterministically using sorted keys and compact separators."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def compute_sha256_digest(payload: dict[str, Any]) -> str:
    """Compute a lowercase hex SHA-256 digest over the canonical JSON representation."""
    canonical = canonicalize_payload(payload)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_action_canonical_payload(
    *,
    action_id: str,
    agent_id: str,
    action_type: str,
    recipient: str,
    amount: float,
    currency: str,
    description: str,
    requested_operation: str,
) -> dict[str, Any]:
    """Construct the exact canonical payload bound by SHA-256 and signed via Ed25519."""
    return {
        "action_id": action_id,
        "agent_id": agent_id,
        "action_type": action_type,
        "recipient": recipient,
        "amount": round(float(amount), 2),
        "currency": currency.upper(),
        "description": description,
        "requested_operation": requested_operation,
    }


class Ed25519KeyManager:
    """Manages a server-side development Ed25519 keypair. Private key never leaves the backend."""

    def __init__(self, key_path: Path = KEY_PATH) -> None:
        self._key_path = key_path
        self._private_key = self._load_or_create_key()
        self._public_key = self._private_key.public_key()

    def _load_or_create_key(self) -> Ed25519PrivateKey:
        self._key_path.parent.mkdir(parents=True, exist_ok=True)
        if self._key_path.exists():
            pem_bytes = self._key_path.read_bytes()
            loaded = serialization.load_pem_private_key(pem_bytes, password=None)
            if not isinstance(loaded, Ed25519PrivateKey):
                raise ValueError("Stored key is not an Ed25519 private key")
            return loaded

        private_key = Ed25519PrivateKey.generate()
        pem = private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        self._key_path.write_bytes(pem)
        return private_key

    def sign_digest(self, digest_hex: str) -> str:
        """Sign an exact SHA-256 hex digest string using the server-side Ed25519 private key."""
        signature_bytes = self._private_key.sign(digest_hex.encode("utf-8"))
        return base64.b64encode(signature_bytes).decode("ascii")

    def verify_digest_signature(self, digest_hex: str, signature_b64: str) -> bool:
        """Verify an Ed25519 signature over a SHA-256 hex digest string."""
        try:
            signature_bytes = base64.b64decode(signature_b64.encode("ascii"), validate=True)
            self._public_key.verify(signature_bytes, digest_hex.encode("utf-8"))
            return True
        except (InvalidSignature, ValueError):
            return False

    def public_key_pem(self) -> str:
        """Return the public key in PEM format (safe to expose to clients)."""
        return self._public_key.public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode("ascii")

    def public_key_fingerprint(self) -> str:
        """Return a short SHA-256 fingerprint of the public key DER bytes."""
        der = self._public_key.public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        return hashlib.sha256(der).hexdigest()[:16]

    @staticmethod
    def verify_with_public_pem(public_pem: str, digest_hex: str, signature_b64: str) -> bool:
        """Independently verify a signature using a PEM-encoded Ed25519 public key."""
        try:
            pub = serialization.load_pem_public_key(public_pem.encode("ascii"))
            if not isinstance(pub, Ed25519PublicKey):
                return False
            sig = base64.b64decode(signature_b64.encode("ascii"), validate=True)
            pub.verify(sig, digest_hex.encode("utf-8"))
            return True
        except (InvalidSignature, ValueError):
            return False
