"""FastAPI entry point for ActionProof Enterprise AI Action Authorization Platform."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import DB_PATH
from app.database.db import init_db
from app.deps import get_key_manager
from app.routes import actions, agents, approvals, auth, dashboard, policies, receipts


@asynccontextmanager
async def lifespan(app: FastAPI):
    key_manager = get_key_manager()
    init_db(DB_PATH, key_manager)
    yield


app = FastAPI(
    title="ActionProof API",
    description=(
        "Enterprise AI Action Authorization Platform MVP — deterministic policy evaluation, "
        "SHA-256 payload binding, Ed25519 cryptographic receipts, and human-in-the-loop approval."
    ),
    version="0.1.0-mvp",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict:
    return {
        "status": "ok",
        "service": "actionproof-api",
        "environment": "mvp-simulation",
    }


app.include_router(auth.router)
app.include_router(actions.router)
app.include_router(approvals.router)
app.include_router(receipts.router)
app.include_router(policies.router)
app.include_router(agents.router)
app.include_router(dashboard.router)
