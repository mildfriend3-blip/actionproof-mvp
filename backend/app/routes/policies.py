"""Policy management and policy change audit history endpoints."""

from __future__ import annotations

import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import CorporateUser, require_permission
from app.database import repositories as repo
from app.deps import get_db
from app.models.schemas import (
    PolicyAuditRecord,
    PolicyCreateRequest,
    PolicyRecord,
    PolicyUpdateRequest,
)

router = APIRouter(prefix="/api/policies", tags=["policies"])


@router.get("", response_model=list[PolicyRecord])
def list_policies(
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("policies:read")),
) -> list[PolicyRecord]:
    return repo.list_policies(conn)


@router.get("/audit", response_model=list[PolicyAuditRecord])
def list_policy_audit(
    policy_id: Optional[str] = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("policies:read")),
) -> list[PolicyAuditRecord]:
    return repo.list_policy_audit_history(conn, policy_id=policy_id)


@router.post("", response_model=PolicyRecord, status_code=201)
def create_policy(
    body: PolicyCreateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: CorporateUser = Depends(require_permission("policies:write")),
) -> PolicyRecord:
    if body.id and repo.get_policy(conn, body.id) is not None:
        raise HTTPException(status_code=409, detail=f"Policy '{body.id}' already exists")
    if (
        body.auto_approve_limit is not None
        and body.human_approval_max_limit is not None
        and body.auto_approve_limit > body.human_approval_max_limit
    ):
        raise HTTPException(
            status_code=400,
            detail="auto_approve_limit cannot exceed human_approval_max_limit",
        )
    stamped = body.model_copy(update={"updated_by": f"{user.name} ({user.role_label}) <{user.email}>"})
    return repo.create_policy(conn, stamped)


@router.put("/{policy_id}", response_model=PolicyRecord)
def update_policy(
    policy_id: str,
    body: PolicyUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: CorporateUser = Depends(require_permission("policies:write")),
) -> PolicyRecord:
    existing = repo.get_policy(conn, policy_id)
    if existing is None:
        raise HTTPException(status_code=404, detail=f"Policy '{policy_id}' not found")

    next_auto = body.auto_approve_limit if "auto_approve_limit" in body.model_fields_set else existing.auto_approve_limit
    next_max = body.human_approval_max_limit if "human_approval_max_limit" in body.model_fields_set else existing.human_approval_max_limit
    if next_auto is not None and next_max is not None and next_auto > next_max:
        raise HTTPException(
            status_code=400,
            detail="auto_approve_limit cannot exceed human_approval_max_limit",
        )

    stamped = body.model_copy(update={"updated_by": f"{user.name} ({user.role_label}) <{user.email}>"})
    updated = repo.update_policy(conn, policy_id, stamped)
    assert updated is not None
    return updated
