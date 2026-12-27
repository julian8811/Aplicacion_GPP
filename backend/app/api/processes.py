from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field, model_validator
from typing import Literal, Optional
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/processes", tags=["processes"])


class ProcessCreate(BaseModel):
    name: str = Field(..., min_length=1)
    description: Optional[str] = None
    category: Optional[Literal["PA", "PO"]] = "PA"
    aspect: Optional[str] = None
    responsible: Optional[str] = None
    inputs: Optional[str] = None
    outputs: Optional[str] = None
    interactions: Optional[str] = None
    criticality: Optional[Literal["alta", "media", "baja"]] = "media"


class ProcessUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1)
    description: Optional[str] = None
    category: Optional[Literal["PA", "PO"]] = None
    aspect: Optional[str] = None
    responsible: Optional[str] = None
    inputs: Optional[str] = None
    outputs: Optional[str] = None
    interactions: Optional[str] = None
    criticality: Optional[Literal["alta", "media", "baja"]] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("name", "category", "criticality"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_processes(user: dict = Depends(get_current_user)):
    """List processes owned by the current user."""
    supabase = get_db()
    response = (
        supabase.table("processes")
        .select("*")
        .eq("owner_id", user["id"])
        .order("category")
        .order("aspect")
        .order("name")
        .execute()
    )
    return response.data


@router.post("")
async def create_process(data: ProcessCreate, user: dict = Depends(get_current_user)):
    """Create a process record."""
    supabase = get_db()
    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    payload["category"] = data.category or "PA"
    payload["criticality"] = data.criticality or "media"
    payload["owner_id"] = user["id"]
    response = supabase.table("processes").insert(payload).execute()
    return response.data[0] if response.data else None


@router.get("/{process_id}")
async def get_process(process_id: str, user: dict = Depends(get_current_user)):
    """Get one owned process."""
    supabase = get_db()
    response = (
        supabase.table("processes")
        .select("*")
        .eq("id", process_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Process not found")
    return response.data[0]


@router.put("/{process_id}")
async def update_process(process_id: str, data: ProcessUpdate, user: dict = Depends(get_current_user)):
    """Update an owned process; explicitly supplied nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("processes")
        .select("*")
        .eq("id", process_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Process not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]
    updated = (
        supabase.table("processes")
        .update(update_data)
        .eq("id", process_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return updated.data[0] if updated.data else None


@router.delete("/{process_id}")
async def delete_process(process_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned process."""
    supabase = get_db()
    response = (
        supabase.table("processes")
        .select("id")
        .eq("id", process_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Process not found")
    supabase.table("processes").delete().eq("id", process_id).eq("owner_id", user["id"]).execute()
    return {"message": "Deleted successfully"}
