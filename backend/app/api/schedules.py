from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.email.resend_client import resend_client
from datetime import datetime, timedelta

router = APIRouter(prefix="/schedules", tags=["schedules"])


class ScheduleCreate(BaseModel):
    name: str
    frequency: str
    next_due: datetime
    reminder_days_before: int = 7
    active: bool = True


class ScheduleUpdate(BaseModel):
    name: Optional[str] = None
    frequency: Optional[str] = None
    next_due: Optional[datetime] = None
    reminder_days_before: Optional[int] = None
    active: Optional[bool] = None


def calculate_next_due(current_due: datetime, frequency: str) -> datetime:
    """Calculate the next due date based on frequency"""
    if frequency == 'monthly':
        return current_due + timedelta(days=30)
    elif frequency == 'quarterly':
        return current_due + timedelta(days=90)
    elif frequency == 'biannual':
        return current_due + timedelta(days=180)
    elif frequency == 'annual':
        return current_due + timedelta(days=365)
    return current_due + timedelta(days=30)


@router.get("")
async def list_schedules(user: dict = Depends(get_current_user)):
    """List user's schedules"""
    supabase = get_db()
    
    response = supabase.table("evaluation_schedules").select("*").eq(
        "created_by", user["id"]
    ).order("next_due", desc=False).execute()
    
    return response.data


@router.post("")
async def create_schedule(data: ScheduleCreate, user: dict = Depends(get_current_user)):
    """Create a new schedule"""
    supabase = get_db()
    
    schedule_data = {
        "name": data.name,
        "frequency": data.frequency,
        "next_due": data.next_due.isoformat(),
        "reminder_days_before": data.reminder_days_before,
        "active": data.active,
        "created_by": user["id"]
    }
    
    response = supabase.table("evaluation_schedules").insert(schedule_data).execute()
    return response.data[0] if response.data else None


@router.get("/{schedule_id}")
async def get_schedule(schedule_id: str, user: dict = Depends(get_current_user)):
    """Get a single schedule by ID"""
    supabase = get_db()
    
    response = (
        supabase.table("evaluation_schedules")
        .select("*")
        .eq("id", schedule_id)
        .eq("created_by", user["id"])
        .execute()
    )
    
    if not response.data:
        raise HTTPException(status_code=404, detail="Schedule not found")
    
    return response.data[0]


@router.put("/{schedule_id}")
async def update_schedule(
    schedule_id: str, 
    data: ScheduleUpdate, 
    user: dict = Depends(get_current_user)
):
    """Update a schedule (only owner)"""
    supabase = get_db()
    
    # Owner-scoped lookup and update (service-role DB bypasses RLS).
    response = (
        supabase.table("evaluation_schedules")
        .select("*")
        .eq("id", schedule_id)
        .eq("created_by", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Schedule not found")
    
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    if 'next_due' in update_data and update_data['next_due']:
        update_data['next_due'] = update_data['next_due'].isoformat()
    
    response = (
        supabase.table("evaluation_schedules")
        .update(update_data)
        .eq("id", schedule_id)
        .eq("created_by", user["id"])
        .execute()
    )
    return response.data[0] if response.data else None


@router.delete("/{schedule_id}")
async def delete_schedule(schedule_id: str, user: dict = Depends(get_current_user)):
    """Delete a schedule (only owner)"""
    supabase = get_db()
    
    # Owner-scoped lookup and delete (service-role DB bypasses RLS).
    response = (
        supabase.table("evaluation_schedules")
        .select("id")
        .eq("id", schedule_id)
        .eq("created_by", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Schedule not found")
    
    supabase.table("evaluation_schedules").delete().eq("id", schedule_id).eq(
        "created_by", user["id"]
    ).execute()
    return {"message": "Schedule deleted successfully"}


@router.post("/{schedule_id}/trigger")
async def trigger_schedule_reminder(
    schedule_id: str, 
    user: dict = Depends(get_current_user)
):
    """Manually trigger a schedule reminder"""
    supabase = get_db()

    # Get owned schedule (service-role DB bypasses RLS).
    response = (
        supabase.table("evaluation_schedules")
        .select("*")
        .eq("id", schedule_id)
        .eq("created_by", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Schedule not found")

    schedule = response.data[0]

    # Email delivery must be configured; never report a success that was not sent.
    if not getattr(resend_client, "enabled", False):
        raise HTTPException(
            status_code=503,
            detail="Email sending is not configured (RESEND_API_KEY and resend package required)",
        )

    # Get user email
    profile_response = supabase.table("profiles").select("email").eq("id", user["id"]).execute()
    user_email = (
        profile_response.data[0].get("email")
        if profile_response.data and profile_response.data[0].get("email")
        else user.get("email")
    )
    if not user_email:
        raise HTTPException(status_code=503, detail="No recipient email available for schedule reminder")

    due_date = schedule.get("next_due")
    email_result = resend_client.send_schedule_reminder(
        user_email, schedule.get("name", "Evaluación programada"), due_date
    )

    if not email_result.get("success"):
        raise HTTPException(
            status_code=502,
            detail=email_result.get("error") or "Failed to send reminder",
        )

    # Calculate and update next_due only after a confirmed send
    raw_due = schedule["next_due"]
    current_due = (
        datetime.fromisoformat(raw_due.replace("Z", "+00:00"))
        if isinstance(raw_due, str)
        else raw_due
    )
    new_due = calculate_next_due(current_due, schedule["frequency"])

    supabase.table("evaluation_schedules").update({
        "next_due": new_due.isoformat()
    }).eq("id", schedule_id).eq("created_by", user["id"]).execute()

    return {"message": "Reminder triggered successfully", "next_due": new_due.isoformat()}