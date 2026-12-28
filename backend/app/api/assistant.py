from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.assistant import build_action_plan_draft, build_root_cause, build_summary
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/assistant", tags=["assistant"])


def _resolve_evaluation(supabase, user_id: str, evaluation_id: Optional[str]) -> dict:
    if evaluation_id:
        response = (
            supabase.table("evaluations")
            .select("*")
            .eq("id", evaluation_id)
            .eq("owner_id", user_id)
            .execute()
        )
        if not response.data:
            raise HTTPException(status_code=404, detail="Evaluation not found")
        return response.data[0]
    response = (
        supabase.table("evaluations")
        .select("*")
        .eq("owner_id", user_id)
        .order("fecha", desc=True)
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Evaluation not found")
    return response.data[0]


def _owned_rows(supabase, table: str, owner_id: str):
    try:
        response = (
            supabase.table(table)
            .select("*")
            .eq("owner_id", owner_id)
            .execute()
        )
        return response.data or []
    except Exception:
        return []


class ActionPlanDraftRequest(BaseModel):
    evaluation_id: Optional[str] = None
    aspect: Optional[str] = None


class SummaryRequest(BaseModel):
    evaluation_id: Optional[str] = None


class RootCauseRequest(BaseModel):
    title: str = Field(..., min_length=1)
    description: Optional[str] = None

    @field_validator("title")
    @classmethod
    def reject_blank_title(cls, value):
        if not value or not value.strip():
            raise ValueError("title cannot be blank")
        return value


@router.post("/action-plan-draft")
async def action_plan_draft(
    data: ActionPlanDraftRequest, user: dict = Depends(get_current_user)
):
    """Suggest a deterministic action plan draft for an owned evaluation aspect."""
    supabase = get_db()
    evaluation = _resolve_evaluation(supabase, user["id"], data.evaluation_id)
    try:
        return build_action_plan_draft(evaluation, data.aspect)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.post("/summary")
async def summary(data: SummaryRequest, user: dict = Depends(get_current_user)):
    """Build a deterministic improvement summary for an owned evaluation."""
    supabase = get_db()
    evaluation = _resolve_evaluation(supabase, user["id"], data.evaluation_id)
    return build_summary(
        evaluation,
        risks=_owned_rows(supabase, "risks", user["id"]),
        nonconformities=_owned_rows(supabase, "nonconformities", user["id"]),
        action_plans=_owned_rows(supabase, "action_plans", user["id"]),
        documents=_owned_rows(supabase, "documents", user["id"]),
    )


@router.post("/root-cause")
async def root_cause(
    data: RootCauseRequest, user: dict = Depends(get_current_user)
):
    """Suggest a deterministic 5-whys root cause analysis template."""
    return build_root_cause(data.title, data.description)
