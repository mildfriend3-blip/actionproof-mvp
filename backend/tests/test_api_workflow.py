"""End-to-end API integration tests for ActionProof."""

from __future__ import annotations

from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import pytest

from app import deps
from app.crypto.signing import Ed25519KeyManager
from app.database.db import get_connection, init_db
from app.main import app


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_actionproof.db"
    key_file = tmp_path / "test_ed25519.pem"
    km = Ed25519KeyManager(key_file)
    init_db(db_file, km)

    def override_get_db():
        conn = get_connection(db_file)
        try:
            yield conn
        finally:
            conn.close()

    def override_get_key_manager():
        return km

    app.dependency_overrides[deps.get_db] = override_get_db
    app.dependency_overrides[deps.get_key_manager] = override_get_key_manager

    with TestClient(app) as tc:
        yield tc, db_file

    app.dependency_overrides.clear()


def test_scenario_1_allow_creates_signed_receipt(client):
    tc, _ = client
    resp = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 10000,
            "currency": "USD",
            "description": "Scenario 1 automatic payment",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["action"]["decision"] == "ALLOW"
    assert data["action"]["execution_status"] == "EXECUTED_SIMULATED"
    assert data["receipt"] is not None
    assert data["receipt"]["payload_hash"] == data["action"]["payload_digest"]

    verify = tc.post(f"/api/receipts/{data['receipt']['id']}/verify")
    assert verify.status_code == 200
    assert verify.json()["verified"] is True


def test_scenario_2_human_approval_sign_and_replay_prevention(client):
    tc, _ = client
    resp = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 75000,
            "currency": "USD",
            "description": "Scenario 2 escalated payment",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["action"]["decision"] == "REQUIRE_HUMAN"
    assert data["action"]["execution_status"] == "PENDING_HUMAN_APPROVAL"
    assert data["receipt"] is None
    approval_id = data["approval"]["id"]

    # Unauthorized reviewer is rejected
    unauth = tc.post(
        f"/api/approvals/{approval_id}/approve",
        json={"reviewer_email": "attacker@evil.com", "confirmation": True},
    )
    assert unauth.status_code == 403

    # Authorized approval executes and issues cryptographic receipt
    approved = tc.post(
        f"/api/approvals/{approval_id}/approve",
        json={
            "reviewer_email": "elena.vance@actionproof.demo",
            "confirmation": True,
            "note": "Verified PO match",
        },
    )
    assert approved.status_code == 200
    app_data = approved.json()
    assert app_data["approval"]["status"] == "APPROVED"
    assert app_data["receipt"]["id"].startswith("RCP-")
    assert app_data["execution_result"]["status"] == "SIMULATED_SUCCESS"

    # Approval replay attempt must fail with 409 Conflict
    replay = tc.post(
        f"/api/approvals/{approval_id}/approve",
        json={"reviewer_email": "elena.vance@actionproof.demo", "confirmation": True},
    )
    assert replay.status_code == 409


def test_scenario_3_and_4_blocked_actions(client):
    tc, _ = client
    r3 = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Unknown Supplier",
            "amount": 5000,
            "currency": "USD",
            "description": "Scenario 3 unknown vendor",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert r3.status_code == 201
    assert r3.json()["action"]["decision"] == "BLOCK"
    assert r3.json()["action"]["triggered_rule_id"] == "RULE-FIN-09-VENDOR-ALLOWLIST"

    r4 = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 150000,
            "currency": "USD",
            "description": "Scenario 4 excessive payment",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert r4.status_code == 201
    assert r4.json()["action"]["decision"] == "BLOCK"
    assert r4.json()["action"]["triggered_rule_id"] == "RULE-FIN-09-MAX-CAP"


def test_scenario_5_tamper_detection_on_receipt(client):
    tc, _ = client
    resp = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 10000,
            "currency": "USD",
            "description": "Scenario 5 tamper test",
            "requested_operation": "disburse_ach_payment",
        },
    )
    receipt = resp.json()["receipt"]
    modified_payload = dict(receipt["canonical_payload"])
    modified_payload["amount"] = 99999.00

    verify_tampered = tc.post(
        f"/api/receipts/{receipt['id']}/verify",
        json={"payload": modified_payload},
    )
    assert verify_tampered.status_code == 200
    vdata = verify_tampered.json()
    assert vdata["verified"] is False
    assert vdata["payload_integrity_valid"] is False
    assert vdata["signature_valid"] is False


def test_receipt_append_only_db_trigger_and_policy_audit_history(client):
    tc, db_file = client
    # Update FIN-09 threshold and verify policy audit history records it
    upd = tc.put(
        "/api/policies/FIN-09",
        json={"auto_approve_limit": 30000.0, "updated_by": "ciso@actionproof.demo"},
    )
    assert upd.status_code == 200
    assert upd.json()["auto_approve_limit"] == 30000.0

    audit = tc.get("/api/policies/audit?policy_id=FIN-09")
    assert audit.status_code == 200
    assert any("auto_limit=30000.0" in item["summary"] for item in audit.json())

    # Verify SQLite trigger prevents deleting or updating receipts
    conn = sqlite3.connect(str(db_file))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("DELETE FROM receipts")
    conn.close()


def test_human_rejection_and_live_threshold_reconfiguration(client):
    tc, db_file = client
    # Submit an action requiring human approval
    sub = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 60000,
            "currency": "USD",
            "description": "Test rejection flow",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert sub.status_code == 201
    approval_id = sub.json()["approval"]["id"]
    action_id = sub.json()["action"]["id"]

    # Reject with reason
    rej = tc.post(
        f"/api/approvals/{approval_id}/reject",
        json={
            "reviewer_email": "marcus.chen@actionproof.demo",
            "reason": "Duplicate invoice detected by security audit",
        },
    )
    assert rej.status_code == 200
    assert rej.json()["approval"]["status"] == "REJECTED"
    assert rej.json()["receipt"]["id"].startswith("RCP-")

    # Cannot approve after rejection (replay prevention)
    replay_approve = tc.post(
        f"/api/approvals/{approval_id}/approve",
        json={"reviewer_email": "marcus.chen@actionproof.demo", "confirmation": True},
    )
    assert replay_approve.status_code == 409

    # Verify action status shows REJECTED_BY_HUMAN and was never executed
    act = tc.get(f"/api/actions/{action_id}").json()
    assert act["execution_status"] == "REJECTED_BY_HUMAN"

    # Now raise FIN-09 auto_approve_limit to $80,000 and verify $75,000 becomes ALLOW
    tc.put(
        "/api/policies/FIN-09",
        json={"auto_approve_limit": 80000.0, "updated_by": "elena.vance@actionproof.demo"},
    )
    eval_after = tc.post(
        "/api/actions/evaluate",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 75000,
            "currency": "USD",
            "description": "Re-evaluate after policy threshold update",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert eval_after.status_code == 200
    assert eval_after.json()["evaluation"]["decision"] == "ALLOW"

    # Tampered stored action payload must fail approval integrity verification
    sub2 = tc.post(
        "/api/actions/submit",
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 90000,
            "currency": "USD",
            "description": "Tamper before approval test",
            "requested_operation": "disburse_ach_payment",
        },
    )
    apr2 = sub2.json()["approval"]["id"]
    act2 = sub2.json()["action"]["id"]
    conn = sqlite3.connect(str(db_file))
    conn.execute(
        "UPDATE actions SET canonical_payload_json = ? WHERE id = ?",
        ('{"amount": 900000.0, "recipient": "Attacker"}', act2),
    )
    conn.commit()
    conn.close()

    tampered_approve = tc.post(
        f"/api/approvals/{apr2}/approve",
        json={"reviewer_email": "elena.vance@actionproof.demo", "confirmation": True},
    )
    assert tampered_approve.status_code == 409

