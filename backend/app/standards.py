"""Referential ISO 9001 chapter compliance built from GPP aspect breakdowns."""

ISO_CHAPTERS = [
    {
        "code": "4",
        "title": "Contexto de la organización",
        "description": "Comprensión de la organización y su contexto, partes interesadas y alcance del sistema de gestión.",
    },
    {
        "code": "5",
        "title": "Liderazgo",
        "description": "Compromiso de la alta dirección, política de calidad, roles y responsabilidades.",
    },
    {
        "code": "6",
        "title": "Planificación",
        "description": "Riesgos y oportunidades, objetivos de calidad y planificación de cambios.",
    },
    {
        "code": "7",
        "title": "Apoyo",
        "description": "Recursos, competencia, toma de conciencia, comunicación e información documentada.",
    },
    {
        "code": "8",
        "title": "Operación",
        "description": "Planificación y control operacional, requisitos, diseño, compras y producción.",
    },
    {
        "code": "9",
        "title": "Evaluación del desempeño",
        "description": "Seguimiento, medición, auditoría interna y revisión por la dirección.",
    },
    {
        "code": "10",
        "title": "Mejora",
        "description": "No conformidad, acción correctiva y mejora continua.",
    },
]

ASPECT_TO_CHAPTERS = {
    "PLANEACIÓN": ["4", "5", "6"],
    "ORGANIZACIÓN": ["5", "7"],
    "DIRECCIÓN": ["5", "7"],
    "CONTROL": ["9", "10"],
    "LOGÍSTICA DE COMPRAS": ["8"],
    "GESTIÓN DE PRODUCCIÓN": ["7", "8"],
    "LOGÍSTICA EXTERNA": ["8", "9"],
}

FRAMEWORK_LABEL = "ISO 9001 (referencial)"


def _status_for_pct(pct: float) -> str:
    if pct >= 75:
        return "Cumple"
    if pct >= 50:
        return "Parcial"
    return "Brecha"


def build_compliance(pa_breakdown, po_breakdown) -> dict:
    """Compute referential ISO 9001 chapter compliance from aspect breakdowns."""
    aspects = []
    for aspect, pct in (pa_breakdown or {}).items():
        aspects.append({
            "aspect": aspect,
            "pct": round(float(pct), 1),
            "category": "PA",
        })
    for aspect, pct in (po_breakdown or {}).items():
        aspects.append({
            "aspect": aspect,
            "pct": round(float(pct), 1),
            "category": "PO",
        })

    chapters = []
    for chapter in ISO_CHAPTERS:
        code = chapter["code"]
        chapter_aspects = [
            dict(item)
            for item in aspects
            if code in ASPECT_TO_CHAPTERS.get(item["aspect"], [])
        ]
        pcts = [item["pct"] for item in chapter_aspects]
        compliance_pct = round(sum(pcts) / len(pcts), 1) if pcts else 0.0
        chapters.append({
            "code": code,
            "title": chapter["title"],
            "description": chapter["description"],
            "compliance_pct": compliance_pct,
            "status": _status_for_pct(compliance_pct),
            "aspects": chapter_aspects,
        })

    mapped_pcts = [
        item["pct"]
        for item in aspects
        if ASPECT_TO_CHAPTERS.get(item["aspect"])
    ]
    overall_pct = round(sum(mapped_pcts) / len(mapped_pcts), 1) if mapped_pcts else 0.0
    return {
        "framework": FRAMEWORK_LABEL,
        "overall_pct": overall_pct,
        "chapters": chapters,
    }
