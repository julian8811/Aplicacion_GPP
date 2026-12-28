from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/sites", tags=["sites"])

SiteStatus = Literal["activa", "inactiva"]


class SiteCreate(BaseModel):
    name: str = Field(..., min_length=1)
    code: Optional[str] = None
    address: Optional[str] = None
    responsible: Optional[str] = None
    status: Optional[SiteStatus] = "activa"

    @field_validator("name")
    @classmethod
    def reject_blank_name(cls, value):
        if not value or not value.strip():
            raise ValueError("name cannot be blank")
        return value


class SiteUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1)
    code: Optional[str] = None
    address: Optional[str] = None
    responsible: Optional[str] = None
    status: Optional[SiteStatus] = None

    @field_validator("name")
    @classmethod
    def reject_blank_name(cls, value):
        if value is None:
            return value
        if not value.strip():
            raise ValueError("name cannot be blank")
        return value

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("name", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_sites(user: dict = Depends(get_current_user)):
    """List owned sites ordered by name asc."""
    supabase = get_db()
    response = (
        supabase.table("sites")
        .select("*")
        .eq("owner_id", user["id"])
        .order("name")
        .execute()
    )
    return response.data


@router.post("")
async def create_site(data: SiteCreate, user: dict = Depends(get_current_user)):
    """Create a site applying defaults for omitted or null fields."""
    supabase = get_db()
    payload = data.model_dump()
    payload["status"] = data.status or "activa"
    payload["owner_id"] = user["id"]
    response = supabase.table("sites").insert(payload).execute()
    return response.data[0] if response.data else None


@router.get("/{site_id}")
async def get_site(site_id: str, user: dict = Depends(get_current_user)):
    """Get one owned site."""
    supabase = get_db()
    response = (
        supabase.table("sites")
        .select("*")
        .eq("id", site_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Site not found")
    return response.data[0]


@router.put("/{site_id}")
async def update_site(
    site_id: str, data: SiteUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned site; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("sites")
        .select("*")
        .eq("id", site_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Site not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return existing.data[0]

    updated = (
        supabase.table("sites")
        .update(update_data)
        .eq("id", site_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return updated.data[0] if updated.data else None


@router.delete("/{site_id}")
async def delete_site(site_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned site, clearing own evaluation and link references first."""
    supabase = get_db()
    response = (
        supabase.table("sites")
        .select("id")
        .eq("id", site_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Site not found")

    supabase.table("evaluations").update({"site_id": None}).eq(
        "site_id", site_id
    ).eq("owner_id", user["id"]).execute()
    supabase.table("public_links").update({"site_id": None}).eq(
        "site_id", site_id
    ).eq("owner_id", user["id"]).execute()
    supabase.table("sites").delete().eq("id", site_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
