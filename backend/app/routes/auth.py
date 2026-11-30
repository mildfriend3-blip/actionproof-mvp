"""Authentication and corporate persona directory endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import (
    CORPORATE_USERS,
    CorporateUser,
    get_current_user,
    issue_session_token,
    user_to_public_dict,
    verify_user_credentials,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)
    password: str = Field(..., min_length=1, max_length=200)


@router.post("/login")
def login(body: LoginRequest) -> dict:
    user = verify_user_credentials(body.email, body.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid corporate email or passcode")
    token = issue_session_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user_to_public_dict(user),
    }


@router.get("/me")
def get_me(user: CorporateUser = Depends(get_current_user)) -> dict:
    return user_to_public_dict(user)


@router.get("/personas")
def list_demo_personas() -> list[dict]:
    """List corporate demo personas for the MVP login screen (non-production demo credentials)."""
    return [
        {
            **user_to_public_dict(u),
            "demo_passcode": u.demo_passcode,
        }
        for u in CORPORATE_USERS.values()
    ]
