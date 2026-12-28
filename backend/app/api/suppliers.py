from decimal import Decimal, ROUND_HALF_UP
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/suppliers", tags=["suppliers"])

SupplierStatus = Literal["homologado", "en_evaluacion", "rechazado", "suspendido"]
SCORE_FIELDS = ("quality_score", "delivery_score", "price_score", "compliance_score")


def _round1(value) -> float:
    return float(Decimal(str(value)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _enrich_supplier(row):
    if not row:
        return row
    row = dict(row)
    scores = [row.get(field) for field in SCORE_FIELDS]
    if all(score is not None for score in scores):
        overall = _round1(sum(scores) / 4)
    else:
        overall = None
    row["overall_score"] = overall
    row["performance_pct"] = _round1(overall * 20) if overall is not None else None
    return row


class SupplierCreate(BaseModel):
    name: str = Field(..., min_length=1)
    category: Optional[str] = None
    contact: Optional[str] = None
    quality_score: Optional[int] = Field(default=3, ge=1, le=5)
    delivery_score: Optional[int] = Field(default=3, ge=1, le=5)
    price_score: Optional[int] = Field(default=3, ge=1, le=5)
    compliance_score: Optional[int] = Field(default=3, ge=1, le=5)
    status: Optional[SupplierStatus] = "en_evaluacion"
    evaluation_date: Optional[str] = None
    next_evaluation_date: Optional[str] = None
    observations: Optional[str] = None


class SupplierUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1)
    category: Optional[str] = None
    contact: Optional[str] = None
    quality_score: Optional[int] = Field(default=None, ge=1, le=5)
    delivery_score: Optional[int] = Field(default=None, ge=1, le=5)
    price_score: Optional[int] = Field(default=None, ge=1, le=5)
    compliance_score: Optional[int] = Field(default=None, ge=1, le=5)
    status: Optional[SupplierStatus] = None
    evaluation_date: Optional[str] = None
    next_evaluation_date: Optional[str] = None
    observations: Optional[str] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("name", *SCORE_FIELDS, "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_suppliers(user: dict = Depends(get_current_user)):
    """List owned suppliers ordered by name asc."""
    supabase = get_db()
    response = (
        supabase.table("suppliers")
        .select("*")
        .eq("owner_id", user["id"])
        .order("name")
        .execute()
    )
    return [_enrich_supplier(row) for row in response.data]


@router.post("")
async def create_supplier(data: SupplierCreate, user: dict = Depends(get_current_user)):
    """Create a supplier with default scores and status."""
    supabase = get_db()
    payload = {k: v for k, v in data.model_dump().items() if v is not None}
    for field in SCORE_FIELDS:
        payload[field] = getattr(data, field) if getattr(data, field) is not None else 3
    payload["status"] = data.status or "en_evaluacion"
    payload["owner_id"] = user["id"]
    response = supabase.table("suppliers").insert(payload).execute()
    return _enrich_supplier(response.data[0]) if response.data else None


@router.get("/{supplier_id}")
async def get_supplier(supplier_id: str, user: dict = Depends(get_current_user)):
    """Get one owned supplier."""
    supabase = get_db()
    response = (
        supabase.table("suppliers")
        .select("*")
        .eq("id", supplier_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Supplier not found")
    return _enrich_supplier(response.data[0])


@router.put("/{supplier_id}")
async def update_supplier(
    supplier_id: str, data: SupplierUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned supplier; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("suppliers")
        .select("*")
        .eq("id", supplier_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Supplier not found")

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return _enrich_supplier(existing.data[0])
    updated = (
        supabase.table("suppliers")
        .update(update_data)
        .eq("id", supplier_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return _enrich_supplier(updated.data[0]) if updated.data else None


@router.delete("/{supplier_id}")
async def delete_supplier(supplier_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned supplier."""
    supabase = get_db()
    response = (
        supabase.table("suppliers")
        .select("id")
        .eq("id", supplier_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Supplier not found")
    supabase.table("suppliers").delete().eq("id", supplier_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
