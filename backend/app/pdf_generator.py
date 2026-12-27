from fpdf import FPDF
from datetime import datetime
import base64
import io
import unicodedata
import urllib.parse
import urllib.request

from app.api.matrices import MATRIZ_PA, MATRIZ_PO


PA_ASPECT_DISPLAY = {
    "PLANEACIÓN": "Planeación",
    "ORGANIZACIÓN": "Organización",
    "DIRECCIÓN": "Dirección",
    "CONTROL": "Control",
}

PO_ASPECT_DISPLAY = {
    "LOGÍSTICA DE COMPRAS": "Logística de Compras",
    "GESTIÓN DE PRODUCCIÓN": "Gestión de Producción",
    "LOGÍSTICA EXTERNA": "Logística Externa",
}


def _action_plan_field(plan, *keys):
    """Return the first non-empty value for the given action-plan field keys."""
    for key in keys:
        value = plan.get(key)
        if value is not None and value != "":
            return value
    return ""


def _normalize_aspect_key(value):
    """Normalize an aspect key (case/accent-insensitive) for tolerant matching."""
    text = unicodedata.normalize("NFKD", str(value or ""))
    stripped = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(stripped.upper().split())


def _lookup_aspect_evals(evals, aspect):
    """Find evaluation answers for an aspect, tolerating legacy unaccented keys."""
    if not isinstance(evals, dict):
        return {}
    if aspect in evals:
        return evals.get(aspect) or {}
    target = _normalize_aspect_key(aspect)
    for key, value in evals.items():
        if _normalize_aspect_key(key) == target:
            return value or {}
    return {}


def _compute_breakdown_from_matrix(evals, matriz, display):
    breakdown = {}
    for aspect, categories in matriz.items():
        aspect_evals = _lookup_aspect_evals(evals, aspect)
        ratings = []
        if isinstance(aspect_evals, dict):
            for questions in categories.values():
                for q in questions:
                    qid = q.get("id")
                    if qid in aspect_evals and isinstance(aspect_evals[qid], (int, float)):
                        ratings.append(aspect_evals[qid])
            if not ratings:
                # Legacy/short-form question keys that do not match matrix ids
                # still produce a meaningful average instead of a hard 0%.
                ratings = [
                    value for value in aspect_evals.values()
                    if isinstance(value, (int, float))
                ]
        pct = ((sum(ratings) / len(ratings)) / 5 * 100) if ratings else 0
        breakdown[display.get(aspect, aspect)] = pct
    return breakdown


def _safe_text(value) -> str:
    """Return text encodable by the PDF core font (latin-1)."""
    return str(value if value is not None else "").encode("latin-1", "replace").decode("latin-1")


def crear_pdf_auditoria(nombre_est, fecha, resultados, evals_pa, evals_po,
                        matriz_pa=None, matriz_po=None, recommendations=None, action_plans=None,
                        logo_url=None, primary_color=None, footer_text=None,
                        maturity=None, standards=None, trend=None):
    """
    Generate professional PDF audit report for GPP evaluation.

    Args:
        nombre_est: Establishment name
        fecha: Date of report
        resultados: Dict with general_pct, pa_pct, po_pct
        evals_pa: PA evaluation data {aspect: {question_id: rating}}
        evals_po: PO evaluation data {aspect: {question_id: rating}}
        matriz_pa: PA matrix data (optional)
        matriz_po: PO matrix data (optional)
        recommendations: List of {aspect, element, recommendation, priority}
        action_plans: List of action plans
        logo_url: URL to logo image for PDF header (optional)
        primary_color: Hex color for header and accents (optional, default blue)
        footer_text: Custom text for footer (optional)
    """
    # Default primary color to blue if not provided
    if not primary_color:
        primary_color = "#172139"

    # Parse hex color to RGB
    header_rgb = _hex_to_rgb(primary_color)

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)

    # === PAGE 1: Header and Summary ===
    pdf.add_page()

    # Header with optional logo and branding
    if logo_url:
        try:
            # Try to fetch and embed logo
            logo_data = _fetch_image_data(logo_url)
            if logo_data:
                # Add logo on the right side
                pdf.image(logo_data, x=150, y=8, w=40)
        except Exception:
            # If logo fails, just use text header
            pass

    # Colored header bar
    pdf.set_fill_color(*header_rgb)
    pdf.rect(0, 0, 210, 40, 'F')
    pdf.set_font("Helvetica", "B", 20)
    pdf.set_text_color(255, 255, 255)
    pdf.set_y(10)
    pdf.cell(0, 15, "AUDITORIA GPP", ln=True, align="C")
    pdf.set_font("Helvetica", "", 14)
    pdf.cell(0, 10, f"Establecimiento: {nombre_est}", ln=True, align="C")
    pdf.ln(25)

    # Reset text color
    pdf.set_text_color(0, 0, 0)

    # Date
    pdf.set_font("Helvetica", "", 11)
    fecha_formateada = fecha.strftime("%d/%m/%Y") if isinstance(fecha, (datetime, str)) and not isinstance(fecha, str) else str(fecha)
    if isinstance(fecha, str):
        try:
            fecha_dt = datetime.strptime(fecha, "%Y-%m-%d")
            fecha_formateada = fecha_dt.strftime("%d/%m/%Y")
        except:
            fecha_formateada = fecha
    pdf.cell(0, 8, f"Fecha del Informe: {fecha_formateada}", ln=True)
    pdf.ln(10)

    # Summary Section Title
    pdf.set_font("Helvetica", "B", 14)
    pdf.set_fill_color(236, 240, 241)
    pdf.cell(0, 10, "RESUMEN DE RESULTADOS", ln=True, fill=True)
    pdf.ln(5)

    # Main percentages with visual indicators
    general_pct = resultados.get("general", {}).get("porcentaje", resultados.get("general_pct", 0))
    pa_pct = resultados.get("pa", {}).get("porcentaje", resultados.get("pa_pct", 0))
    po_pct = resultados.get("po", {}).get("porcentaje", resultados.get("po_pct", 0))

    # General percentage gauge
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "Indice de Cumplimiento General", ln=True)
    _draw_gauge(pdf, general_pct)
    pdf.ln(5)

    # PA and PO percentages
    pdf.set_font("Helvetica", "", 11)
    pdf.cell(90, 8, f"Proceso Administrativo (PA): {pa_pct:.1f}%", ln=True)
    pdf.cell(90, 8, f"Proceso Operativo (PO): {po_pct:.1f}%", ln=True)
    pdf.ln(10)

    # Determine priority
    priority = "BALANCED"
    if pa_pct < po_pct:
        priority = "PA"
    elif po_pct < pa_pct:
        priority = "PO"

    pdf.set_font("Helvetica", "B", 11)
    priority_colors = {"PA": (231, 76, 60), "PO": (230, 126, 34), "BALANCED": (46, 204, 113)}
    r, g, b = priority_colors.get(priority, (0, 0, 0))
    pdf.set_text_color(r, g, b)
    priority_labels = {"PA": "Prioridad en Proceso Administrativo", "PO": "Prioridad en Proceso Operativo", "BALANCED": "Procesos Equilibrados"}
    pdf.cell(0, 8, priority_labels.get(priority, ""), ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.ln(10)

    # === Executive Summary / Maturity / ISO 9001 (optional) ===
    if maturity and isinstance(maturity, dict) and maturity.get("overall"):
        overall = maturity.get("overall") or {}
        pdf.set_font("Helvetica", "B", 14)
        pdf.set_fill_color(236, 240, 241)
        pdf.cell(0, 10, "RESUMEN EJECUTIVO", ln=True, fill=True)
        pdf.ln(3)
        pdf.set_font("Helvetica", "B", 11)
        pdf.cell(
            0,
            7,
            _safe_text(
                f"Nivel de Madurez: N{overall.get('level', 1)} - {overall.get('label', '')} "
                f"({float(overall.get('pct', 0) or 0):.1f}%)"
            ),
            ln=True,
        )
        pdf.set_font("Helvetica", "", 10)
        if overall.get("description"):
            pdf.multi_cell(0, 5, _safe_text(overall["description"]))
        if isinstance(trend, dict) and trend.get("previous_general_pct") is not None:
            delta = float(trend.get("delta", 0) or 0)
            sign = "+" if delta >= 0 else ""
            pdf.cell(
                0,
                6,
                _safe_text(
                    f"Variacion vs evaluacion anterior: {sign}{delta:.1f} puntos "
                    f"(anterior: {float(trend.get('previous_general_pct', 0)):.1f}%)"
                ),
                ln=True,
            )
        pdf.ln(5)

        by_aspect = maturity.get("by_aspect") or {}
        if by_aspect:
            pdf.set_font("Helvetica", "B", 14)
            pdf.cell(0, 10, "MADUREZ POR ASPECTO", ln=True, fill=True)
            pdf.ln(3)
            for aspect, info in by_aspect.items():
                if not isinstance(info, dict):
                    continue
                pdf.set_font("Helvetica", "B", 10)
                pdf.cell(
                    0,
                    6,
                    _safe_text(
                        f"{aspect}: N{info.get('level', 1)} - {info.get('label', '')} "
                        f"({float(info.get('pct', 0) or 0):.1f}%)"
                    ),
                    ln=True,
                )
                pdf.set_font("Helvetica", "", 9)
                gap = info.get("gap_to_next")
                gap_text = "N/A" if gap is None else f"{float(gap):.1f}"
                next_label = info.get("next_label") or "-"
                pdf.multi_cell(
                    0,
                    5,
                    _safe_text(
                        f"Brecha para {next_label}: {gap_text} | Accion: {info.get('next_action', '')}"
                    ),
                )
                pdf.ln(1)
            pdf.ln(4)

    if standards and isinstance(standards, dict) and standards.get("chapters"):
        pdf.set_font("Helvetica", "B", 14)
        pdf.set_fill_color(236, 240, 241)
        pdf.cell(0, 10, "CUMPLIMIENTO ISO 9001 (REFERENCIAL)", ln=True, fill=True)
        pdf.ln(3)
        pdf.set_font("Helvetica", "", 10)
        pdf.cell(
            0,
            6,
            _safe_text(
                f"{standards.get('framework', 'ISO 9001 (referencial)')} - "
                f"Cumplimiento global: {float(standards.get('overall_pct', 0) or 0):.1f}%"
            ),
            ln=True,
        )
        for chapter in standards.get("chapters", []):
            if not isinstance(chapter, dict):
                continue
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(
                0,
                6,
                _safe_text(
                    f"{chapter.get('code', '')}. {chapter.get('title', '')} - "
                    f"{float(chapter.get('compliance_pct', 0) or 0):.1f}% ({chapter.get('status', '')})"
                ),
                ln=True,
            )
            aspects_text = ", ".join(
                f"{item.get('aspect', '')} ({float(item.get('pct', 0) or 0):.1f}%)"
                for item in chapter.get("aspects", [])
                if isinstance(item, dict)
            )
            if aspects_text:
                pdf.set_font("Helvetica", "", 9)
                pdf.multi_cell(0, 5, _safe_text(f"Aspectos: {aspects_text}"))
            pdf.ln(1)
        pdf.ln(4)

    # === PA Breakdown Section ===
    pdf.set_font("Helvetica", "B", 14)
    pdf.set_fill_color(236, 240, 241)
    pdf.cell(0, 10, "DETALLE PROCESO ADMINISTRATIVO (PA)", ln=True, fill=True)
    pdf.ln(3)

    pa_breakdown = _compute_pa_breakdown(evals_pa, matriz_pa)
    _draw_breakdown_table(pdf, pa_breakdown, is_pa=True)
    pdf.ln(5)

    # === PO Breakdown Section ===
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(0, 10, "DETALLE PROCESO OPERATIVO (PO)", ln=True, fill=True)
    pdf.ln(3)

    po_breakdown = _compute_po_breakdown(evals_po, matriz_po)
    _draw_breakdown_table(pdf, po_breakdown, is_pa=False)

    # === PAGE 2: Recommendations ===
    if recommendations:
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 14)
        pdf.set_fill_color(142, 68, 173)  # Purple
        pdf.set_text_color(255, 255, 255)
        pdf.cell(0, 10, "RECOMENDACIONES", ln=True, fill=True)
        pdf.set_text_color(0, 0, 0)
        pdf.ln(5)

        # Group by priority
        alta_recs = [r for r in recommendations if r.get("priority") == "ALTA"]
        media_recs = [r for r in recommendations if r.get("priority") == "MEDIA"]

        if alta_recs:
            pdf.set_font("Helvetica", "B", 12)
            pdf.set_text_color(231, 76, 60)
            pdf.cell(0, 8, "Prioridad ALTA", ln=True)
            pdf.set_text_color(0, 0, 0)
            pdf.set_font("Helvetica", "", 10)
            for rec in alta_recs:
                pdf.set_font("Helvetica", "B", 10)
                pdf.cell(0, 6, f"{rec.get('aspect', '')} - {rec.get('element', '')}", ln=True)
                pdf.set_font("Helvetica", "", 9)
                pdf.multi_cell(0, 5, rec.get("recommendation", ""))
                pdf.ln(2)
            pdf.ln(5)

        if media_recs:
            pdf.set_font("Helvetica", "B", 12)
            pdf.set_text_color(230, 126, 34)
            pdf.cell(0, 8, "Prioridad MEDIA", ln=True)
            pdf.set_text_color(0, 0, 0)
            pdf.set_font("Helvetica", "", 10)
            for rec in media_recs:
                pdf.set_font("Helvetica", "B", 10)
                pdf.cell(0, 6, f"{rec.get('aspect', '')} - {rec.get('element', '')}", ln=True)
                pdf.set_font("Helvetica", "", 9)
                pdf.multi_cell(0, 5, rec.get("recommendation", ""))
                pdf.ln(2)

    # === PAGE 3: Action Plans ===
    if action_plans:
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 14)
        pdf.set_fill_color(39, 174, 96)  # Green
        pdf.set_text_color(255, 255, 255)
        pdf.cell(0, 10, "PLANES DE ACCION", ln=True, fill=True)
        pdf.set_text_color(0, 0, 0)
        pdf.ln(5)

        for i, plan in enumerate(action_plans, 1):
            pdf.set_font("Helvetica", "B", 11)
            pdf.cell(0, 7, f"Plan #{i}", ln=True)
            pdf.set_font("Helvetica", "", 10)

            if isinstance(plan, dict):
                title = _action_plan_field(plan, "element", "title", "titulo")
                description = _action_plan_field(plan, "action", "description", "descripcion")
                responsible = _action_plan_field(plan, "responsible", "responsable")
                deadline = _action_plan_field(plan, "due_date", "deadline", "fecha_limite")
                status = _action_plan_field(plan, "status")

                if title:
                    pdf.set_font("Helvetica", "B", 10)
                    pdf.cell(0, 6, f"Titulo: {title}", ln=True)
                if description:
                    pdf.set_font("Helvetica", "", 9)
                    pdf.multi_cell(0, 5, f"Descripcion: {description}")
                if responsible:
                    pdf.cell(0, 5, f"Responsable: {responsible}", ln=True)
                if deadline:
                    pdf.cell(0, 5, f"Fecha Limite: {deadline}", ln=True)
                if status:
                    pdf.cell(0, 5, f"Estado: {status}", ln=True)

                why = _action_plan_field(plan, "why")
                where = _action_plan_field(plan, "where")
                how = _action_plan_field(plan, "how")
                how_much = _action_plan_field(plan, "how_much")
                evidence = _action_plan_field(plan, "evidence_url", "evidence")
                start_date = _action_plan_field(plan, "start_date")
                progress = plan.get("progress")

                if why:
                    pdf.cell(0, 5, _safe_text(f"Por que: {why}"), ln=True)
                if where:
                    pdf.cell(0, 5, _safe_text(f"Donde: {where}"), ln=True)
                if how:
                    pdf.cell(0, 5, _safe_text(f"Como: {how}"), ln=True)
                if how_much:
                    pdf.cell(0, 5, _safe_text(f"Cuanto: {how_much}"), ln=True)
                if progress is not None and progress != "":
                    pdf.cell(0, 5, _safe_text(f"Avance: {progress}%"), ln=True)
                if evidence:
                    pdf.cell(0, 5, _safe_text(f"Evidencia: {evidence}"), ln=True)
                if start_date:
                    pdf.cell(0, 5, _safe_text(f"Fecha Inicio: {start_date}"), ln=True)
            else:
                pdf.multi_cell(0, 5, str(plan))

            pdf.ln(5)

    # Footer on all pages
    pdf.set_y(-20)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(127, 127, 127)
    if footer_text:
        pdf.cell(0, 10, footer_text, ln=True, align="C")
    pdf.cell(0, 10, f"GPP Auditoria - {nombre_est} - Generado {datetime.now().strftime('%d/%m/%Y %H:%M')}", ln=True, align="C")

    return bytes(pdf.output())


def _draw_gauge(pdf, percentage):
    """Draw a simple text-based gauge representation"""
    pdf.set_font("Helvetica", "", 10)
    filled = int(percentage / 5)  # Each block = 5%
    empty = 20 - filled

    bar = "[" + "=" * filled + " " * empty + "]"
    pdf.cell(0, 6, bar, ln=True)
    pdf.cell(0, 6, f"  {percentage:.1f}%", ln=True)


def _draw_breakdown_table(pdf, breakdown, is_pa=True):
    """Draw a breakdown table for PA or PO aspects"""
    if not breakdown:
        pdf.set_font("Helvetica", "", 10)
        pdf.cell(0, 6, "No hay datos disponibles", ln=True)
        return

    # Table header
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_fill_color(189, 195, 199)
    pdf.cell(80, 7, "Aspecto", 1, 0, "C", True)
    pdf.cell(40, 7, "Porcentaje", 1, 0, "C", True)
    pdf.cell(70, 7, "Estado", 1, 1, "C", True)

    # Table rows
    pdf.set_font("Helvetica", "", 10)
    for aspect, pct in breakdown.items():
        pdf.cell(80, 7, aspect, 1, 0, "L")
        pdf.cell(40, 7, f"{pct:.1f}%", 1, 0, "C")

        # Status with color
        if pct >= 75:
            status = "Cumple"
            pdf.set_text_color(46, 204, 113)
        elif pct >= 60:
            status = "Cumple Parcial"
            pdf.set_text_color(230, 126, 34)
        else:
            status = "No Cumple"
            pdf.set_text_color(231, 76, 60)

        pdf.cell(70, 7, status, 1, 1, "C")
        pdf.set_text_color(0, 0, 0)


def _compute_pa_breakdown(evals_pa, matriz=None):
    """Compute PA breakdown percentages using the real accented matrix keys."""
    matriz_pa = matriz if matriz else MATRIZ_PA
    return _compute_breakdown_from_matrix(evals_pa, matriz_pa, PA_ASPECT_DISPLAY)


def _compute_po_breakdown(evals_po, matriz=None):
    """Compute PO breakdown percentages using the real accented matrix keys."""
    matriz_po = matriz if matriz else MATRIZ_PO
    return _compute_breakdown_from_matrix(evals_po, matriz_po, PO_ASPECT_DISPLAY)


def _element_from_question_id(q_id, aspect):
    """Extract element name from question ID"""
    # Question IDs look like: PA_PLANEACION_01 or PO_LOGISTICA_02
    # Element is extracted from the middle part or derived from the aspect
    if isinstance(q_id, str):
        parts = q_id.split("_")
        if len(parts) >= 3:
            # Last part is the question number, middle is the category
            return parts[1] if len(parts) == 3 else "_".join(parts[1:-1])

    # Fallback: map aspect to element based on standard names
    element_mapping = {
        "PLANEACION": "Planeacion",
        "ORGANIZACION": "Organizacion",
        "DIRECCION": "Direccion",
        "CONTROL": "Control",
        "LOGISTICA DE COMPRAS": "Logistica de Compras",
        "GESTION DE PRODUCCION": "Gestion de Produccion",
        "LOGISTICA EXTERNA": "Logistica Externa"
    }
    return element_mapping.get(aspect, aspect)


def _hex_to_rgb(hex_color: str) -> tuple:
    """Convert hex color string to RGB tuple"""
    hex_color = hex_color.lstrip('#')
    return tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))


def _fetch_image_data(url: str):
    """
    Fetch image data from a supported URL and return as BytesIO.

    Supports base64/data URIs and remote http/https URLs only; local file or
    other schemes are rejected.
    """
    if not isinstance(url, str) or not url:
        return None

    if url.startswith("data:"):
        try:
            header, payload = url.split(",", 1)
            if ";base64" in header:
                return io.BytesIO(base64.b64decode(payload))
            return io.BytesIO(urllib.parse.unquote_to_bytes(payload))
        except Exception:
            return None

    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return None

    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            return io.BytesIO(response.read())
    except Exception:
        return None