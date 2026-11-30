"""Agent directory management endpoints."""

from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, HTTPException

from app.auth import CorporateUser, require_permission
from app.database import repositories as repo
from app.deps import get_db
from app.models.schemas import AgentCreateRequest, AgentRecord, AgentUpdateRequest

router = APIRouter(prefix="/api/agents", tags=["agents"])


@router.get("", response_model=list[AgentRecord])
def list_agents(
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("agents:read")),
) -> list[AgentRecord]:
    return repo.list_agents(conn)


@router.post("", response_model=AgentRecord, status_code=201)
def create_agent(
    body: AgentCreateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("agents:write")),
) -> AgentRecord:
    if repo.get_agent(conn, body.id) is not None:
        raise HTTPException(status_code=409, detail=f"Agent '{body.id}' already exists")
    return repo.create_agent(conn, body)


@router.put("/{agent_id}", response_model=AgentRecord)
def update_agent(
    agent_id: str,
    body: AgentUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    _user: CorporateUser = Depends(require_permission("agents:write")),
) -> AgentRecord:
    updated = repo.update_agent(conn, agent_id, body)
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Agent '{agent_id}' not found")
    return updated
