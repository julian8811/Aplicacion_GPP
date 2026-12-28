from fastapi import APIRouter, HTTPException, Depends
from app.api._ownership import ensure_owned
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.maturity import build_maturity
from app.webhooks import dispatch_event
from pydantic import BaseModel
from typing import Optional, List, Dict, Any

router = APIRouter(prefix="/evaluations", tags=["evaluations"])


class EvaluationCreate(BaseModel):
    general_pct: float = 0
    pa_pct: float = 0
    po_pct: float = 0
    evaluaciones_pa: Dict[str, Dict[str, int]] = {}
    evaluaciones_po: Dict[str, Dict[str, int]] = {}
    establishment_name: Optional[str] = None
    site_id: Optional[str] = None


class EvaluationUpdate(BaseModel):
    general_pct: Optional[float] = None
    pa_pct: Optional[float] = None
    po_pct: Optional[float] = None
    evaluaciones_pa: Optional[Dict[str, Dict[str, int]]] = None
    evaluaciones_po: Optional[Dict[str, Dict[str, int]]] = None
    establishment_name: Optional[str] = None
    site_id: Optional[str] = None


def _build_questions_from_evals(
    evals_pa: Dict[str, Dict[str, int]],
    evals_po: Dict[str, Dict[str, int]]
) -> List[Dict[str, Any]]:
    """Build questions array from evaluation data, enriching with question text and context."""
    questions = []

    # Process PA evaluations
    for aspect, categories in MATRIZ_PA.items():
        if aspect not in evals_pa:
            continue
        aspect_evals = evals_pa[aspect]
        for category, questions_list in categories.items():
            for q in questions_list:
                qid = q["id"]
                if qid in aspect_evals:
                    rating = aspect_evals[qid]
                    questions.append({
                        "aspect": aspect,
                        "question": q["pregunta"],
                        "context": q.get("contexto", ""),
                        "rating": rating,
                        "percentage": (rating / 5) * 100
                    })

    # Process PO evaluations
    for aspect, categories in MATRIZ_PO.items():
        if aspect not in evals_po:
            continue
        aspect_evals = evals_po[aspect]
        for category, questions_list in categories.items():
            for q in questions_list:
                qid = q["id"]
                if qid in aspect_evals:
                    rating = aspect_evals[qid]
                    questions.append({
                        "aspect": aspect,
                        "question": q["pregunta"],
                        "context": q.get("contexto", ""),
                        "rating": rating,
                        "percentage": (rating / 5) * 100
                    })

    return questions


def _compute_breakdown(evals: Dict[str, Dict[str, int]], matriz: Dict) -> Dict[str, float]:
    """Compute aspect breakdown percentages from evaluation data."""
    breakdown = {}
    for aspect, categories in matriz.items():
        if aspect not in evals:
            breakdown[aspect] = 0.0
            continue
        aspect_evals = evals[aspect]
        ratings = []
        for category, questions_list in categories.items():
            for q in questions_list:
                qid = q["id"]
                if qid in aspect_evals:
                    ratings.append(aspect_evals[qid])
        if ratings:
            avg_rating = sum(ratings) / len(ratings)
            breakdown[aspect] = (avg_rating / 5) * 100
        else:
            breakdown[aspect] = 0.0
    return breakdown


def _compute_priority(pa_pct: float, po_pct: float) -> str:
    """Compute priority based on the difference between PA and PO percentages."""
    if pa_pct < po_pct - 5:
        return "PA"
    elif po_pct < pa_pct - 5:
        return "PO"
    else:
        return "BALANCED"


@router.get("")
async def list_evaluations(user: dict = Depends(get_current_user)):
    """List all evaluations for the current user"""
    supabase = get_db()
    response = (
        supabase.table("evaluations")
        .select("*")
        .eq("owner_id", user["id"])
        .order("fecha", desc=True)
        .execute()
    )
    return response.data


@router.post("")
async def create_evaluation(data: EvaluationCreate, user: dict = Depends(get_current_user)):
    """Create a new evaluation"""
    supabase = get_db()
    if data.site_id is not None:
        ensure_owned(supabase, "sites", data.site_id, user["id"], "Site not found")
    establishment_name = data.establishment_name
    if not establishment_name:
        try:
            profile_response = (
                supabase.table("profiles")
                .select("establishment_name")
                .eq("id", user["id"])
                .execute()
            )
            if profile_response.data:
                establishment_name = profile_response.data[0].get("establishment_name") or None
        except Exception:
            establishment_name = None
    evaluation_data = {
        "general_pct": data.general_pct,
        "pa_pct": data.pa_pct,
        "po_pct": data.po_pct,
        "evaluaciones_pa": data.evaluaciones_pa,
        "evaluaciones_po": data.evaluaciones_po,
        "owner_id": user["id"],
        "establishment_name": establishment_name,
        "site_id": data.site_id,
    }
    response = supabase.table("evaluations").insert(evaluation_data).execute()
    new_row = response.data[0] if response.data else None
    try:
        row = new_row or {}
        dispatch_event(
            supabase,
            user["id"],
            "evaluation.created",
            {
                "evaluation_id": row.get("id"),
                "general_pct": row.get("general_pct"),
                "pa_pct": row.get("pa_pct"),
                "po_pct": row.get("po_pct"),
                "site_id": row.get("site_id"),
                "public_link_id": row.get("public_link_id"),
            },
        )
    except Exception:
        pass
    return new_row


@router.get("/{evaluation_id}")
async def get_evaluation(evaluation_id: str, user: dict = Depends(get_current_user)):
    """Get a specific evaluation with enriched breakdown data"""
    supabase = get_db()
    response = supabase.table("evaluations").select("*").eq("id", evaluation_id).eq("owner_id", user["id"]).execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Evaluation not found")

    evaluation = response.data[0]

    # Get evaluation data
    evals_pa = evaluation.get("evaluaciones_pa", {})
    evals_po = evaluation.get("evaluaciones_po", {})
    pa_pct = evaluation.get("pa_pct", 0)
    po_pct = evaluation.get("po_pct", 0)

    # Compute breakdowns
    pa_breakdown = _compute_breakdown(evals_pa, MATRIZ_PA)
    po_breakdown = _compute_breakdown(evals_po, MATRIZ_PO)

    # Build questions array
    questions = _build_questions_from_evals(evals_pa, evals_po)

    # Compute priority
    priority = _compute_priority(pa_pct, po_pct)

    # Compute maturity level N1-N5 from the real aspect breakdown
    maturity = build_maturity(evaluation.get("general_pct", 0) or 0, pa_breakdown, po_breakdown)

    # Enrich the evaluation response
    evaluation["pa_breakdown"] = pa_breakdown
    evaluation["po_breakdown"] = po_breakdown
    evaluation["questions"] = questions
    evaluation["priority"] = priority
    evaluation["maturity"] = maturity

    return evaluation


@router.put("/{evaluation_id}")
async def update_evaluation(evaluation_id: str, data: EvaluationUpdate, user: dict = Depends(get_current_user)):
    """Update an evaluation"""
    supabase = get_db()

    # Check ownership
    response = supabase.table("evaluations").select("*").eq("id", evaluation_id).eq("owner_id", user["id"]).execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Evaluation not found")
    if data.site_id is not None:
        ensure_owned(supabase, "sites", data.site_id, user["id"], "Site not found")

    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    response = (
        supabase.table("evaluations")
        .update(update_data)
        .eq("id", evaluation_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    return response.data[0] if response.data else None


@router.delete("/{evaluation_id}")
async def delete_evaluation(evaluation_id: str, user: dict = Depends(get_current_user)):
    """Delete an evaluation"""
    supabase = get_db()

    # Check ownership
    response = supabase.table("evaluations").select("id").eq("id", evaluation_id).eq("owner_id", user["id"]).execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Evaluation not found")

    supabase.table("evaluations").delete().eq("id", evaluation_id).eq("owner_id", user["id"]).execute()
    return {"message": "Deleted successfully"}