from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/training", tags=["training"])

TrainingModality = Literal["presencial", "virtual", "mixta"]
TrainingStatus = Literal["planificado", "en_curso", "completado", "cancelado"]


class TrainingCreate(BaseModel):
    course_name: str = Field(..., min_length=1)
    participant_name: str = Field(..., min_length=1)
    role: Optional[str] = None
    category: Optional[str] = None
    modality: Optional[TrainingModality] = "presencial"
    provider: Optional[str] = None
    planned_date: Optional[str] = None
    completion_date: Optional[str] = None
    hours: Optional[int] = Field(default=0, ge=0)
    status: Optional[TrainingStatus] = "planificado"
    score: Optional[int] = Field(default=None, ge=0, le=100)
    certificate_url: Optional[str] = None
    observations: Optional[str] = None

    @field_validator("course_name", "participant_name")
    @classmethod
    def reject_blank_names(cls, value):
        if not value or not value.strip():
            raise ValueError("field cannot be blank")
        return value


class TrainingUpdate(BaseModel):
    course_name: Optional[str] = Field(default=None, min_length=1)
    participant_name: Optional[str] = Field(default=None, min_length=1)
    role: Optional[str] = None
    category: Optional[str] = None
    modality: Optional[TrainingModality] = None
    provider: Optional[str] = None
    planned_date: Optional[str] = None
    completion_date: Optional[str] = None
    hours: Optional[int] = Field(default=None, ge=0)
    status: Optional[TrainingStatus] = None
    score: Optional[int] = Field(default=None, ge=0, le=100)
    certificate_url: Optional[str] = None
    observations: Optional[str] = None

    @field_validator("course_name", "participant_name")
    @classmethod
    def reject_blank_names(cls, value):
        if value is None:
            return value
        if not value.strip():
            raise ValueError("field cannot be blank")
        return value

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("course_name", "participant_name", "modality", "hours", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_training_records(user: dict = Depends(get_current_user)):
    """List owned training records ordered by created_at desc."""
    supabase = get_db()
    response = (
        supabase.table("training_records")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return response.data


@router.post("")
async def create_training_record(
    data: TrainingCreate, user: dict = Depends(get_current_user)
):
    """Create a training record applying defaults for omitted or null fields."""
    supabase = get_db()
    payload = data.model_dump()
    payload["modality"] = data.modality or "presencial"
    payload["hours"] = data.hours if data.hours is not None else 0
    payload["status"] = data.status or "planificado"
    payload["owner_id"] = user["id"]
    response = supabase.table("training_records").insert(payload).execute()
    return response.data[0] if response.data else None


@router.get("/{record_id}")
async def get_training_record(record_id: str, user: dict = Depends(get_current_user)):
    """Get one owned training record."""
    supabase = get_db()
    response = (
        supabase.table("training_records")
        .select("*")
        .eq("id", record_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Training record not found")
    return response.data[0]


@router.put("/{record_id}")
async def update_training_record(
    record_id: str, data: TrainingUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned training record; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("training_records")
        .select("*")
        .eq("id", record_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Training record not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]

    updated = (
        supabase.table("training_records")
        .update(update_data)
        .eq("id", record_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return updated.data[0] if updated.data else None


@router.delete("/{record_id}")
async def delete_training_record(record_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned training record."""
    supabase = get_db()
    response = (
        supabase.table("training_records")
        .select("id")
        .eq("id", record_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Training record not found")
    supabase.table("training_records").delete().eq("id", record_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
