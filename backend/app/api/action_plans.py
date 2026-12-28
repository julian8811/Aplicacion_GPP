from fastapi import APIRouter, HTTPException, Depends, Query
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.webhooks import dispatch_event
from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime, timedelta

router = APIRouter(prefix="/action-plans", tags=["action-plans"])

COMPLETED_STATUSES = {"completada", "completado", "completed", "done"}


def _is_completed(status) -> bool:
    return str(status or "").strip().lower() in COMPLETED_STATUSES


def _action_plan_reminders_enabled(supabase, user_id) -> bool:
    """Read the user's notification preference, defaulting to enabled."""
    try:
        response = (
            supabase.table("profiles")
            .select("notification_preferences")
            .eq("id", user_id)
            .execute()
        )
        if response.data:
            prefs = response.data[0].get("notification_preferences")
            if isinstance(prefs, dict) and "action_plan_reminders" in prefs:
                return bool(prefs.get("action_plan_reminders"))
    except Exception:
        pass
    return True


def _should_send_reminder(supabase, user, plan) -> bool:
    if not plan or not plan.get("due_date"):
        return False
    if _is_completed(plan.get("status")):
        return False
    return _action_plan_reminders_enabled(supabase, user.get("id"))


def _send_action_plan_reminder(user, plan):
    try:
        from app.email import resend_client
        resend_client.send_action_plan_reminder(
            user["email"],
            [{
                "title": plan.get("title") or plan.get("element") or "Sin título",
                "due_date": plan.get("due_date"),
                "status": "pending",
            }],
        )
    except Exception as e:
        import logging
        logging.getLogger(__name__).warning(f"Failed to send action plan reminder: {e}")


def _action_plan_event_payload(row) -> dict:
    row = row or {}
    return {
        "action_plan_id": row.get("id"),
        "evaluation_id": row.get("evaluation_id"),
        "status": row.get("status"),
        "progress": row.get("progress"),
        "title": row.get("title") or row.get("action") or "",
    }


class ActionPlanCreate(BaseModel):
    evaluation_id: Optional[str] = None
    element: Optional[str] = None
    action: Optional[str] = None
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[str] = "pendiente"
    title: Optional[str] = None
    why: Optional[str] = None
    where: Optional[str] = None
    how: Optional[str] = None
    how_much: Optional[str] = None
    progress: Optional[int] = Field(default=None, ge=0, le=100)
    evidence_url: Optional[str] = None
    start_date: Optional[str] = None


class ActionPlanUpdate(BaseModel):
    evaluation_id: Optional[str] = None
    element: Optional[str] = None
    action: Optional[str] = None
    responsible: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[str] = None
    title: Optional[str] = None
    active: Optional[bool] = None
    why: Optional[str] = None
    where: Optional[str] = None
    how: Optional[str] = None
    how_much: Optional[str] = None
    progress: Optional[int] = Field(default=None, ge=0, le=100)
    evidence_url: Optional[str] = None
    start_date: Optional[str] = None


@router.get("")
async def list_action_plans(
    evaluation_id: Optional[str] = None,
    status: Optional[str] = Query(None, description="Filter by status (pendiente, completado, etc)"),
    overdue: Optional[bool] = Query(None, description="Filter overdue items"),
    due_this_week: Optional[bool] = Query(None, description="Filter items due this week"),
    user: dict = Depends(get_current_user)
):
    """List action plans for the current user, optionally filtered"""
    supabase = get_db()

    query = supabase.table("action_plans").select("*").eq("owner_id", user["id"])

    if evaluation_id:
        query = query.eq("evaluation_id", evaluation_id)

    response = query.execute()

    # Apply filters that can't be done in Supabase query
    plans = response.data

    # Filter by status (case-insensitive)
    if status:
        status_lower = status.lower()
        plans = [p for p in plans if p.get("status", "").lower() == status_lower]

    # Filter overdue (due_date < now and status is not completed)
    if overdue:
        now = datetime.now().isoformat()
        plans = [
            p for p in plans
            if p.get("due_date") and p["due_date"] < now
            and not _is_completed(p.get("status"))
        ]

    # Filter due this week (non-completed only)
    if due_this_week:
        now = datetime.now()
        week_end = now + timedelta(days=7)
        plans = [
            p for p in plans
            if p.get("due_date")
            and not _is_completed(p.get("status"))
            and p["due_date"] >= now.isoformat()
            and p["due_date"] <= week_end.isoformat()
        ]

    return plans


@router.post("")
async def create_action_plan(data: ActionPlanCreate, user: dict = Depends(get_current_user)):
    """Create a new action plan"""
    supabase = get_db()

    if data.evaluation_id:
        evaluation_response = (
            supabase.table("evaluations")
            .select("id")
            .eq("id", data.evaluation_id)
            .eq("owner_id", user["id"])
            .execute()
        )
        if not evaluation_response.data:
            raise HTTPException(status_code=404, detail="Evaluation not found")

    plan_data = {
        **{k: v for k, v in data.model_dump().items() if v is not None},
        "owner_id": user["id"]
    }
    response = supabase.table("action_plans").insert(plan_data).execute()
    new_plan = response.data[0] if response.data else None

    try:
        dispatch_event(
            supabase,
            user["id"],
            "action_plan.created",
            _action_plan_event_payload(new_plan),
        )
    except Exception:
        pass

    # Trigger reminder email only when due, open and enabled by the user
    if _should_send_reminder(supabase, user, new_plan):
        _send_action_plan_reminder(user, new_plan)

    return new_plan


@router.put("/{action_plan_id}")
async def update_action_plan(
    action_plan_id: str,
    data: ActionPlanUpdate,
    user: dict = Depends(get_current_user)
):
    """Update an action plan"""
    supabase = get_db()

    # Check ownership
    response = supabase.table("action_plans").select("*").eq("id", action_plan_id).eq("owner_id", user["id"]).execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Action plan not found")

    # Preserve explicitly supplied nulls so nullable fields can be cleared
    update_data = data.model_dump(exclude_unset=True)
    if "evaluation_id" in update_data and update_data["evaluation_id"]:
        evaluation_response = (
            supabase.table("evaluations")
            .select("id")
            .eq("id", update_data["evaluation_id"])
            .eq("owner_id", user["id"])
            .execute()
        )
        if not evaluation_response.data:
            raise HTTPException(status_code=404, detail="Evaluation not found")
    updated = (
        supabase.table("action_plans")
        .update(update_data)
        .eq("id", action_plan_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    updated_plan = updated.data[0] if updated.data else None

    try:
        dispatch_event(
            supabase,
            user["id"],
            "action_plan.updated",
            _action_plan_event_payload(updated_plan),
        )
    except Exception:
        pass

    # Trigger reminder email only when due, open and enabled by the user
    if _should_send_reminder(supabase, user, updated_plan):
        _send_action_plan_reminder(user, updated_plan)

    return updated_plan


@router.delete("/{action_plan_id}")
async def delete_action_plan(action_plan_id: str, user: dict = Depends(get_current_user)):
    """Delete an action plan"""
    supabase = get_db()

    # Check ownership
    response = supabase.table("action_plans").select("id").eq("id", action_plan_id).eq("owner_id", user["id"]).execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Action plan not found")

    supabase.table("action_plans").delete().eq("id", action_plan_id).eq("owner_id", user["id"]).execute()
    return {"message": "Deleted successfully"}