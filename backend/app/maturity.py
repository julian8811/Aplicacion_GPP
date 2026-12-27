"""Maturity model (N1-N5) for GPP evaluations.

Boundaries (upper-inclusive per level):
- N1 Inicial: 0 <= pct <= 20
- N2 Básico: 20 < pct <= 40
- N3 Definido: 40 < pct <= 60
- N4 Gestionado: 60 < pct <= 80
- N5 Optimizado: 80 < pct <= 100
"""
from app.recomendaciones import MATRIZ_RECOMENDACIONES

LEVELS = {
    1: {
        "code": "N1",
        "label": "Inicial",
        "description": "Nivel inicial: practicas no formalizadas y resultados sin medicion.",
        "upper_bound": 20.0,
    },
    2: {
        "code": "N2",
        "label": "Básico",
        "description": "Nivel basico: practicas iniciales en proceso de estandarizacion.",
        "upper_bound": 40.0,
    },
    3: {
        "code": "N3",
        "label": "Definido",
        "description": "Nivel definido: procesos documentados con control parcial.",
        "upper_bound": 60.0,
    },
    4: {
        "code": "N4",
        "label": "Gestionado",
        "description": "Nivel gestionado: procesos medidos y controlados sistematicamente.",
        "upper_bound": 80.0,
    },
    5: {
        "code": "N5",
        "label": "Optimizado",
        "description": "Nivel optimizado: mejora continua basada en datos.",
        "upper_bound": 100.0,
    },
}

GENERIC_NEXT_ACTION = (
    "Definir y ejecutar acciones de mejora sobre este aspecto para aumentar su nivel de madurez."
)


def _clamp_pct(value) -> float:
    try:
        pct = float(value)
    except (TypeError, ValueError):
        pct = 0.0
    if pct < 0:
        pct = 0.0
    if pct > 100:
        pct = 100.0
    return round(pct, 1)


def _level_for_pct(pct: float) -> int:
    if pct <= LEVELS[1]["upper_bound"]:
        return 1
    if pct <= LEVELS[2]["upper_bound"]:
        return 2
    if pct <= LEVELS[3]["upper_bound"]:
        return 3
    if pct <= LEVELS[4]["upper_bound"]:
        return 4
    return 5


def _aspect_next_action(aspect: str) -> str:
    recommendations = MATRIZ_RECOMENDACIONES.get(aspect)
    if recommendations:
        first = next(iter(recommendations.values()), None)
        if first:
            return first
    return GENERIC_NEXT_ACTION


def _overall_next_action(level: int, next_level) -> str:
    if level == 5 or next_level is None:
        return "Mantener el nivel alcanzado y replicar las mejores practicas en toda la organizacion."
    return (
        f"Priorizar acciones sobre los aspectos con mayor brecha para avanzar al nivel "
        f"N{next_level}."
    )


def _level_payload(pct, aspect=None) -> dict:
    pct = _clamp_pct(pct)
    level = _level_for_pct(pct)
    info = LEVELS[level]
    if level < 5:
        next_level = level + 1
        next_info = LEVELS[next_level]
        gap = round(max(0.0, info["upper_bound"] - pct), 1)
        next_label = next_info["label"]
    else:
        next_level = None
        next_label = None
        gap = None
    next_action = (
        _aspect_next_action(aspect)
        if aspect is not None
        else _overall_next_action(level, next_level)
    )
    return {
        "pct": pct,
        "level": level,
        "code": info["code"],
        "label": info["label"],
        "description": info["description"],
        "next_level": next_level,
        "next_label": next_label,
        "gap_to_next": gap,
        "next_action": next_action,
    }


def build_maturity(general_pct, pa_breakdown, po_breakdown) -> dict:
    """Build the maturity payload from the general percentage and aspect breakdowns."""
    by_aspect = {}
    for breakdown in (pa_breakdown or {}, po_breakdown or {}):
        for aspect, pct in breakdown.items():
            by_aspect[aspect] = _level_payload(pct, aspect=aspect)
    return {
        "overall": _level_payload(general_pct or 0),
        "by_aspect": by_aspect,
    }
