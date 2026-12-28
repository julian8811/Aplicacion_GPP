"""Deterministic improvement assistant rules (no LLM, human-review suggestions)."""
from datetime import date, timedelta
from typing import Optional

from app.api.evaluations import _compute_breakdown
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.maturity import GENERIC_NEXT_ACTION, build_maturity
from app.recomendaciones import MATRIZ_RECOMENDACIONES
from app.standards import build_compliance

ASSISTANT_SOURCE = "reglas"

ACTION_PLAN_RATIONALE = (
    "Sugerencia generada a partir de la brecha del aspecto y el catálogo de recomendaciones."
)

ASPECT_ORDER = list(MATRIZ_PA.keys()) + list(MATRIZ_PO.keys())

COMPLETED_STATUSES = {"completada", "completado", "completed", "done"}


def fmt(value) -> str:
    """Format numbers as integers when whole, otherwise one decimal."""
    if value is None:
        return "0"
    try:
        number = float(value)
    except (TypeError, ValueError):
        return str(value)
    rounded = round(number, 1)
    if rounded == int(rounded):
        return str(int(rounded))
    return f"{rounded:.1f}"


def _breakdowns(evaluation: dict):
    evals_pa = evaluation.get("evaluaciones_pa") or {}
    evals_po = evaluation.get("evaluaciones_po") or {}
    return (
        _compute_breakdown(evals_pa, MATRIZ_PA),
        _compute_breakdown(evals_po, MATRIZ_PO),
    )


def _ordered_aspects(pa_breakdown: dict, po_breakdown: dict):
    ordered = [
        aspect
        for aspect in ASPECT_ORDER
        if aspect in pa_breakdown or aspect in po_breakdown
    ]
    for breakdown in (pa_breakdown, po_breakdown):
        for aspect in breakdown:
            if aspect not in ordered:
                ordered.append(aspect)
    return ordered


def _aspect_pcts(pa_breakdown: dict, po_breakdown: dict) -> dict:
    return {**pa_breakdown, **po_breakdown}


def _first_recommendation(aspect: str) -> str:
    recommendations = MATRIZ_RECOMENDACIONES.get(aspect)
    if recommendations:
        first = next(iter(recommendations.values()), None)
        if first:
            return first
    return GENERIC_NEXT_ACTION


def build_action_plan_draft(evaluation: dict, aspect: Optional[str] = None) -> dict:
    pa_breakdown, po_breakdown = _breakdowns(evaluation)
    pcts = _aspect_pcts(pa_breakdown, po_breakdown)
    ordered = _ordered_aspects(pa_breakdown, po_breakdown)

    if aspect is not None:
        selected = aspect.strip()
        if selected not in pcts:
            raise ValueError(f"Aspect not found: {aspect}")
    else:
        if not ordered:
            raise ValueError("No aspects available for this evaluation")
        selected = min(ordered, key=lambda name: pcts[name])

    maturity = build_maturity(
        evaluation.get("general_pct") or 0, pa_breakdown, po_breakdown
    )
    info = maturity["by_aspect"][selected]
    current_pct = round(float(info["pct"]), 1)
    recommendation = _first_recommendation(selected)

    if info.get("next_level"):
        why = (
            f"El aspecto {selected} está en {fmt(current_pct)}% (nivel {info['code']}) "
            f"y requiere {fmt(info.get('gap_to_next'))} puntos para avanzar al siguiente nivel."
        )
    else:
        why = (
            f"El aspecto {selected} está en {fmt(current_pct)}% (nivel {info['code']}) "
            f"y conviene sostener las prácticas actuales."
        )

    due_date = (date.today() + timedelta(days=30)).isoformat()
    return {
        "source": ASSISTANT_SOURCE,
        "evaluation_id": evaluation.get("id"),
        "aspect": selected,
        "current_pct": current_pct,
        "maturity_code": info["code"],
        "rationale": ACTION_PLAN_RATIONALE,
        "draft": {
            "title": f"Fortalecer {selected}",
            "action": recommendation,
            "why": why,
            "where": f"Proceso relacionado con {selected}",
            "how": recommendation,
            "how_much": "Por definir",
            "responsible": "Líder del proceso",
            "progress": 0,
            "due_date": due_date,
        },
    }


def _risk_level_for_row(row: dict):
    probability = row.get("probability")
    impact = row.get("impact")
    if probability is not None and impact is not None:
        try:
            score = int(probability) * int(impact)
        except (TypeError, ValueError):
            score = None
        if score is not None:
            if score >= 16:
                return "critico"
            if score >= 9:
                return "alto"
            if score >= 5:
                return "medio"
            return "bajo"
    level = row.get("risk_level")
    return str(level).strip().lower() if isinstance(level, str) else None


def build_summary(
    evaluation: dict,
    risks=None,
    nonconformities=None,
    action_plans=None,
    documents=None,
) -> dict:
    pa_breakdown, po_breakdown = _breakdowns(evaluation)
    pcts = _aspect_pcts(pa_breakdown, po_breakdown)
    ordered = _ordered_aspects(pa_breakdown, po_breakdown)

    general_pct = round(float(evaluation.get("general_pct") or 0), 1)
    maturity = build_maturity(
        evaluation.get("general_pct") or 0, pa_breakdown, po_breakdown
    )
    compliance = build_compliance(pa_breakdown, po_breakdown)
    overall_compliance = round(float(compliance.get("overall_pct") or 0), 1)

    risks = risks or []
    nonconformities = nonconformities or []
    action_plans = action_plans or []
    documents = documents or []

    open_nonconformities = sum(
        1
        for row in nonconformities
        if str(row.get("status") or "").strip().lower() != "cerrada"
    )
    high_open_risks = sum(
        1
        for row in risks
        if str(row.get("type") or "riesgo").strip().lower() == "riesgo"
        and _risk_level_for_row(row) in ("critico", "alto")
        and str(row.get("status") or "").strip().lower()
        in ("abierto", "en_tratamiento")
    )
    pending_actions = sum(
        1
        for row in action_plans
        if str(row.get("status") or "").strip().lower() not in COMPLETED_STATUSES
    )
    current_documents = sum(
        1
        for row in documents
        if str(row.get("status") or "").strip().lower() == "vigente"
    )

    overall = maturity["overall"]
    metrics = {
        "general_pct": general_pct,
        "maturity_code": overall["code"],
        "maturity_label": overall["label"],
        "overall_compliance": overall_compliance,
        "open_nonconformities": open_nonconformities,
        "high_open_risks": high_open_risks,
        "pending_actions": pending_actions,
        "current_documents": current_documents,
    }

    summary = (
        f"La evaluación alcanza {fmt(general_pct)}% (nivel {overall['code']} {overall['label']}) "
        f"y el cumplimiento ISO referencial es {fmt(overall_compliance)}%. "
        f"Hay {open_nonconformities} no conformidades abiertas, "
        f"{high_open_risks} riesgos altos o críticos abiertos y "
        f"{pending_actions} planes de acción pendientes."
    )

    if ordered:
        best = max(ordered, key=lambda name: pcts[name])
        worst = min(ordered, key=lambda name: pcts[name])
        highlights = [
            f"Fortaleza principal: {best} ({fmt(pcts[best])}%).",
            f"Mayor brecha: {worst} ({fmt(pcts[worst])}%).",
        ]
        weak = [
            (pcts[name], idx, name)
            for idx, name in enumerate(ordered)
            if pcts[name] < 60
        ]
        weak.sort(key=lambda item: (item[0], item[1]))
        priorities = [_first_recommendation(name) for _, _, name in weak[:3]]
    else:
        highlights = []
        priorities = []

    return {
        "source": ASSISTANT_SOURCE,
        "evaluation_id": evaluation.get("id"),
        "summary": summary,
        "highlights": highlights,
        "priorities": priorities,
        "metrics": metrics,
    }


def build_root_cause(title: str, description: Optional[str] = None) -> dict:
    clean_title = (title or "").strip()
    return {
        "source": ASSISTANT_SOURCE,
        "method": "5_porques",
        "five_whys": [
            "¿Qué ocurrió y dónde se detectó?",
            "¿Por qué se produjo esa situación?",
            "¿Por qué no se detectó a tiempo?",
            "¿Por qué el control existente no lo evitó?",
            "¿Qué práctica o estándar falta y debe definirse?",
        ],
        "root_cause_guess": "Falta de estandarización del proceso y control insuficiente de registros.",
        "ishikawa_category": "metodo",
        "corrective_action": (
            f"Estandarizar y documentar el control relacionado con: {clean_title}."
        ),
        "preventive_action": (
            "Definir un control preventivo y verificar su eficacia en la próxima revisión."
        ),
    }
