import hashlib
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/api-tokens", tags=["api-tokens"])


class ApiTokenCreate(BaseModel):
    name: str = Field(..., min_length=1)

    @field_validator("name")
    @classmethod
    def reject_blank_name(cls, value):
        if not value or not value.strip():
            raise ValueError("name cannot be blank")
        return value


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _reject_api_token_management(user: dict):
    if user.get("auth_method") == "api_token":
        raise HTTPException(
            status_code=403, detail="API tokens cannot manage API tokens"
        )


def _serialize_token(row: dict, token: str = None) -> dict:
    record = {
        "id": row.get("id"),
        "owner_id": row.get("owner_id"),
        "name": row.get("name"),
        "token_prefix": row.get("token_prefix"),
        "last_used_at": row.get("last_used_at"),
        "revoked_at": row.get("revoked_at"),
        "created_at": row.get("created_at"),
        "is_active": row.get("revoked_at") is None,
    }
    if token is not None:
        record["token"] = token
    return record


@router.get("")
async def list_api_tokens(user: dict = Depends(get_current_user)):
    """List own API tokens ordered by created_at desc without secrets."""
    _reject_api_token_management(user)
    supabase = get_db()
    response = (
        supabase.table("api_tokens")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return [_serialize_token(row) for row in response.data]


@router.post("")
async def create_api_token(
    data: ApiTokenCreate, user: dict = Depends(get_current_user)
):
    """Create an API token; plaintext is returned exactly once."""
    _reject_api_token_management(user)
    supabase = get_db()
    plaintext = "gpp_" + secrets.token_urlsafe(32)
    payload = {
        "owner_id": user["id"],
        "name": data.name,
        "token_hash": hashlib.sha256(plaintext.encode()).hexdigest(),
        "token_prefix": plaintext[:12],
        "last_used_at": None,
        "revoked_at": None,
        "created_at": _now_iso(),
    }
    response = supabase.table("api_tokens").insert(payload).execute()
    row = response.data[0] if response.data else payload
    return _serialize_token(row, token=plaintext)


@router.delete("/{token_id}")
async def revoke_api_token(token_id: str, user: dict = Depends(get_current_user)):
    """Revoke an owned API token idempotently."""
    _reject_api_token_management(user)
    supabase = get_db()
    response = (
        supabase.table("api_tokens")
        .select("*")
        .eq("id", token_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="API token not found")
    row = response.data[0]
    if row.get("revoked_at") is None:
        revoked_at = _now_iso()
        updated = (
            supabase.table("api_tokens")
            .update({"revoked_at": revoked_at})
            .eq("id", token_id)
            .eq("owner_id", user["id"])
            .execute()
        )
        row = updated.data[0] if updated.data else {**row, "revoked_at": revoked_at}
    return _serialize_token(row)
