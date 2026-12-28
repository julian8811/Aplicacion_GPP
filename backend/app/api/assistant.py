import json
import re
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.assistant import build_action_plan_draft, build_root_cause, build_summary
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.llm import generate_json

router = APIRouter(prefix="/assistant", tags=["assistant"])

ISHIKAWA_CATEGORIES = (
    "mano_de_obra",
    "metodo",
    "maquina",
    "material",
    "medicion",
    "medio_ambiente",
)

ACTION_PLAN_STRING_FIELDS = (
    "title",
    "action",
    "why",
    "where",
    "how",
    "how_much",
    "responsible",
)


def _non_empty_str(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _valid_iso_date(value) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _string_list(value, require_non_empty: bool) -> bool:
    if not isinstance(value, list):
        return False
    if require_non_empty and not value:
        return False
    return all(_non_empty_str(item) for item in value)


def _call_llm(system_prompt: str, user_prompt: str) -> Optional[dict]:
    try:
        result = generate_json(system_prompt, user_prompt)
    except Exception:
        return None
    return result if isinstance(result, dict) else None


def _action_plan_prompts(result: dict):
    draft = result["draft"]
    system_prompt = (
        "Eres un asistente de inocuidad alimentaria. Responde solo con JSON válido, "
        "sin markdown, con las claves title, action, why, where, how, how_much, "
        "responsible, progress, due_date y rationale."
    )
    user_prompt = (
        f"Aspecto: {result['aspect']}\n"
        f"Porcentaje actual: {result['current_pct']}%\n"
        f"Nivel de madurez: {result['maturity_code']}\n"
        f"Recomendación: {draft['action']}\n"
        f"Brecha: {draft['why']}\n"
        f"Fecha de vencimiento sugerida: {draft['due_date']}\n"
        "Devuelve JSON con title, action, why, where, how, how_much y responsible "
        "(textos no vacíos), progress (entero 0-100), due_date (YYYY-MM-DD) y rationale."
    )
    return system_prompt, user_prompt


def _valid_action_plan_llm(data: dict) -> bool:
    if not all(_non_empty_str(data.get(field)) for field in ACTION_PLAN_STRING_FIELDS):
        return False
    if not _non_empty_str(data.get("rationale")):
        return False
    progress = data.get("progress")
    if (
        isinstance(progress, bool)
        or not isinstance(progress, int)
        or not 0 <= progress <= 100
    ):
        return False
    return _valid_iso_date(data.get("due_date"))


def _summary_prompts(result: dict):
    system_prompt = (
        "Eres un asistente de gestión de calidad. Responde solo con JSON válido, "
        "sin markdown, con las claves summary (texto no vacío), highlights "
        "(lista no vacía de textos) y priorities (lista de textos)."
    )
    user_prompt = (
        f"Resumen actual: {result['summary']}\n"
        f"Hallazgos: {json.dumps(result['highlights'], ensure_ascii=False)}\n"
        f"Prioridades: {json.dumps(result['priorities'], ensure_ascii=False)}\n"
        f"Métricas: {json.dumps(result['metrics'], ensure_ascii=False, sort_keys=True)}\n"
        "Devuelve JSON con summary, highlights y priorities."
    )
    return system_prompt, user_prompt


def _valid_summary_llm(data: dict) -> bool:
    if not _non_empty_str(data.get("summary")):
        return False
    if not _string_list(data.get("highlights"), require_non_empty=True):
        return False
    return _string_list(data.get("priorities"), require_non_empty=False)


def _root_cause_prompts(title: str, description: Optional[str]):
    system_prompt = (
        "Eres un especialista en análisis de causa raíz. Responde solo con JSON "
        "válido, sin markdown, con las claves five_whys (lista de exactamente 5 "
        "textos no vacíos), root_cause_guess, ishikawa_category (mano_de_obra, "
        "metodo, maquina, material, medicion o medio_ambiente), corrective_action "
        "y preventive_action."
    )
    user_prompt = (
        f"Título: {title}\n"
        f"Descripción: {description or ''}\n"
        "Devuelve JSON con five_whys, root_cause_guess, ishikawa_category, "
        "corrective_action y preventive_action."
    )
    return system_prompt, user_prompt


def _valid_root_cause_llm(data: dict) -> bool:
    five_whys = data.get("five_whys")
    if not isinstance(five_whys, list) or len(five_whys) != 5:
        return False
    if not all(_non_empty_str(item) for item in five_whys):
        return False
    for field in ("root_cause_guess", "corrective_action", "preventive_action"):
        if not _non_empty_str(data.get(field)):
            return False
    return data.get("ishikawa_category") in ISHIKAWA_CATEGORIES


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
        deterministic = build_action_plan_draft(evaluation, data.aspect)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    system_prompt, user_prompt = _action_plan_prompts(deterministic)
    llm_data = _call_llm(system_prompt, user_prompt)
    if not llm_data or not _valid_action_plan_llm(llm_data):
        return deterministic

    return {
        **deterministic,
        "source": "llm",
        "rationale": llm_data["rationale"],
        "draft": {
            "title": llm_data["title"],
            "action": llm_data["action"],
            "why": llm_data["why"],
            "where": llm_data["where"],
            "how": llm_data["how"],
            "how_much": llm_data["how_much"],
            "responsible": llm_data["responsible"],
            "progress": llm_data["progress"],
            "due_date": llm_data["due_date"],
        },
    }


@router.post("/summary")
async def summary(data: SummaryRequest, user: dict = Depends(get_current_user)):
    """Build an improvement summary for an owned evaluation."""
    supabase = get_db()
    evaluation = _resolve_evaluation(supabase, user["id"], data.evaluation_id)
    deterministic = build_summary(
        evaluation,
        risks=_owned_rows(supabase, "risks", user["id"]),
        nonconformities=_owned_rows(supabase, "nonconformities", user["id"]),
        action_plans=_owned_rows(supabase, "action_plans", user["id"]),
        documents=_owned_rows(supabase, "documents", user["id"]),
    )

    system_prompt, user_prompt = _summary_prompts(deterministic)
    llm_data = _call_llm(system_prompt, user_prompt)
    if not llm_data or not _valid_summary_llm(llm_data):
        return deterministic

    return {
        **deterministic,
        "source": "llm",
        "summary": llm_data["summary"],
        "highlights": list(llm_data["highlights"]),
        "priorities": list(llm_data["priorities"]),
    }


@router.post("/root-cause")
async def root_cause(
    data: RootCauseRequest, user: dict = Depends(get_current_user)
):
    """Suggest a 5-whys root cause analysis template."""
    deterministic = build_root_cause(data.title, data.description)
    system_prompt, user_prompt = _root_cause_prompts(
        (data.title or "").strip(), data.description
    )
    llm_data = _call_llm(system_prompt, user_prompt)
    if not llm_data or not _valid_root_cause_llm(llm_data):
        return deterministic

    return {
        **deterministic,
        "source": "llm",
        "method": "5_porques",
        "five_whys": list(llm_data["five_whys"]),
        "root_cause_guess": llm_data["root_cause_guess"],
        "ishikawa_category": llm_data["ishikawa_category"],
        "corrective_action": llm_data["corrective_action"],
        "preventive_action": llm_data["preventive_action"],
    }
