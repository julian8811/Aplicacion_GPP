from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.api._ownership import ensure_owned
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(tags=["audits"])

AuditStatus = Literal["planificada", "en_curso", "completada"]
FindingType = Literal["conformidad", "no_conformidad", "observacion", "oportunidad"]
FindingSeverity = Literal["alta", "media", "baja"]
FindingStatus = Literal["abierto", "en_tratamiento", "cerrado"]


class AuditCreate(BaseModel):
    title: str = Field(..., min_length=1)
    scope: Optional[str] = None
    criteria: Optional[str] = None
    auditor: Optional[str] = None
    auditee: Optional[str] = None
    planned_date: Optional[str] = None
    status: Optional[AuditStatus] = "planificada"
    conclusion: Optional[str] = None


class AuditUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1)
    scope: Optional[str] = None
    criteria: Optional[str] = None
    auditor: Optional[str] = None
    auditee: Optional[str] = None
    planned_date: Optional[str] = None
    status: Optional[AuditStatus] = None
    conclusion: Optional[str] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("title", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class FindingCreate(BaseModel):
    aspect: Optional[str] = None
    finding_type: Optional[FindingType] = "observacion"
    severity: Optional[FindingSeverity] = "media"
    description: str = Field(..., min_length=1)
    evidence: Optional[str] = None
    status: Optional[FindingStatus] = "abierto"
    nonconformity_id: Optional[str] = None


class FindingUpdate(BaseModel):
    aspect: Optional[str] = None
    finding_type: Optional[FindingType] = None
    severity: Optional[FindingSeverity] = None
    description: Optional[str] = Field(default=None, min_length=1)
    evidence: Optional[str] = None
    status: Optional[FindingStatus] = None
    nonconformity_id: Optional[str] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("description", "finding_type", "severity", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


def _ensure_owned_audit(supabase, audit_id: str, owner_id: str):
    ensure_owned(supabase, "audits", audit_id, owner_id, "Audit not found")


@router.get("/audits")
async def list_audits(user: dict = Depends(get_current_user)):
    """List owned audits ordered by planned_date desc then created_at desc."""
    supabase = get_db()
    response = (
        supabase.table("audits")
        .select("*")
        .eq("owner_id", user["id"])
        .order("planned_date", desc=True)
        .order("created_at", desc=True)
        .execute()
    )
    return response.data


@router.post("/audits")
async def create_audit(data: AuditCreate, user: dict = Depends(get_current_user)):
    """Create an audit with default status planificada."""
    supabase = get_db()
    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    payload["status"] = data.status or "planificada"
    payload["owner_id"] = user["id"]
    response = supabase.table("audits").insert(payload).execute()
    return response.data[0] if response.data else None


@router.get("/audits/{audit_id}")
async def get_audit(audit_id: str, user: dict = Depends(get_current_user)):
    """Get one owned audit."""
    supabase = get_db()
    response = (
        supabase.table("audits")
        .select("*")
        .eq("id", audit_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Audit not found")
    return response.data[0]


@router.put("/audits/{audit_id}")
async def update_audit(
    audit_id: str, data: AuditUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned audit; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("audits")
        .select("*")
        .eq("id", audit_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Audit not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]
    updated = (
        supabase.table("audits")
        .update(update_data)
        .eq("id", audit_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return updated.data[0] if updated.data else None


@router.delete("/audits/{audit_id}")
async def delete_audit(audit_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned audit after deleting its own findings."""
    supabase = get_db()
    response = (
        supabase.table("audits")
        .select("id")
        .eq("id", audit_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Audit not found")
    supabase.table("audit_findings").delete().eq("audit_id", audit_id).eq(
        "owner_id", user["id"]
    ).execute()
    supabase.table("audits").delete().eq("id", audit_id).eq("owner_id", user["id"]).execute()
    return {"message": "Deleted successfully"}


@router.get("/audits/{audit_id}/findings")
async def list_findings(audit_id: str, user: dict = Depends(get_current_user)):
    """List findings for an owned audit ordered by created_at desc."""
    supabase = get_db()
    _ensure_owned_audit(supabase, audit_id, user["id"])
    response = (
        supabase.table("audit_findings")
        .select("*")
        .eq("audit_id", audit_id)
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return response.data


@router.post("/audits/{audit_id}/findings")
async def create_finding(
    audit_id: str, data: FindingCreate, user: dict = Depends(get_current_user)
):
    """Create a finding under an owned audit with defaults."""
    supabase = get_db()
    _ensure_owned_audit(supabase, audit_id, user["id"])
    if data.nonconformity_id:
        ensure_owned(
            supabase,
            "nonconformities",
            data.nonconformity_id,
            user["id"],
            "Nonconformity not found",
        )

    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    payload["finding_type"] = data.finding_type or "observacion"
    payload["severity"] = data.severity or "media"
    payload["status"] = data.status or "abierto"
    payload["audit_id"] = audit_id
    payload["owner_id"] = user["id"]
    response = supabase.table("audit_findings").insert(payload).execute()
    return response.data[0] if response.data else None


@router.put("/audit-findings/{finding_id}")
async def update_finding(
    finding_id: str, data: FindingUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned finding; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("audit_findings")
        .select("*")
        .eq("id", finding_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Finding not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]
    if update_data.get("nonconformity_id"):
        ensure_owned(
            supabase,
            "nonconformities",
            update_data["nonconformity_id"],
            user["id"],
            "Nonconformity not found",
        )
    updated = (
        supabase.table("audit_findings")
        .update(update_data)
        .eq("id", finding_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return updated.data[0] if updated.data else None


@router.delete("/audit-findings/{finding_id}")
async def delete_finding(finding_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned finding."""
    supabase = get_db()
    response = (
        supabase.table("audit_findings")
        .select("id")
        .eq("id", finding_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Finding not found")
    supabase.table("audit_findings").delete().eq("id", finding_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
