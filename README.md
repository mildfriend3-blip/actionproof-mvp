# ActionProof — Enterprise AI Action Authorization Platform

> **AI can decide. You decide what it is allowed to do.**

### **[Launch Live Platform → https://actionproof.mildfriend3-actionproof.workers.dev](https://actionproof.mildfriend3-actionproof.workers.dev)**

ActionProof is an enterprise security control plane that sits between autonomous AI agents and corporate systems. AI agents can propose actions, but cannot hold standing credentials or execute operations directly. Every proposed action is deterministically evaluated against corporate policy, cryptographically bound with SHA-256, authorized via human-in-the-loop separation of duties when required, and recorded in an append-only Ed25519-signed receipt ledger.

---

## Core Architecture

- **Zero Standing Credentials:** Autonomous agents never possess ERP, banking, or CRM credentials. They submit structured action proposals to the ActionProof Gateway.
- **Deterministic Policy Engine:** Rule-by-rule evaluation (`ALLOW`, `REQUIRE_HUMAN`, `BLOCK`) independent of any LLM, enforcing agent status, RBAC action scope, restricted operations, approved vendor allowlists, and spending thresholds.
- **Corporate Identity & Access Management (IAM / RBAC):** Every corporate employee receives a unique company-issued **Account ID** (`AP-CFO-001`, `AP-ACC-002`, etc.), departmental role, and financial approval ceiling stored in SQLite / Cloudflare D1 with salted PBKDF2-SHA256 password verification and HMAC-SHA256 signed session tokens.
- **SHA-256 Canonical Payload Binding:** Action payloads are deterministically serialized (`sort_keys=True`, compact JSON) and bound to a SHA-256 digest before authorization and signing.
- **Ed25519 Digital Signatures:** Server-side Ed25519 private keys sign authorized and audited action digests. Private keys never leave the server; public keys are exposed via `/api/crypto/public-key` for independent verification and tamper detection.
- **Human Approval Center & Replay Protection:** Escalated actions remain locked in `PENDING_HUMAN_APPROVAL` until an authorized reviewer (`CFO`, `CISO`, or `Accounts Dept` within authority limits) approves or rejects. Single-use atomic transitions prevent approval replay.
- **Isolated Execution Adapter:** Authorized actions dispatch exclusively through an isolated execution adapter with zero direct external bank/ERP side effects.

---

## Repository Structure

```text
actionproof-mvp/
├── backend/                 # Python FastAPI + SQLite + cryptography (Ed25519)
│   ├── app/
│   │   ├── auth.py          # PBKDF2-SHA256 corporate IAM + HMAC-SHA256 session tokens
│   │   ├── crypto/          # Canonical JSON, SHA-256 binding, Ed25519 signing/verification
│   │   ├── database/        # SQLite schema, append-only triggers, repositories
│   │   ├── execution/       # Isolated execution adapter
│   │   ├── policy/          # Deterministic policy engine
│   │   └── routes/          # REST API endpoints
│   └── tests/               # Pytest unit, IAM, RBAC, and integration suite (18 tests)
├── frontend/                # React + TypeScript + Vite + Tailwind CSS + Recharts
└── cloudflare-worker/       # Cloudflare Workers + D1 (SQLite) + Web Crypto Ed25519 deployment
```

---

## Running Locally

### 1. Backend (Python / FastAPI)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend (React / Vite)

```bash
cd frontend
npm install
npm run dev
```

Dashboard: `http://127.0.0.1:5173`

### 3. Automated Test Suite

```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

---

## REST API Reference

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Authenticate via Company Account ID or email + password |
| `GET` | `/api/auth/me` | Authenticated | Return current corporate identity & permissions |
| `GET / POST / PUT` | `/api/users` | `CFO`, `CISO` | List, provision, suspend, or activate corporate accounts |
| `POST` | `/api/actions/evaluate` | `actions:propose` | Dry-run deterministic policy evaluation + SHA-256 digest |
| `POST` | `/api/actions/submit` | `actions:propose` | Evaluate, bind digest, and route to execution, approval, or block |
| `GET` | `/api/actions` | `actions:read` | List and inspect evaluated actions |
| `GET` | `/api/approvals` | Authenticated | List human approval queue (`PENDING`, `APPROVED`, `REJECTED`) |
| `POST` | `/api/approvals/{id}/approve` | `CFO`, `CISO`, `Accounts` | Verify digest, sign with Ed25519, enforce cap & replay protection |
| `POST` | `/api/approvals/{id}/reject` | `CFO`, `CISO`, `Accounts` | Reject pending request with reason and signed rejection receipt |
| `GET` | `/api/receipts` | `receipts:read` | Query append-only cryptographic receipt ledger |
| `POST` | `/api/receipts/{id}/verify` | `receipts:verify` | Verify SHA-256 payload integrity & Ed25519 signature |
| `GET / POST / PUT` | `/api/policies` | `CFO`, `CISO` (write) | Manage policies, thresholds, vendor allowlists & audit history |
| `GET / POST / PUT` | `/api/agents` | `Tech Eng`, `CFO`, `CISO` | Register, edit, enable, or disable AI agents |
| `GET` | `/api/dashboard/stats` | Authenticated | Real-time telemetry, charts, and risk metrics |
| `GET` | `/api/crypto/public-key` | Public | Ed25519 public key PEM & fingerprint |
