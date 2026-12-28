from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.api._ownership import ensure_owned
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.webhooks import dispatch_event

router = APIRouter(prefix="/nonconformities", tags=["nonconformities"])

NCSource = Literal[
    "auditoria", "queja", "autoevaluacion", "indicador", "proveedor", "otro"
]
NCSeverity = Literal["alta", "media", "baja"]
NCStatus = Literal["abierta", "en_analisis", "en_accion", "cerrada"]
RootCauseMethod = Literal["5_porques", "ishikawa", "otro"]
IshikawaCategory = Literal[
    "mano_de_obra",
    "metodo",
    "maquina",
    "material",
    "medicion",
    "medio_ambiente",
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class NonconformityCreate(BaseModel):
    title: str = Field(..., min_length=1)
    description: Optional[str] = None
    source: Optional[NCSource] = "otro"
    severity: Optional[NCSeverity] = "media"
    status: Optional[NCStatus] = "abierta"
    process_id: Optional[str] = None
    audit_id: Optional[str] = None
    root_cause_method: Optional[RootCauseMethod] = None
    root_cause: Optional[str] = None
    five_whys: Optional[List[str]] = Field(default_factory=list)
    ishikawa_category: Optional[IshikawaCategory] = None
    corrective_action: Optional[str] = None
    preventive_action: Optional[str] = None
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    verification_date: Optional[str] = None
    effectiveness_check: Optional[str] = None


class NonconformityUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1)
    description: Optional[str] = None
    source: Optional[NCSource] = None
    severity: Optional[NCSeverity] = None
    status: Optional[NCStatus] = None
    process_id: Optional[str] = None
    audit_id: Optional[str] = None
    root_cause_method: Optional[RootCauseMethod] = None
    root_cause: Optional[str] = None
    five_whys: Optional[List[str]] = None
    ishikawa_category: Optional[IshikawaCategory] = None
    corrective_action: Optional[str] = None
    preventive_action: Optional[str] = None
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    verification_date: Optional[str] = None
    effectiveness_check: Optional[str] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("title", "source", "severity", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


def _nonconformity_event_payload(row) -> dict:
    row = row or {}
    return {
        "nonconformity_id": row.get("id"),
        "title": row.get("title"),
        "status": row.get("status"),
        "severity": row.get("severity"),
        "source": row.get("source"),
        "closed_at": row.get("closed_at"),
    }


@router.get("")
async def list_nonconformities(user: dict = Depends(get_current_user)):
    """List nonconformities owned by the current user ordered by created_at desc."""
    supabase = get_db()
    response = (
        supabase.table("nonconformities")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return response.data


@router.post("")
async def create_nonconformity(
    data: NonconformityCreate, user: dict = Depends(get_current_user)
):
    """Create a nonconformity applying defaults and closed_at rules."""
    supabase = get_db()
    if data.process_id:
        ensure_owned(supabase, "processes", data.process_id, user["id"], "Process not found")
    if data.audit_id:
        ensure_owned(supabase, "audits", data.audit_id, user["id"], "Audit not found")

    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    payload["source"] = data.source or "otro"
    payload["severity"] = data.severity or "media"
    payload["status"] = data.status or "abierta"
    payload["five_whys"] = data.five_whys if data.five_whys is not None else []
    payload["closed_at"] = _now_iso() if payload["status"] == "cerrada" else None
    payload["owner_id"] = user["id"]
    response = supabase.table("nonconformities").insert(payload).execute()
    new_row = response.data[0] if response.data else None
    try:
        dispatch_event(
            supabase,
            user["id"],
            "nonconformity.created",
            _nonconformity_event_payload(new_row),
        )
    except Exception:
        pass
    return new_row


@router.get("/{nonconformity_id}")
async def get_nonconformity(
    nonconformity_id: str, user: dict = Depends(get_current_user)
):
    """Get one owned nonconformity."""
    supabase = get_db()
    response = (
        supabase.table("nonconformities")
        .select("*")
        .eq("id", nonconformity_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Nonconformity not found")
    return response.data[0]


@router.put("/{nonconformity_id}")
async def update_nonconformity(
    nonconformity_id: str,
    data: NonconformityUpdate,
    user: dict = Depends(get_current_user),
):
    """Update an owned nonconformity; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("nonconformities")
        .select("*")
        .eq("id", nonconformity_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Nonconformity not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]

    if update_data.get("process_id"):
        ensure_owned(
            supabase,
            "processes",
            update_data["process_id"],
            user["id"],
            "Process not found",
        )
    if update_data.get("audit_id"):
        ensure_owned(
            supabase,
            "audits",
            update_data["audit_id"],
            user["id"],
            "Audit not found",
        )

    if "five_whys" in update_data and update_data["five_whys"] is None:
        update_data["five_whys"] = []

    if "status" in update_data:
        if update_data["status"] == "cerrada":
            update_data["closed_at"] = existing.data[0].get("closed_at") or _now_iso()
        else:
            update_data["closed_at"] = None

    updated = (
        supabase.table("nonconformities")
        .update(update_data)
        .eq("id", nonconformity_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    updated_row = updated.data[0] if updated.data else None
    try:
        dispatch_event(
            supabase,
            user["id"],
            "nonconformity.updated",
            _nonconformity_event_payload(updated_row),
        )
    except Exception:
        pass
    return updated_row


@router.delete("/{nonconformity_id}")
async def delete_nonconformity(
    nonconformity_id: str, user: dict = Depends(get_current_user)
):
    """Delete an owned nonconformity."""
    supabase = get_db()
    response = (
        supabase.table("nonconformities")
        .select("id")
        .eq("id", nonconformity_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Nonconformity not found")
    supabase.table("nonconformities").delete().eq("id", nonconformity_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
