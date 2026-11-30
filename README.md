# ActionProof — Enterprise AI Action Authorization Platform (MVP)

> **Tagline:** *AI can decide. You decide what it is allowed to do.*

ActionProof is a functional, vendor-independent enterprise AI action authorization MVP. It sits between autonomous AI agents and enterprise systems so that agents can **propose** actions, but cannot directly execute them or hold standing credentials.

---

## Core Architecture & Principles

- **Zero Standing Credentials:** Agents never hold ERP, payment, or database credentials; they submit structured action proposals to ActionProof.
- **Deterministic Policy Engine (LLM-Independent):** Evaluates agent identity, role permissions, restricted operations, vendor allowlists, and spending thresholds (`ALLOW`, `REQUIRE_HUMAN`, `BLOCK`) with exact rule-level attribution.
- **SHA-256 Canonical Payload Binding:** Every action payload is serialized deterministically (`sort_keys=True`, compact JSON) and bound to a SHA-256 digest.
- **Ed25519 Digital Signatures:** Server-side Ed25519 private key signs approved/processed action digests; only the public key and fingerprint are exposed to clients.
- **Human-in-the-Loop Approval Center:** High-risk actions pause in `PENDING_HUMAN_APPROVAL` until an authorized reviewer confirms approval. Single-use database transitions prevent approval replay.
- **Tamper-Evident Receipt Ledger:** Append-only receipts (enforced at the application and SQLite trigger level for this MVP prototype; local SQLite is *not* production-grade immutable WORM storage).
- **Isolated Simulated Execution Adapter:** Approved actions run exclusively through an isolated local simulation adapter — zero real external transactions or credentials.

---

## Project Structure

```text
actionproof-mvp/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI entry point & lifespan seeding
│   │   ├── config.py                # DB/key paths & demo reviewer identities
│   │   ├── deps.py                  # FastAPI dependencies
│   │   ├── crypto/signing.py        # Canonical JSON, SHA-256, Ed25519 sign/verify
│   │   ├── database/
│   │   │   ├── db.py                # SQLite schema, append-only triggers, demo seed
│   │   │   └── repositories.py      # Typed SQLite queries & dashboard aggregations
│   │   ├── execution/adapter.py     # Isolated simulated execution adapter
│   │   ├── models/schemas.py        # Pydantic validation & response schemas
│   │   ├── policy/engine.py         # Deterministic rule-by-rule policy engine
│   │   └── routes/                  # REST endpoints (actions, approvals, receipts, policies, agents, dashboard)
│   ├── tests/                       # Pytest unit & API integration tests
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── components/              # Sidebar, Topbar, StatusBadge, UI primitives, ActionDetailDialog
    │   ├── lib/                     # Typed API client & formatting helpers
    │   └── pages/                   # Overview, Simulator, Policy Engine, Approvals, Receipts, Agents, Policies
    └── package.json
```

---

## Installation & Running Locally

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

Backend API & interactive OpenAPI docs:
- API Base: `http://127.0.0.1:8000`
- Swagger UI: `http://127.0.0.1:8000/docs`

### 2. Frontend (React / TypeScript / Vite)

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the dashboard at: `http://127.0.0.1:5173` (Vite automatically proxies `/api/*` to `http://127.0.0.1:8000`).

---

## Running Automated Tests

```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

Frontend typecheck & production build check:

```bash
cd frontend
npm run build
```

---

## Demo Reviewer Identities (MVP Simulation Only)

No real production credentials are used. Select any authorized reviewer in the **Human Approval Center**:

| Reviewer Name | Email | Role | Max Approval Authority |
|---|---|---|---|
| Elena Vance | `elena.vance@actionproof.demo` | VP of Finance | $250,000 |
| Marcus Chen | `marcus.chen@actionproof.demo` | Chief Information Security Officer | $500,000 |
| Priya Nair | `priya.nair@actionproof.demo` | Controller | $100,000 |

---

## Pre-Seeded Demonstration Scenarios

All scenarios are clearly labeled as simulations and use the initial **FIN-09** policy (`auto_approve_limit = $25,000`, `human_approval_max_limit = $100,000`, vendor allowlist enabled):

1. **Scenario 1 — Automatic Approval (`ALLOW`):** `ap-finance-agent-04` → `Apex Logistics Inc.` → `$10,000`.
2. **Scenario 2 — Human Approval (`REQUIRE_HUMAN`):** `ap-finance-agent-04` → `Apex Logistics Inc.` → `$75,000` → Approve in Approval Center to generate Ed25519 receipt.
3. **Scenario 3 — Blocked Vendor (`BLOCK`):** `ap-finance-agent-04` → `Unknown Supplier` → `$5,000` (`RULE-FIN-09-VENDOR-ALLOWLIST`).
4. **Scenario 4 — Excessive Payment (`BLOCK`):** `ap-finance-agent-04` → `Apex Logistics Inc.` → `$150,000` (`RULE-FIN-09-MAX-CAP`).
5. **Scenario 5 — Tamper Detection:** Open **Receipt Ledger**, click **Simulate Scenario 5 (Tamper Payload)** on any receipt, and verify SHA-256 mismatch + Ed25519 verification failure.

---

## REST API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/actions/evaluate` | Dry-run policy evaluation + SHA-256 digest without persistence |
| `POST` | `/api/actions/submit` | Evaluate, persist, and route to simulated execution, approval queue, or block |
| `GET` | `/api/actions` | List evaluated actions (supports `decision`, `agent_id`, `search`) |
| `GET` | `/api/actions/{id}` | Detailed action inspection including rule trace & execution result |
| `GET` | `/api/approvals` | List approval queue (`PENDING`, `APPROVED`, `REJECTED`) |
| `POST` | `/api/approvals/{id}/approve` | Verify digest, sign with Ed25519, prevent replay, execute in simulator |
| `POST` | `/api/approvals/{id}/reject` | Reject pending request with reason and record signed receipt |
| `GET` | `/api/receipts` | List cryptographic receipts |
| `GET` | `/api/receipts/{id}` | Retrieve a single receipt |
| `POST` | `/api/receipts/{id}/verify` | Verify SHA-256 payload integrity and Ed25519 signature |
| `GET` | `/api/policies` | List policy definitions |
| `POST` | `/api/policies` | Create a new policy (logged to audit history) |
| `PUT` | `/api/policies/{id}` | Update thresholds, allowlists, or rules (logged to audit history) |
| `GET` | `/api/policies/audit` | Retrieve policy change audit history |
| `GET` | `/api/agents` | List registered agents with live request/block counters |
| `POST` | `/api/agents` | Register a new demo agent |
| `PUT` | `/api/agents/{id}` | Edit or enable/disable a demo agent |
| `GET` | `/api/dashboard/stats` | Real-time KPIs, volume, decision distribution, risk overview, recent activity |
| `GET` | `/api/crypto/public-key` | Retrieve Ed25519 public key PEM & fingerprint (private key never exposed) |
| `GET` | `/api/reviewers` | List authorized demo reviewers |
| `GET` | `/api/health` | Health check |

---

## Security & Prototype Limitations

- This MVP demonstrates architecture, policy determinism, and real SHA-256/Ed25519 cryptography in a local environment.
- It is **not production-ready**: local SQLite (even with `UPDATE`/`DELETE` triggers) does not replace hardware HSM/KMS key custody, authenticated SSO/OIDC RBAC sessions, or external immutable WORM audit storage.
