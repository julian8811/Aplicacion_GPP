from fastapi import APIRouter, HTTPException, Depends
from app.api.evaluations import _compute_breakdown
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.standards import build_compliance

router = APIRouter(prefix="/standards", tags=["standards"])


@router.get("/{evaluation_id}")
async def get_standards(evaluation_id: str, user: dict = Depends(get_current_user)):
    """Get referential ISO 9001 compliance for an owned evaluation."""
    supabase = get_db()
    response = (
        supabase.table("evaluations")
        .select("*")
        .eq("id", evaluation_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Evaluation not found")

    evaluation = response.data[0]
    pa_breakdown = _compute_breakdown(evaluation.get("evaluaciones_pa", {}) or {}, MATRIZ_PA)
    po_breakdown = _compute_breakdown(evaluation.get("evaluaciones_po", {}) or {}, MATRIZ_PO)
    return build_compliance(pa_breakdown, po_breakdown)
