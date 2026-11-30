"""Tests for canonical JSON serialization, SHA-256 digest binding, and Ed25519 signatures."""

from pathlib import Path
from app.crypto.signing import (
    Ed25519KeyManager,
    build_action_canonical_payload,
    canonicalize_payload,
    compute_sha256_digest,
)


def test_canonical_json_key_order_independent():
    p1 = {"b": 2, "a": 1, "nested": {"y": 10, "x": 5}}
    p2 = {"nested": {"x": 5, "y": 10}, "a": 1, "b": 2}
    assert canonicalize_payload(p1) == canonicalize_payload(p2)
    assert compute_sha256_digest(p1) == compute_sha256_digest(p2)


def test_sha256_detects_any_payload_mutation():
    base = build_action_canonical_payload(
        action_id="ACT-1",
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=10000.00,
        currency="USD",
        description="Invoice payment",
        requested_operation="disburse_ach_payment",
    )
    tampered = dict(base)
    tampered["amount"] = 10000.01
    assert compute_sha256_digest(base) != compute_sha256_digest(tampered)


def test_ed25519_sign_and_verify_roundtrip(tmp_path: Path):
    km = Ed25519KeyManager(tmp_path / "test_key.pem")
    payload = build_action_canonical_payload(
        action_id="ACT-99",
        agent_id="ap-finance-agent-04",
        action_type="Supplier payment",
        recipient="Apex Logistics Inc.",
        amount=75000.0,
        currency="USD",
        description="Freight settlement",
        requested_operation="disburse_ach_payment",
    )
    digest = compute_sha256_digest(payload)
    sig = km.sign_digest(digest)

    assert km.verify_digest_signature(digest, sig) is True
    assert Ed25519KeyManager.verify_with_public_pem(km.public_key_pem(), digest, sig) is True

    # Tampered digest fails verification
    tampered = dict(payload)
    tampered["recipient"] = "Attacker Corp"
    tampered_digest = compute_sha256_digest(tampered)
    assert km.verify_digest_signature(tampered_digest, sig) is False
    assert km.verify_digest_signature(digest, "AAAA" + sig[4:]) is False
