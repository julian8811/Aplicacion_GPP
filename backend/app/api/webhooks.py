import secrets
from datetime import datetime, timezone
from typing import List, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.webhooks import SUPPORTED_EVENTS, deliver_webhook

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_name(value):
    if value is not None and (not value or not value.strip()):
        raise ValueError("name cannot be blank")
    return value


def _validate_url(value):
    if value is None:
        return value
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("url must be an http or https URL with a host")
    return value


def _normalize_events(value):
    if value is None:
        return value
    if not isinstance(value, list) or not value:
        raise ValueError("events must be a non-empty list")
    normalized = []
    for event in value:
        if not isinstance(event, str) or event not in SUPPORTED_EVENTS:
            raise ValueError(f"unsupported event: {event}")
        if event not in normalized:
            normalized.append(event)
    return normalized


class WebhookCreate(BaseModel):
    name: str = Field(..., min_length=1)
    url: str
    events: List[str]
    active: Optional[bool] = True

    @field_validator("name")
    @classmethod
    def check_name(cls, value):
        return _validate_name(value)

    @field_validator("url")
    @classmethod
    def check_url(cls, value):
        return _validate_url(value)

    @field_validator("events")
    @classmethod
    def check_events(cls, value):
        return _normalize_events(value)


class WebhookUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1)
    url: Optional[str] = None
    events: Optional[List[str]] = None
    active: Optional[bool] = None

    @field_validator("name")
    @classmethod
    def check_name(cls, value):
        return _validate_name(value)

    @field_validator("url")
    @classmethod
    def check_url(cls, value):
        return _validate_url(value)

    @field_validator("events")
    @classmethod
    def check_events(cls, value):
        return _normalize_events(value)

    @model_validator(mode="after")
    def reject_null_supplied_fields(self):
        for field in ("name", "url", "events", "active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


def _deliveries_count(supabase, owner_id: str, webhook_id: str) -> int:
    response = (
        supabase.table("webhook_deliveries")
        .select("id")
        .eq("webhook_id", webhook_id)
        .eq("owner_id", owner_id)
        .execute()
    )
    return len(response.data or [])


def _serialize_webhook(supabase, row: dict, owner_id: str, count=None) -> dict:
    webhook_id = row.get("id")
    if count is None:
        count = _deliveries_count(supabase, owner_id, webhook_id)
    events = row.get("events")
    return {
        "id": webhook_id,
        "owner_id": row.get("owner_id"),
        "name": row.get("name"),
        "url": row.get("url"),
        "secret": row.get("secret"),
        "events": events if isinstance(events, list) else [],
        "active": bool(row.get("active")),
        "created_at": row.get("created_at"),
        "updated_at": row.get("updated_at"),
        "deliveries_count": count,
    }


def _get_owned_webhook(supabase, webhook_id: str, owner_id: str) -> dict:
    response = (
        supabase.table("webhooks")
        .select("*")
        .eq("id", webhook_id)
        .eq("owner_id", owner_id)
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Webhook not found")
    return response.data[0]


@router.get("")
async def list_webhooks(user: dict = Depends(get_current_user)):
    """List own webhooks ordered by created_at desc with delivery counts."""
    supabase = get_db()
    response = (
        supabase.table("webhooks")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return [
        _serialize_webhook(supabase, row, user["id"]) for row in response.data
    ]


@router.post("")
async def create_webhook(
    data: WebhookCreate, user: dict = Depends(get_current_user)
):
    """Create a webhook with a backend-generated signing secret."""
    supabase = get_db()
    now = _now_iso()
    payload = {
        "owner_id": user["id"],
        "name": data.name,
        "url": data.url,
        "secret": "whsec_" + secrets.token_hex(16),
        "events": data.events,
        "active": True if data.active is None else bool(data.active),
        "created_at": now,
        "updated_at": now,
    }
    response = supabase.table("webhooks").insert(payload).execute()
    row = response.data[0] if response.data else payload
    return _serialize_webhook(supabase, row, user["id"], count=0)


@router.get("/{webhook_id}")
async def get_webhook(webhook_id: str, user: dict = Depends(get_current_user)):
    """Get one owned webhook with its delivery count."""
    supabase = get_db()
    row = _get_owned_webhook(supabase, webhook_id, user["id"])
    return _serialize_webhook(supabase, row, user["id"])


@router.put("/{webhook_id}")
async def update_webhook(
    webhook_id: str,
    data: WebhookUpdate,
    user: dict = Depends(get_current_user),
):
    """Update an owned webhook preserving its signing secret."""
    supabase = get_db()
    existing = _get_owned_webhook(supabase, webhook_id, user["id"])
    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return _serialize_webhook(supabase, existing, user["id"])
    update_data["updated_at"] = _now_iso()
    updated = (
        supabase.table("webhooks")
        .update(update_data)
        .eq("id", webhook_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    row = updated.data[0] if updated.data else {**existing, **update_data}
    return _serialize_webhook(supabase, row, user["id"])


@router.delete("/{webhook_id}")
async def delete_webhook(webhook_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned webhook after removing its deliveries."""
    supabase = get_db()
    _get_owned_webhook(supabase, webhook_id, user["id"])
    supabase.table("webhook_deliveries").delete().eq(
        "webhook_id", webhook_id
    ).eq("owner_id", user["id"]).execute()
    supabase.table("webhooks").delete().eq("id", webhook_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}


@router.post("/{webhook_id}/test")
async def send_test_webhook(
    webhook_id: str, user: dict = Depends(get_current_user)
):
    """Deliver a test event (even for inactive webhooks) and log it."""
    supabase = get_db()
    hook = _get_owned_webhook(supabase, webhook_id, user["id"])
    payload = {
        "message": "Prueba de webhook GPP",
        "webhook_id": webhook_id,
    }
    status_code, success, error = deliver_webhook(
        hook.get("url"), hook.get("secret"), "webhook.test", payload
    )
    delivery_payload = {
        "owner_id": user["id"],
        "webhook_id": webhook_id,
        "event": "webhook.test",
        "payload": payload,
        "status_code": status_code,
        "success": success,
        "error": error,
        "created_at": _now_iso(),
    }
    inserted = (
        supabase.table("webhook_deliveries").insert(delivery_payload).execute()
    )
    if inserted.data:
        return inserted.data[0]
    return delivery_payload


@router.get("/{webhook_id}/deliveries")
async def list_webhook_deliveries(
    webhook_id: str, user: dict = Depends(get_current_user)
):
    """List own deliveries for an owned webhook ordered created_at desc."""
    supabase = get_db()
    _get_owned_webhook(supabase, webhook_id, user["id"])
    response = (
        supabase.table("webhook_deliveries")
        .select("*")
        .eq("webhook_id", webhook_id)
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return response.data
