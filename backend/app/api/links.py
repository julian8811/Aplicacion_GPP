import uuid
from collections import Counter
from datetime import date
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from app.api._ownership import ensure_owned
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.maturity import build_maturity
from app.public_limits import limit_public_links

router = APIRouter(prefix="/links", tags=["links"])
public_router = APIRouter(prefix="/public/links", tags=["public-links"])

LinkStatus = Literal["activa", "revocada"]

PA_ASPECTS = list(MATRIZ_PA.keys())
PO_ASPECTS = list(MATRIZ_PO.keys())
ALL_ASPECTS = PA_ASPECTS + PO_ASPECTS


class LinkCreate(BaseModel):
    label: str = Field(..., min_length=1, max_length=200)
    site_id: Optional[str] = None
    expires_at: Optional[str] = None
    status: Optional[LinkStatus] = "activa"

    @field_validator("label")
    @classmethod
    def reject_blank_label(cls, value):
        if not value or not value.strip():
            raise ValueError("label cannot be blank")
        return value


class LinkUpdate(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=200)
    site_id: Optional[str] = None
    expires_at: Optional[str] = None
    status: Optional[LinkStatus] = None

    @field_validator("label")
    @classmethod
    def reject_blank_label(cls, value):
        if value is None:
            return value
        if not value.strip():
            raise ValueError("label cannot be blank")
        return value

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("label", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class PublicSubmit(BaseModel):
    respondent_name: Optional[str] = Field(default=None, max_length=120)
    scores: Dict[str, Any]

    @field_validator("scores")
    @classmethod
    def validate_scores(cls, value):
        if set(value.keys()) != set(ALL_ASPECTS):
            raise ValueError("scores must contain exactly the 7 aspect keys")
        for aspect, score in value.items():
            if not isinstance(score, int) or isinstance(score, bool):
                raise ValueError(f"{aspect} score must be an integer")
            if score < 0 or score > 5:
                raise ValueError(f"{aspect} score must be between 0 and 5")
        return value


def _first_question_for_aspect(matriz: Dict[str, Any], aspect: str) -> Dict[str, Any]:
    first_category = next(iter(matriz[aspect].values()))
    return first_category[0]


def _aspects_payload():
    aspects = []
    for aspect in PA_ASPECTS:
        question = _first_question_for_aspect(MATRIZ_PA, aspect)
        aspects.append(
            {
                "aspect": aspect,
                "category": "PA",
                "question": question["pregunta"],
            }
        )
    for aspect in PO_ASPECTS:
        question = _first_question_for_aspect(MATRIZ_PO, aspect)
        aspects.append(
            {
                "aspect": aspect,
                "category": "PO",
                "question": question["pregunta"],
            }
        )
    return aspects


def _attach_submissions_count(supabase, rows, owner_id: str):
    rows = list(rows)
    counts = Counter()
    if rows:
        response = (
            supabase.table("evaluations")
            .select("id", "public_link_id")
            .eq("owner_id", owner_id)
            .execute()
        )
        for row in response.data or []:
            link_id = row.get("public_link_id")
            if link_id:
                counts[link_id] += 1
    return [
        {**row, "submissions_count": counts.get(row.get("id"), 0)} for row in rows
    ]


def _attach_one(supabase, row, owner_id: str):
    return _attach_submissions_count(supabase, [row], owner_id)[0]


def _resolve_active_link(supabase, token: str):
    response = (
        supabase.table("public_links").select("*").eq("token", token).execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Link not found")
    link = response.data[0]
    if link.get("status") != "activa":
        raise HTTPException(status_code=404, detail="Link not found")
    expires_at = link.get("expires_at")
    if expires_at is not None and str(expires_at)[:10] < date.today().isoformat():
        raise HTTPException(status_code=404, detail="Link not found")
    return link


def _safe_site_name(supabase, site_id, owner_id) -> Optional[str]:
    if not site_id:
        return None
    try:
        query = supabase.table("sites").select("name").eq("id", site_id)
        if owner_id:
            query = query.eq("owner_id", owner_id)
        response = query.execute()
        if response.data:
            return response.data[0].get("name")
    except Exception:
        return None
    return None


def _safe_establishment_name(supabase, owner_id) -> Optional[str]:
    if not owner_id:
        return None
    try:
        response = (
            supabase.table("profiles")
            .select("establishment_name")
            .eq("id", owner_id)
            .execute()
        )
        if response.data:
            return response.data[0].get("establishment_name")
    except Exception:
        return None
    return None


@router.get("")
async def list_links(user: dict = Depends(get_current_user)):
    """List owned links ordered by created_at desc with submission counts."""
    supabase = get_db()
    response = (
        supabase.table("public_links")
        .select("*")
        .eq("owner_id", user["id"])
        .order("created_at", desc=True)
        .execute()
    )
    return _attach_submissions_count(supabase, response.data, user["id"])


@router.post("")
async def create_link(data: LinkCreate, user: dict = Depends(get_current_user)):
    """Create a link with a server-generated token and default status."""
    supabase = get_db()
    if data.site_id is not None:
        ensure_owned(supabase, "sites", data.site_id, user["id"], "Site not found")
    payload = data.model_dump()
    payload["status"] = data.status or "activa"
    payload["token"] = uuid.uuid4().hex
    payload["owner_id"] = user["id"]
    response = supabase.table("public_links").insert(payload).execute()
    row = response.data[0] if response.data else None
    return _attach_one(supabase, row, user["id"]) if row else None


@router.get("/{link_id}")
async def get_link(link_id: str, user: dict = Depends(get_current_user)):
    """Get one owned link with its submission count."""
    supabase = get_db()
    response = (
        supabase.table("public_links")
        .select("*")
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Link not found")
    return _attach_one(supabase, response.data[0], user["id"])


@router.put("/{link_id}")
async def update_link(
    link_id: str, data: LinkUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned link; explicit nulls clear nullable fields."""
    supabase = get_db()
    existing = (
        supabase.table("public_links")
        .select("*")
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Link not found")

    update_data = data.model_dump(exclude_unset=True)
    if update_data.get("site_id") is not None:
        ensure_owned(
            supabase, "sites", update_data["site_id"], user["id"], "Site not found"
        )
    if not update_data:
        return _attach_one(supabase, existing.data[0], user["id"])

    updated = (
        supabase.table("public_links")
        .update(update_data)
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    row = updated.data[0] if updated.data else None
    return _attach_one(supabase, row, user["id"]) if row else None


@router.post("/{link_id}/regenerate")
async def regenerate_link_token(
    link_id: str, user: dict = Depends(get_current_user)
):
    """Generate a new token for an owned link, invalidating the old token."""
    supabase = get_db()
    existing = (
        supabase.table("public_links")
        .select("id")
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Link not found")

    new_token = uuid.uuid4().hex
    updated = (
        supabase.table("public_links")
        .update({"token": new_token})
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    row = updated.data[0] if updated.data else None
    return _attach_one(supabase, row, user["id"]) if row else None


@router.delete("/{link_id}")
async def delete_link(link_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned link, clearing own evaluation references first."""
    supabase = get_db()
    response = (
        supabase.table("public_links")
        .select("id")
        .eq("id", link_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Link not found")

    supabase.table("evaluations").update({"public_link_id": None}).eq(
        "public_link_id", link_id
    ).eq("owner_id", user["id"]).execute()
    supabase.table("public_links").delete().eq("id", link_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}


@public_router.get("/{token}", dependencies=[Depends(limit_public_links)])
async def get_public_link(token: str):
    """Resolve a public self-assessment link without leaking owner data."""
    supabase = get_db()
    link = _resolve_active_link(supabase, token)
    site_name = _safe_site_name(
        supabase, link.get("site_id"), link.get("owner_id")
    )
    establishment_name = _safe_establishment_name(supabase, link.get("owner_id"))
    return {
        "label": link.get("label"),
        "establishment_name": establishment_name,
        "site_name": site_name,
        "aspects": _aspects_payload(),
    }


@public_router.post("/{token}/submit", dependencies=[Depends(limit_public_links)])
async def submit_public_link(token: str, data: PublicSubmit):
    """Submit an anonymous self-assessment for an active public link."""
    supabase = get_db()
    link = _resolve_active_link(supabase, token)

    scores = data.scores
    pa_aspect_pcts = {
        aspect: (scores[aspect] / 5) * 100 for aspect in PA_ASPECTS
    }
    po_aspect_pcts = {
        aspect: (scores[aspect] / 5) * 100 for aspect in PO_ASPECTS
    }
    pa_pct = round(sum(pa_aspect_pcts.values()) / len(PA_ASPECTS), 1)
    po_pct = round(sum(po_aspect_pcts.values()) / len(PO_ASPECTS), 1)
    general_pct = round(
        (
            sum(pa_aspect_pcts.values()) + sum(po_aspect_pcts.values())
        )
        / len(ALL_ASPECTS),
        1,
    )

    evaluaciones_pa = {
        aspect: {
            _first_question_for_aspect(MATRIZ_PA, aspect)["id"]: scores[aspect]
        }
        for aspect in PA_ASPECTS
    }
    evaluaciones_po = {
        aspect: {
            _first_question_for_aspect(MATRIZ_PO, aspect)["id"]: scores[aspect]
        }
        for aspect in PO_ASPECTS
    }

    maturity = build_maturity(general_pct, pa_aspect_pcts, po_aspect_pcts)
    overall = maturity["overall"]

    site_name = _safe_site_name(
        supabase, link.get("site_id"), link.get("owner_id")
    )
    establishment_name = site_name or link.get("label")
    raw_respondent = data.respondent_name
    respondent_name = (
        raw_respondent.strip()
        if isinstance(raw_respondent, str) and raw_respondent.strip()
        else None
    )

    evaluation_row = {
        "owner_id": link.get("owner_id"),
        "establishment_name": establishment_name,
        "site_id": link.get("site_id"),
        "public_link_id": link.get("id"),
        "respondent_name": respondent_name,
        "general_pct": general_pct,
        "pa_pct": pa_pct,
        "po_pct": po_pct,
        "evaluaciones_pa": evaluaciones_pa,
        "evaluaciones_po": evaluaciones_po,
    }
    response = supabase.table("evaluations").insert(evaluation_row).execute()
    inserted = response.data[0] if response.data else {}

    return {
        "evaluation_id": inserted.get("id"),
        "general_pct": general_pct,
        "pa_pct": pa_pct,
        "po_pct": po_pct,
        "maturity_code": overall["code"],
        "maturity_label": overall["label"],
    }
