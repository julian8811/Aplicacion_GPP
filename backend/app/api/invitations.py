import re
import secrets
from datetime import date, datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.public_limits import limit_public_invitations

router = APIRouter(prefix="/invitations", tags=["invitations"])

InvitationRole = Literal["admin", "editor", "viewer"]
InvitationStatus = Literal["pendiente", "aceptada", "revocada"]

EMAIL_REGEX = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
DATE_REGEX = r"^\d{4}-\d{2}-\d{2}$"
MANAGER_ROLES = ("owner", "admin")
INVITABLE_ROLES = {"admin", "editor", "viewer"}
RECORD_FIELDS = (
    "id",
    "owner_id",
    "email",
    "role",
    "token",
    "status",
    "expires_at",
    "accepted_at",
    "created_at",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_expired(row: dict) -> bool:
    expires_at = row.get("expires_at")
    if not expires_at:
        return False
    if isinstance(expires_at, datetime):
        expires_at = expires_at.date()
    if isinstance(expires_at, date):
        return expires_at < date.today()
    return str(expires_at)[:10] < date.today().isoformat()


def _serialize_invitation(row: dict) -> dict:
    record = {field: row.get(field) for field in RECORD_FIELDS}
    record["is_expired"] = _is_expired(row)
    return record


def _require_manager(user: dict) -> None:
    if user.get("role") not in MANAGER_ROLES:
        raise HTTPException(status_code=403, detail="Insufficient permissions")


class InvitationCreate(BaseModel):
    email: str = Field(..., min_length=1, max_length=254)
    role: InvitationRole = "editor"
    expires_at: Optional[str] = None

    @field_validator("email")
    @classmethod
    def validate_email(cls, value):
        if not isinstance(value, str):
            raise ValueError("Invalid email")
        normalized = value.strip().lower()
        if not re.fullmatch(EMAIL_REGEX, normalized):
            raise ValueError("Invalid email")
        return normalized

    @field_validator("expires_at")
    @classmethod
    def validate_expires_at(cls, value):
        if value is None:
            return None
        if not isinstance(value, str) or not re.fullmatch(DATE_REGEX, value):
            raise ValueError("expires_at must be an ISO date (YYYY-MM-DD)")
        try:
            parsed = date.fromisoformat(value)
        except ValueError:
            raise ValueError("expires_at must be a valid ISO date")
        if parsed < date.today():
            raise ValueError("expires_at must be today or later")
        return value


@router.get("")
async def list_invitations(user: dict = Depends(get_current_user)):
    """List invitations created by the current manager, newest first."""
    _require_manager(user)
    supabase = get_db()
    response = (
        supabase.table("invitations")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return [_serialize_invitation(row) for row in (response.data or [])]


@router.post("")
async def create_invitation(
    data: InvitationCreate, user: dict = Depends(get_current_user)
):
    """Create an invitation for the current manager's own list."""
    _require_manager(user)
    supabase = get_db()
    existing_response = (
        supabase.table("invitations")
        .select("*")
        .eq("owner_id", user["id"])
        .eq("status", "pendiente")
        .execute()
    )
    for row in existing_response.data or []:
        normalized_email = str(row.get("email") or "").strip().lower()
        if normalized_email == data.email:
            raise HTTPException(
                status_code=422, detail="Pending invitation already exists"
            )

    payload = {
        "owner_id": user["id"],
        "email": data.email,
        "role": data.role,
        "token": secrets.token_urlsafe(24),
        "status": "pendiente",
        "expires_at": data.expires_at,
        "accepted_at": None,
        "created_at": _now_iso(),
    }
    response = supabase.table("invitations").insert(payload).execute()
    row = response.data[0] if response.data else payload
    return _serialize_invitation(row)


@router.get("/token/{token}", dependencies=[Depends(limit_public_invitations)])
async def get_invitation_by_token(token: str):
    """Public invitation lookup exposing only non-sensitive fields."""
    supabase = get_db()
    response = (
        supabase.table("invitations").select("*").eq("token", token).execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Invitation not found")
    row = response.data[0]
    return {
        "email": row.get("email"),
        "role": row.get("role"),
        "status": row.get("status"),
        "expires_at": row.get("expires_at"),
        "valid": row.get("status") == "pendiente" and not _is_expired(row),
    }


@router.post("/token/{token}/accept", dependencies=[Depends(limit_public_invitations)])
async def accept_invitation(token: str, user: dict = Depends(get_current_user)):
    """Accept an invitation matching the authenticated user's email.

    Role grant and invitation consumption happen atomically in the
    `public.accept_invitation` SQL RPC (single transaction, row lock). The role
    is never marked accepted if the profile grant fails; concurrent accepts
    serialize on the invitation row and only one can consume the token.
    """
    if user.get("auth_method") == "api_token":
        raise HTTPException(status_code=403, detail="API tokens cannot accept invitations")

    supabase = get_db()
    response = (
        supabase.table("invitations").select("*").eq("token", token).execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Invitation not found")
    invitation = response.data[0]

    if invitation.get("status") != "pendiente" or _is_expired(invitation):
        raise HTTPException(status_code=422, detail="Invitation is not valid")

    current_email = str(user.get("email") or "").strip().lower()
    invitation_email = str(invitation.get("email") or "").strip().lower()
    if current_email != invitation_email:
        raise HTTPException(
            status_code=403,
            detail="Invitation email does not match current user",
        )

    role = invitation.get("role")
    if role not in INVITABLE_ROLES:
        raise HTTPException(status_code=422, detail="Invitation role is not valid")

    # The invitation must have been issued by a current manager (owner/admin).
    # RLS/API prevent editors/viewers from creating invitations, but a stale or
    # tampered row must not be able to elevate a user.
    inviter_id = invitation.get("owner_id")
    inviter_role = None
    if inviter_id:
        inviter_response = (
            supabase.table("profiles")
            .select("role")
            .eq("id", inviter_id)
            .execute()
        )
        if inviter_response.data:
            inviter_role = inviter_response.data[0].get("role")
    if inviter_role not in MANAGER_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Invitation inviter is not authorized",
        )

    user_id = user.get("id")
    try:
        rpc_response = supabase.rpc(
            "accept_invitation",
            {
                "p_invitation_id": invitation.get("id"),
                "p_user_id": user_id,
                "p_user_email": user.get("email") or invitation.get("email") or "",
                "p_role": role,
            },
        ).execute()
    except Exception:
        raise HTTPException(status_code=503, detail="Invitation could not be completed")

    data = rpc_response.data
    if isinstance(data, list):
        result = data[0] if data else {}
    elif isinstance(data, dict):
        result = data
    else:
        result = {}
    status = result.get("status") if isinstance(result, dict) else None
    if status == "accepted":
        return {"message": "Invitation accepted", "role": result.get("role") or role}
    if status == "not_found":
        raise HTTPException(status_code=404, detail="Invitation not found")
    if status == "forbidden":
        raise HTTPException(status_code=403, detail="Invitation inviter is not authorized")
    if status == "email_mismatch":
        raise HTTPException(
            status_code=403,
            detail="Invitation email does not match current user",
        )
    if status == "unverified":
        raise HTTPException(status_code=403, detail="Email verification required")
    if status == "owner_protected":
        raise HTTPException(
            status_code=409,
            detail="Owner role cannot be replaced by accepting an invitation",
        )
    if status == "invalid":
        raise HTTPException(status_code=422, detail="Invitation is not valid")
    raise HTTPException(status_code=503, detail="Invitation could not be completed")


@router.delete("/{invitation_id}")
async def delete_invitation(invitation_id: str, user: dict = Depends(get_current_user)):
    """Revoke an owned invitation idempotently; accepted ones cannot be revoked."""
    _require_manager(user)
    supabase = get_db()
    response = (
        supabase.table("invitations")
        .select("*")
        .eq("id", invitation_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Invitation not found")
    row = response.data[0]
    if row.get("status") == "aceptada":
        raise HTTPException(status_code=422, detail="Invitation already accepted")

    if row.get("status") != "revocada":
        updated = (
            supabase.table("invitations")
            .update({"status": "revocada"})
            .eq("id", invitation_id)
            .eq("owner_id", user["id"])
            .execute()
        )
        if updated.data:
            row = updated.data[0]
        else:
            row = {**row, "status": "revocada"}
    return _serialize_invitation(row)
