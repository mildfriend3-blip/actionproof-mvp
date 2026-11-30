"""Isolated simulated execution adapter.

This module intentionally does NOT connect to any external ERP, banking, CRM,
or cloud infrastructure. It provides deterministic simulated execution responses
only after ActionProof authorization & signature verification succeed.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from typing import Any


def execute_simulated_action(
    *,
    action_id: str,
    agent_id: str,
    action_type: str,
    recipient: str,
    amount: float,
    currency: str,
    requested_operation: str,
    payload_digest: str,
    signature: str,
) -> dict[str, Any]:
    """Execute an authorized action inside an isolated sandbox simulator."""
    executed_at = datetime.now(timezone.utc).isoformat()
    sim_tx_seed = f"{action_id}:{payload_digest}:{executed_at}"
    sim_tx_ref = "SIM-TX-" + hashlib.sha256(sim_tx_seed.encode("utf-8")).hexdigest()[:12].upper()

    return {
        "mode": "ISOLATED_SIMULATION_ADAPTER",
        "status": "SIMULATED_SUCCESS",
        "simulation_reference": sim_tx_ref,
        "action_id": action_id,
        "agent_id": agent_id,
        "action_type": action_type,
        "recipient": recipient,
        "amount": round(float(amount), 2),
        "currency": currency.upper(),
        "requested_operation": requested_operation,
        "verified_digest": payload_digest,
        "signature_prefix": signature[:24] + "...",
        "executed_at": executed_at,
        "notice": "Executed inside isolated simulation adapter only. No external system or financial ledger was modified.",
    }
