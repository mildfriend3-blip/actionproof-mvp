"""End-to-end API integration, IAM, and RBAC tests for ActionProof."""

from __future__ import annotations

from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import pytest

from app import deps
from app.crypto.signing import Ed25519KeyManager
from app.database.db import get_connection, init_db
from app.main import app


def _login_headers(tc: TestClient, identifier: str, password: str) -> dict[str, str]:
    resp = tc.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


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
        cfo_headers = _login_headers(tc, "AP-CFO-001", "Elena@ActionProof#2026")
        yield tc, db_file, cfo_headers

    app.dependency_overrides.clear()


def test_unauthenticated_requests_rejected_and_no_public_user_listing(client):
    tc, _, _ = client
    assert tc.get("/api/dashboard/stats").status_code == 401
    assert tc.get("/api/actions").status_code == 401
    assert tc.get("/api/approvals").status_code == 401
    assert tc.get("/api/receipts").status_code == 401
    assert tc.get("/api/users").status_code == 401
    assert tc.get("/api/auth/personas").status_code == 404
    assert tc.get("/api/health").status_code == 200
    assert tc.get("/api/crypto/public-key").status_code == 200


def test_corporate_iam_provisioning_login_and_suspension(client):
    tc, _, cfo_headers = client
    # Login via email also works
    acc_headers = _login_headers(tc, "priya.nair@actionproof.io", "Priya@ActionProof#2026")
    # Non-admin cannot access /api/users
    assert tc.get("/api/users", headers=acc_headers).status_code == 403

    # CFO provisions a new corporate account
    created = tc.post(
        "/api/users",
        headers=cfo_headers,
        json={
            "account_id": "AP-ACC-099",
            "email": "neha.kapoor@actionproof.io",
            "name": "Neha Kapoor",
            "role": "accounts_dept",
            "department": "Accounts Payable EMEA",
            "max_approval_usd": 50000,
            "password": "Neha@ActionProof#2026",
        },
    )
    assert created.status_code == 201
    assert created.json()["account_id"] == "AP-ACC-099"
    assert "password_hash" not in created.json()

    # Newly provisioned user signs in with their Company Account ID
    neha_headers = _login_headers(tc, "AP-ACC-099", "Neha@ActionProof#2026")
    me = tc.get("/api/auth/me", headers=neha_headers)
    assert me.status_code == 200
    assert me.json()["email"] == "neha.kapoor@actionproof.io"

    # Suspending account immediately revokes access
    susp = tc.put(
        "/api/users/AP-ACC-099",
        headers=cfo_headers,
        json={"status": "suspended"},
    )
    assert susp.status_code == 200
    assert tc.get("/api/auth/me", headers=neha_headers).status_code == 401
    assert (
        tc.post(
            "/api/auth/login",
            json={"identifier": "AP-ACC-099", "password": "Neha@ActionProof#2026"},
        ).status_code
        == 401
    )


def test_scenario_1_allow_creates_signed_receipt(client):
    tc, _, headers = client
    resp = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 10000,
            "currency": "USD",
            "description": "Monthly freight invoice settlement",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["action"]["decision"] == "ALLOW"
    assert data["action"]["execution_status"] == "EXECUTED_SIMULATED"
    assert data["receipt"] is not None
    assert data["receipt"]["payload_hash"] == data["action"]["payload_digest"]

    verify = tc.post(f"/api/receipts/{data['receipt']['id']}/verify", headers=headers)
    assert verify.status_code == 200
    assert verify.json()["verified"] is True


def test_scenario_2_human_approval_sign_and_replay_prevention(client):
    tc, _, cfo_headers = client
    emp_headers = _login_headers(tc, "AP-EMP-005", "Jordan@ActionProof#2026")
    tech_headers = _login_headers(tc, "AP-ENG-004", "Arjun@ActionProof#2026")
    acc_headers = _login_headers(tc, "AP-ACC-002", "Priya@ActionProof#2026")

    resp = tc.post(
        "/api/actions/submit",
        headers=emp_headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 75000,
            "currency": "USD",
            "description": "Regional distribution hub settlement",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["action"]["decision"] == "REQUIRE_HUMAN"
    assert data["action"]["execution_status"] == "PENDING_HUMAN_APPROVAL"
    approval_id = data["approval"]["id"]

    assert (
        tc.post(
            f"/api/approvals/{approval_id}/approve",
            headers=emp_headers,
            json={"confirmation": True},
        ).status_code
        == 403
    )
    assert (
        tc.post(
            f"/api/approvals/{approval_id}/approve",
            headers=tech_headers,
            json={"confirmation": True},
        ).status_code
        == 403
    )

    approved = tc.post(
        f"/api/approvals/{approval_id}/approve",
        headers=acc_headers,
        json={"confirmation": True, "note": "Verified PO match"},
    )
    assert approved.status_code == 200
    app_data = approved.json()
    assert app_data["approval"]["status"] == "APPROVED"
    assert app_data["approval"]["reviewer_email"] == "priya.nair@actionproof.io"
    assert app_data["receipt"]["id"].startswith("RCP-")

    replay = tc.post(
        f"/api/approvals/{approval_id}/approve",
        headers=cfo_headers,
        json={"confirmation": True},
    )
    assert replay.status_code == 409


def test_rbac_role_permissions_across_departments(client):
    tc, _, cfo_headers = client
    emp_headers = _login_headers(tc, "AP-EMP-005", "Jordan@ActionProof#2026")
    acc_headers = _login_headers(tc, "AP-ACC-002", "Priya@ActionProof#2026")
    tech_headers = _login_headers(tc, "AP-ENG-004", "Arjun@ActionProof#2026")

    for h in (emp_headers, acc_headers, tech_headers):
        assert (
            tc.put(
                "/api/policies/FIN-09",
                headers=h,
                json={"auto_approve_limit": 50000.0},
            ).status_code
            == 403
        )

    assert (
        tc.put(
            "/api/agents/ap-finance-agent-04",
            headers=emp_headers,
            json={"status": "disabled"},
        ).status_code
        == 403
    )
    assert (
        tc.put(
            "/api/agents/ap-finance-agent-04",
            headers=tech_headers,
            json={"status": "disabled"},
        ).status_code
        == 200
    )
    assert (
        tc.put(
            "/api/agents/ap-finance-agent-04",
            headers=cfo_headers,
            json={"status": "active"},
        ).status_code
        == 200
    )

    assert (
        tc.put(
            "/api/policies/FIN-09",
            headers=cfo_headers,
            json={"human_approval_max_limit": 200000.0},
        ).status_code
        == 200
    )
    high_val = tc.post(
        "/api/actions/submit",
        headers=emp_headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 150000,
            "currency": "USD",
            "description": "High-value CFO escalation",
            "requested_operation": "disburse_ach_payment",
        },
    )
    apr_high = high_val.json()["approval"]["id"]

    assert (
        tc.post(
            f"/api/approvals/{apr_high}/approve",
            headers=acc_headers,
            json={"confirmation": True},
        ).status_code
        == 403
    )
    assert (
        tc.post(
            f"/api/approvals/{apr_high}/approve",
            headers=cfo_headers,
            json={"confirmation": True},
        ).status_code
        == 200
    )


def test_scenario_3_and_4_blocked_actions(client):
    tc, _, headers = client
    r3 = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Unknown Supplier",
            "amount": 5000,
            "currency": "USD",
            "description": "Unverified vendor payment",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert r3.status_code == 201
    assert r3.json()["action"]["decision"] == "BLOCK"
    assert r3.json()["action"]["triggered_rule_id"] == "RULE-FIN-09-VENDOR-ALLOWLIST"

    r4 = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 150000,
            "currency": "USD",
            "description": "Excessive payment over cap",
            "requested_operation": "disburse_ach_payment",
        },
    )
    assert r4.status_code == 201
    assert r4.json()["action"]["decision"] == "BLOCK"
    assert r4.json()["action"]["triggered_rule_id"] == "RULE-FIN-09-MAX-CAP"


def test_scenario_5_tamper_detection_on_receipt(client):
    tc, _, headers = client
    resp = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 10000,
            "currency": "USD",
            "description": "Tamper integrity check",
            "requested_operation": "disburse_ach_payment",
        },
    )
    receipt = resp.json()["receipt"]
    modified_payload = dict(receipt["canonical_payload"])
    modified_payload["amount"] = 99999.00

    verify_tampered = tc.post(
        f"/api/receipts/{receipt['id']}/verify",
        headers=headers,
        json={"payload": modified_payload},
    )
    assert verify_tampered.status_code == 200
    vdata = verify_tampered.json()
    assert vdata["verified"] is False
    assert vdata["payload_integrity_valid"] is False
    assert vdata["signature_valid"] is False


def test_receipt_append_only_db_trigger_and_policy_audit_history(client):
    tc, db_file, headers = client
    upd = tc.put(
        "/api/policies/FIN-09",
        headers=headers,
        json={"auto_approve_limit": 30000.0},
    )
    assert upd.status_code == 200
    assert upd.json()["auto_approve_limit"] == 30000.0

    audit = tc.get("/api/policies/audit?policy_id=FIN-09", headers=headers)
    assert audit.status_code == 200
    assert any("auto_limit=30000.0" in item["summary"] for item in audit.json())
    assert any("Elena Vance" in item["changed_by"] for item in audit.json())

    conn = sqlite3.connect(str(db_file))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("DELETE FROM receipts")
    conn.close()


def test_human_rejection_and_tamper_before_approval(client):
    tc, db_file, headers = client
    sub = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 60000,
            "currency": "USD",
            "description": "Vendor verification review",
            "requested_operation": "disburse_ach_payment",
        },
    )
    approval_id = sub.json()["approval"]["id"]
    action_id = sub.json()["action"]["id"]

    ciso_headers = _login_headers(tc, "AP-SEC-003", "Marcus@ActionProof#2026")
    rej = tc.post(
        f"/api/approvals/{approval_id}/reject",
        headers=ciso_headers,
        json={"reason": "Duplicate invoice detected by security audit"},
    )
    assert rej.status_code == 200
    assert rej.json()["approval"]["status"] == "REJECTED"

    replay_approve = tc.post(
        f"/api/approvals/{approval_id}/approve",
        headers=headers,
        json={"confirmation": True},
    )
    assert replay_approve.status_code == 409
    assert tc.get(f"/api/actions/{action_id}", headers=headers).json()["execution_status"] == "REJECTED_BY_HUMAN"

    sub2 = tc.post(
        "/api/actions/submit",
        headers=headers,
        json={
            "agent_id": "ap-finance-agent-04",
            "action_type": "Supplier payment",
            "recipient": "Apex Logistics Inc.",
            "amount": 90000,
            "currency": "USD",
            "description": "Integrity verification before approval",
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

    assert (
        tc.post(
            f"/api/approvals/{apr2}/approve",
            headers=headers,
            json={"confirmation": True},
        ).status_code
        == 409
    )
