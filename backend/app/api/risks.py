from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.api._ownership import ensure_owned
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/risks", tags=["risks"])

RiskType = Literal["riesgo", "oportunidad"]
RiskStatus = Literal["abierto", "en_tratamiento", "mitigado", "cerrado"]


def _risk_level(score: Optional[int]) -> Optional[str]:
    if score is None:
        return None
    if score >= 16:
        return "critico"
    if score >= 9:
        return "alto"
    if score >= 5:
        return "medio"
    return "bajo"


def _enrich_risk(row):
    if not row:
        return row
    row = dict(row)
    probability = row.get("probability")
    impact = row.get("impact")
    inherent = (
        probability * impact
        if probability is not None and impact is not None
        else None
    )
    residual_probability = row.get("residual_probability")
    residual_impact = row.get("residual_impact")
    residual = (
        residual_probability * residual_impact
        if residual_probability is not None and residual_impact is not None
        else None
    )
    row["inherent_score"] = inherent
    row["risk_level"] = _risk_level(inherent)
    row["residual_score"] = residual
    row["residual_level"] = _risk_level(residual)
    return row


class RiskCreate(BaseModel):
    title: str = Field(..., min_length=1)
    description: Optional[str] = None
    type: Optional[RiskType] = "riesgo"
    category: Optional[str] = None
    process_id: Optional[str] = None
    probability: Optional[int] = Field(default=3, ge=1, le=5)
    impact: Optional[int] = Field(default=3, ge=1, le=5)
    mitigation: Optional[str] = None
    residual_probability: Optional[int] = Field(default=None, ge=1, le=5)
    residual_impact: Optional[int] = Field(default=None, ge=1, le=5)
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[RiskStatus] = "abierto"


class RiskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1)
    description: Optional[str] = None
    type: Optional[RiskType] = None
    category: Optional[str] = None
    process_id: Optional[str] = None
    probability: Optional[int] = Field(default=None, ge=1, le=5)
    impact: Optional[int] = Field(default=None, ge=1, le=5)
    mitigation: Optional[str] = None
    residual_probability: Optional[int] = Field(default=None, ge=1, le=5)
    residual_impact: Optional[int] = Field(default=None, ge=1, le=5)
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[RiskStatus] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("title", "type", "probability", "impact", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_risks(user: dict = Depends(get_current_user)):
    """List risks owned by the current user ordered by created_at desc."""
    supabase = get_db()
    response = (
        supabase.table("risks")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return [_enrich_risk(row) for row in response.data]


@router.post("")
async def create_risk(data: RiskCreate, user: dict = Depends(get_current_user)):
    """Create a risk with defaults for omitted or null non-nullable fields."""
    supabase = get_db()
    if data.process_id:
        ensure_owned(supabase, "processes", data.process_id, user["id"], "Process not found")

    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    payload["type"] = data.type or "riesgo"
    payload["probability"] = data.probability if data.probability is not None else 3
    payload["impact"] = data.impact if data.impact is not None else 3
    payload["status"] = data.status or "abierto"
    payload["owner_id"] = user["id"]
    response = supabase.table("risks").insert(payload).execute()
    return _enrich_risk(response.data[0]) if response.data else None


@router.get("/{risk_id}")
async def get_risk(risk_id: str, user: dict = Depends(get_current_user)):
    """Get one owned risk."""
    supabase = get_db()
    response = (
        supabase.table("risks")
        .select("*")
        .eq("id", risk_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Risk not found")
    return _enrich_risk(response.data[0])


@router.put("/{risk_id}")
async def update_risk(
    risk_id: str, data: RiskUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned risk; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("risks")
        .select("*")
        .eq("id", risk_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Risk not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return _enrich_risk(existing.data[0])
    if update_data.get("process_id"):
        ensure_owned(
            supabase,
            "processes",
            update_data["process_id"],
            user["id"],
            "Process not found",
        )
    updated = (
        supabase.table("risks")
        .update(update_data)
        .eq("id", risk_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return _enrich_risk(updated.data[0]) if updated.data else None


@router.delete("/{risk_id}")
async def delete_risk(risk_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned risk."""
    supabase = get_db()
    response = (
        supabase.table("risks")
        .select("id")
        .eq("id", risk_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Risk not found")
    supabase.table("risks").delete().eq("id", risk_id).eq("owner_id", user["id"]).execute()
    return {"message": "Deleted successfully"}
