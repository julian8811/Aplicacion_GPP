import { parseLocalDate, toLocalDateString } from './utils'
import type {
  AssistantActionPlanDraft,
  AssistantRootCause,
  AssistantSummary,
  Maturity,
  MaturitySummary,
  StandardChapter,
  StandardsResponse,
} from '../types'

export const GUEST_USER_ID = '00000000-0000-0000-0000-000000000000'

export interface GuestQuestion {
  id: string
  pregunta: string
  contexto?: string
}

export type GuestMatrix = Record<string, Record<string, GuestQuestion[]>>
export type GuestRatingValues = Record<string, Record<string, number>>

// Compact PA/PO matrices with the real aspect keys used by the UI and reports.
export const MATRIZ_PA: GuestMatrix = {
  'PLANEACIÓN': {
    'Análisis del contexto': [
      {
        id: 'PA_PLANEACIÓN_Análisis del contexto_0',
        pregunta: '¿La empresa realiza un análisis externo como base para su planeación estratégica?',
        contexto: 'Evaluación de factores fuera de la empresa (mercado, competencia, economía, leyes).',
      },
      {
        id: 'PA_PLANEACIÓN_Análisis del contexto_1',
        pregunta: '¿La empresa realiza un análisis interno como base para su planeación estratégica?',
        contexto: 'Revisión de las capacidades propias para identificar fortalezas y debilidades.',
      },
    ],
    'Existencia de un plan estratégico': [
      {
        id: 'PA_PLANEACIÓN_Existencia de un plan estratégico_0',
        pregunta: '¿La misión de la empresa está claramente definida y comunicada?',
        contexto: 'Claridad sobre la razón de ser de la empresa y si todos la conocen.',
      },
      {
        id: 'PA_PLANEACIÓN_Existencia de un plan estratégico_1',
        pregunta: '¿La visión de la empresa está claramente definida y comunicada?',
        contexto: 'Claridad sobre la meta futura de la organización.',
      },
    ],
  },
  'ORGANIZACIÓN': {
    'Existencia de una estructura organizativa': [
      {
        id: 'PA_ORGANIZACIÓN_Existencia de una estructura organizativa_0',
        pregunta: '¿La empresa cuenta con un organigrama actualizado?',
        contexto: 'Verificar que el organigrama refleje la estructura actual.',
      },
      {
        id: 'PA_ORGANIZACIÓN_Existencia de una estructura organizativa_1',
        pregunta: '¿Se publican y comunican las funciones y responsabilidades de cada puesto?',
        contexto: 'Cada empleado debe conocer sus responsabilidades y a quién reporta.',
      },
    ],
    'Procesos documentados': [
      {
        id: 'PA_ORGANIZACIÓN_Procesos documentados_0',
        pregunta: '¿Existen perfiles de cargo definidos para cada función?',
        contexto: 'Descripción clara de responsabilidades, requisitos y habilidades.',
      },
    ],
  },
  'DIRECCIÓN': {
    'Liderazgo organizacional': [
      {
        id: 'PA_DIRECCIÓN_Liderazgo organizacional_0',
        pregunta: '¿La alta dirección demuestra compromiso con la calidad?',
        contexto: 'La dirección establece políticas y participa en su implementación.',
      },
      {
        id: 'PA_DIRECCIÓN_Liderazgo organizacional_1',
        pregunta: '¿Se establecen políticas y objetivos de calidad claros?',
        contexto: 'Políticas documentadas y objetivos medibles en calidad.',
      },
    ],
    'Canales de comunicación efectivos': [
      {
        id: 'PA_DIRECCIÓN_Canales de comunicación efectivos_0',
        pregunta: '¿La empresa cuenta con canales de comunicación interna efectivos?',
        contexto: 'Mecanismos para comunicar decisiones y novedades a todo el personal.',
      },
    ],
  },
  'CONTROL': {
    'Sistemas de control': [
      {
        id: 'PA_CONTROL_Sistemas de control_0',
        pregunta: '¿Se realizan auditorías internas de calidad?',
        contexto: 'Existencia de programas de auditorías internas.',
      },
      {
        id: 'PA_CONTROL_Sistemas de control_1',
        pregunta: '¿Se registran y analizan los productos no conformes?',
        contexto: 'Procedimiento para identificar, registrar y corregir desviaciones.',
      },
    ],
    'Auditorías internas': [
      {
        id: 'PA_CONTROL_Auditorías internas_0',
        pregunta: '¿Se implementan acciones correctivas y preventivas?',
        contexto: 'Documentación de acciones para eliminar causas de no conformidad.',
      },
    ],
  },
}

export const MATRIZ_PO: GuestMatrix = {
  'LOGÍSTICA DE COMPRAS': {
    'Logística de entrada': [
      {
        id: 'PO_LOGÍSTICA DE COMPRAS_Logística de entrada_0',
        pregunta: '¿Se cuenta con proveedores homologados para los insumos críticos?',
        contexto: 'Proceso formal de evaluación y selección de proveedores.',
      },
      {
        id: 'PO_LOGÍSTICA DE COMPRAS_Logística de entrada_1',
        pregunta: '¿Se establecen acuerdos de nivel de servicio (SLA) con proveedores?',
        contexto: 'Contratos formales con indicadores de desempeño definidos.',
      },
    ],
    'Gestión de inventarios': [
      {
        id: 'PO_LOGÍSTICA DE COMPRAS_Gestión de inventarios_0',
        pregunta: '¿Se cuenta con un sistema de control de inventarios?',
        contexto: 'Registro actualizado de existencias con método PEPS.',
      },
    ],
  },
  'GESTIÓN DE PRODUCCIÓN': {
    'Equipos': [
      {
        id: 'PO_GESTIÓN DE PRODUCCIÓN_Equipos_0',
        pregunta: '¿Se cuenta con un plan de mantenimiento preventivo de equipos?',
        contexto: 'Cronograma documentado de mantenimiento de equipos.',
      },
    ],
    'Infraestructura': [
      {
        id: 'PO_GESTIÓN DE PRODUCCIÓN_Infraestructura_0',
        pregunta: '¿La infraestructura cumple con las normas de inocuidad alimentaria?',
        contexto: 'Las instalaciones cumplen con los requisitos legales de higiene y seguridad.',
      },
    ],
    'Control de la producción': [
      {
        id: 'PO_GESTIÓN DE PRODUCCIÓN_Control de la producción_0',
        pregunta: '¿Se registran tiempos y temperaturas durante el proceso de producción?',
        contexto: 'Registros documentados de condiciones críticas de producción.',
      },
    ],
  },
  'LOGÍSTICA EXTERNA': {
    'Distribución': [
      {
        id: 'PO_LOGÍSTICA EXTERNA_Distribución_0',
        pregunta: '¿Se cuenta con protocolos de distribución que garantizan la calidad del producto?',
        contexto: 'Procedimientos para el transporte y entrega de productos.',
      },
      {
        id: 'PO_LOGÍSTICA EXTERNA_Distribución_1',
        pregunta: '¿Se implementan encuestas de satisfacción al cliente?',
        contexto: 'Sistema para conocer la percepción del cliente sobre el servicio.',
      },
    ],
  },
}

export interface GuestEvaluation {
  id: string
  user_id: string
  owner_id: string
  fecha: string
  general_pct: number
  pa_pct: number
  po_pct: number
  evaluaciones_pa: GuestRatingValues
  evaluaciones_po: GuestRatingValues
  establishment_name?: string
  site_id?: string | null
  public_link_id?: string | null
  respondent_name?: string | null
  created_at: string
  updated_at: string
  [key: string]: unknown
}

export interface GuestSite {
  id: string
  owner_id: string
  name: string
  code: string | null
  address: string | null
  responsible: string | null
  status: 'activa' | 'inactiva'
  created_at: string
  updated_at: string
}

export interface GuestPublicLink {
  id: string
  owner_id: string
  token: string
  label: string
  site_id: string | null
  status: 'activa' | 'revocada'
  expires_at: string | null
  created_at: string
  updated_at: string
}

export interface GuestApiToken {
  id: string
  owner_id: string
  name: string
  token_prefix: string
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

export interface GuestInvitation {
  id: string
  owner_id: string
  email: string
  role: 'admin' | 'editor' | 'viewer'
  token: string
  status: 'pendiente' | 'aceptada' | 'revocada'
  expires_at: string | null
  accepted_at: string | null
  created_at: string
}

export interface GuestWebhook {
  id: string
  owner_id: string
  name: string
  url: string
  secret: string
  events: string[]
  active: boolean
  created_at: string
  updated_at: string
}

export interface GuestWebhookDelivery {
  id: string
  owner_id: string
  webhook_id: string
  event: string
  payload: Record<string, unknown>
  status_code: number | null
  success: boolean
  error: string | null
  created_at: string
}

export interface GuestActionPlan {
  id: string
  evaluation_id: string
  element: string
  action: string
  responsible: string
  due_date: string | null
  status: 'pendiente' | 'en_progreso' | 'completada'
  priority?: string
  why?: string | null
  where?: string | null
  how?: string | null
  how_much?: string | null
  progress?: number | null
  evidence_url?: string | null
  start_date?: string | null
  reminder_sent?: boolean
  owner_id: string
  created_at: string
  updated_at: string
}

export interface GuestProcess {
  id: string
  owner_id: string
  name: string
  description: string | null
  category: 'PA' | 'PO'
  aspect: string | null
  responsible: string | null
  inputs: string | null
  outputs: string | null
  interactions: string | null
  criticality: 'alta' | 'media' | 'baja'
  created_at: string
  updated_at: string
}

export interface GuestTemplate {
  id: string
  name: string
  description?: string
  pa_config: { selected_aspects: string[]; questions: GuestRatingValues }
  po_config: { selected_aspects: string[]; questions: GuestRatingValues }
  is_public: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface GuestSchedule {
  id: string
  name: string
  frequency: 'monthly' | 'quarterly' | 'biannual' | 'annual'
  next_due: string
  reminder_days_before: number
  active: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface GuestBenchmark {
  id: string
  sector: string
  category: 'PA' | 'PO'
  aspect: string
  avg_score: number
  p25: number
  p75: number
  sample_size: number
  source: string
  created_at: string
}

export interface GuestProfile {
  id: string
  email: string
  full_name: string
  role: string
  establishment_name: string | null
  logo_url: string | null
  primary_color: string
  footer_text: string | null
  notification_preferences: GuestNotificationPreferences
}

export interface GuestNotificationPreferences {
  action_plan_reminders: boolean
  weekly_summary: boolean
  marketing: boolean
}

export interface GuestRisk {
  id: string
  owner_id: string
  title: string
  description: string | null
  type: 'riesgo' | 'oportunidad'
  category: string | null
  process_id: string | null
  probability: number
  impact: number
  mitigation: string | null
  residual_probability: number | null
  residual_impact: number | null
  responsible: string | null
  due_date: string | null
  status: 'abierto' | 'en_tratamiento' | 'mitigado' | 'cerrado'
  inherent_score: number
  risk_level: 'critico' | 'alto' | 'medio' | 'bajo'
  residual_score: number | null
  residual_level: 'critico' | 'alto' | 'medio' | 'bajo' | null
  created_at: string
  updated_at: string
}

export interface GuestNonconformity {
  id: string
  owner_id: string
  title: string
  description: string | null
  source: 'auditoria' | 'queja' | 'autoevaluacion' | 'indicador' | 'proveedor' | 'otro'
  severity: 'alta' | 'media' | 'baja'
  status: 'abierta' | 'en_analisis' | 'en_accion' | 'cerrada'
  process_id: string | null
  audit_id: string | null
  root_cause_method: '5_porques' | 'ishikawa' | 'otro' | null
  root_cause: string | null
  five_whys: string[]
  ishikawa_category: 'mano_de_obra' | 'metodo' | 'maquina' | 'material' | 'medicion' | 'medio_ambiente' | null
  corrective_action: string | null
  preventive_action: string | null
  responsible: string | null
  due_date: string | null
  verification_date: string | null
  effectiveness_check: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
}

export interface GuestAudit {
  id: string
  owner_id: string
  title: string
  scope: string | null
  criteria: string | null
  auditor: string | null
  auditee: string | null
  planned_date: string | null
  status: 'planificada' | 'en_curso' | 'completada'
  conclusion: string | null
  created_at: string
  updated_at: string
}

export interface GuestAuditFinding {
  id: string
  owner_id: string
  audit_id: string
  aspect: string | null
  finding_type: 'conformidad' | 'no_conformidad' | 'observacion' | 'oportunidad'
  severity: 'alta' | 'media' | 'baja'
  description: string
  evidence: string | null
  status: 'abierto' | 'en_tratamiento' | 'cerrado'
  nonconformity_id: string | null
  created_at: string
  updated_at: string
}

export interface GuestDocument {
  id: string
  owner_id: string
  code: string
  title: string
  doc_type: 'procedimiento' | 'politica' | 'formato' | 'registro' | 'instructivo'
  aspect: string | null
  process_id: string | null
  version: string
  status: 'borrador' | 'en_revision' | 'vigente' | 'obsoleto'
  description: string | null
  content: string | null
  file_url: string | null
  approved_by: string | null
  approved_at: string | null
  review_date: string | null
  created_at: string
  updated_at: string
}

export interface GuestDocumentAcknowledgment {
  id: string
  owner_id: string
  document_id: string
  reader_name: string
  reader_email: string | null
  notes: string | null
  acknowledged_at: string
}

export interface GuestTrainingRecord {
  id: string
  owner_id: string
  course_name: string
  participant_name: string
  role: string | null
  category: string | null
  modality: 'presencial' | 'virtual' | 'mixta'
  provider: string | null
  planned_date: string | null
  completion_date: string | null
  hours: number
  status: 'planificado' | 'en_curso' | 'completado' | 'cancelado'
  score: number | null
  certificate_url: string | null
  observations: string | null
  created_at: string
  updated_at: string
}

export interface GuestSupplier {
  id: string
  owner_id: string
  name: string
  category: string | null
  contact: string | null
  quality_score: number
  delivery_score: number
  price_score: number
  compliance_score: number
  status: 'homologado' | 'en_evaluacion' | 'rechazado' | 'suspendido'
  evaluation_date: string | null
  next_evaluation_date: string | null
  observations: string | null
  overall_score: number
  performance_pct: number
  created_at: string
  updated_at: string
}

export type RiskLevelValue = 'critico' | 'alto' | 'medio' | 'bajo'

export function riskLevelForScore(score: number): RiskLevelValue {
  if (score >= 16) return 'critico'
  if (score >= 9) return 'alto'
  if (score >= 5) return 'medio'
  return 'bajo'
}

export function computeRiskComputed(risk: {
  probability: number
  impact: number
  residual_probability: number | null
  residual_impact: number | null
}) {
  const inherent = risk.probability * risk.impact
  const hasResidual =
    risk.residual_probability !== null &&
    risk.residual_probability !== undefined &&
    risk.residual_impact !== null &&
    risk.residual_impact !== undefined
  const residual = hasResidual
    ? (risk.residual_probability as number) * (risk.residual_impact as number)
    : null
  return {
    inherent_score: inherent,
    risk_level: riskLevelForScore(inherent),
    residual_score: residual,
    residual_level: residual === null ? null : riskLevelForScore(residual),
  }
}

// Supplier scores use decimal ROUND_HALF_UP to 1 decimal (matches backend Decimal
// quantize ROUND_HALF_UP), unlike the banker's-rounding maturity/standards helper.
export function roundHalfUp1(value: number): number {
  if (!Number.isFinite(value)) return value
  return Math.floor(value * 10 + 0.5) / 10
}

export function computeSupplierComputed(supplier: {
  quality_score: number
  delivery_score: number
  price_score: number
  compliance_score: number
}) {
  const average =
    (supplier.quality_score +
      supplier.delivery_score +
      supplier.price_score +
      supplier.compliance_score) /
    4
  const overall = roundHalfUp1(average)
  return {
    overall_score: overall,
    performance_pct: roundHalfUp1(overall * 20),
  }
}

export interface GuestState {
  profile: GuestProfile
  notificationPreferences: GuestNotificationPreferences
  evaluations: GuestEvaluation[]
  actionPlans: GuestActionPlan[]
  processes: GuestProcess[]
  templates: GuestTemplate[]
  schedules: GuestSchedule[]
  benchmarks: GuestBenchmark[]
  risks: GuestRisk[]
  nonconformities: GuestNonconformity[]
  audits: GuestAudit[]
  auditFindings: GuestAuditFinding[]
  documents: GuestDocument[]
  documentAcknowledgments: GuestDocumentAcknowledgment[]
  suppliers: GuestSupplier[]
  trainingRecords: GuestTrainingRecord[]
  sites: GuestSite[]
  publicLinks: GuestPublicLink[]
  invitations: GuestInvitation[]
  apiTokens: GuestApiToken[]
  webhooks: GuestWebhook[]
  webhookDeliveries: GuestWebhookDelivery[]
  uploadedFiles: Record<string, string>
}

const RECOMENDACIONES: Record<string, Record<string, string>> = {
  'PLANEACIÓN': {
    'Análisis del contexto': 'Implementar un análisis PESTEL y DOFA formal cada 6 meses involucrando a los líderes de área.',
    'Existencia de un plan estratégico': 'Definir objetivos SMART y socializar la visión empresarial mediante talleres de alineación cultural.',
  },
  'ORGANIZACIÓN': {
    'Existencia de una estructura organizativa': 'Actualizar el organigrama y definir claramente las líneas de reporte para evitar duplicidad de mando.',
    'Procesos documentados': 'Iniciar la estandarización de procesos críticos mediante flujogramas y perfiles de cargo.',
  },
  'DIRECCIÓN': {
    'Liderazgo organizacional': 'Desarrollar un programa de capacitación en liderazgo situacional para supervisores y jefes de cocina.',
    'Canales de comunicación efectivos': 'Implementar un tablero de gestión visual y herramientas digitales de comunicación interna.',
  },
  'CONTROL': {
    'Sistemas de control': 'Implementar un Cuadro de Mando Integral (Balanced Scorecard) con indicadores financieros y operativos.',
    'Auditorías internas': 'Programar auditorías cruzadas entre departamentos para asegurar la objetividad.',
  },
  'LOGÍSTICA DE COMPRAS': {
    'Logística de entrada': 'Homologar proveedores y establecer acuerdos de nivel de servicio (SLA) para insumos críticos.',
    'Gestión de inventarios': 'Implementar un software de gestión de inventarios con alertas de stock mínimo.',
  },
  'GESTIÓN DE PRODUCCIÓN': {
    'Equipos': 'Establecer un plan de mantenimiento preventivo anual y renovar equipos con baja eficiencia energética.',
    'Infraestructura': 'Rediseñar el flujo de la cocina bajo el principio de marcha adelante.',
    'Control de la producción': 'Digitalizar el registro de tiempos y temperaturas durante el servicio.',
  },
  'LOGÍSTICA EXTERNA': {
    'Distribución': 'Implementar encuestas de satisfacción digitales (NPS) y protocolos de recuperación de servicios fallidos.',
  },
}

// ── Improvement assistant recommendations (S3) ──────────────────────────────
// Mirrors backend/app/recomendaciones.py MATRIZ_RECOMENDACIONES exactly so the
// deterministic assistant produces the same recommendation strings in guest mode.
export const ASSISTANT_RECOMENDACIONES: Record<string, Record<string, string>> = {
  'PLANEACIÓN': {
    'Análisis del contexto': 'Implementar un análisis PESTEL y DOFA formal cada 6 meses involucrando a los líderes de área.',
    'Existencia de un plan estratégico': 'Definir objetivos SMART y socializar la visión empresarial mediante talleres de alineación cultural.',
  },
  'ORGANIZACIÓN': {
    'Existencia de una estructura organizativa': 'Actualizar el organigrama y definir claramente las líneas de reporte para evitar duplicidad de mando.',
    'Departamentalización': 'Agrupar actividades por procesos lógicos y asignar dueños de proceso con autoridad de decisión.',
    'Procesos documentados': 'Iniciar la estandarización de procesos críticos (compras, producción) mediante flujogramas y perfiles de cargo.',
    'Ciclo PHVA': 'Establecer reuniones de mejora continua para analizar desviaciones y ajustar planes operativos.',
  },
  'DIRECCIÓN': {
    'Liderazgo organizacional': 'Desarrollar un programa de capacitación en liderazgo situacional para supervisores y jefes de cocina.',
    'Canales de comunicación efectivos': 'Implementar un tablero de gestión visual (Obeya) y herramientas digitales de comunicación interna.',
    'Cultura organizacional': 'Crear un programa de incentivos no monetarios y reforzar el sentido de pertenencia con actividades de Team Building.',
  },
  'CONTROL': {
    'Sistemas de control': 'Implementar un Cuadro de Mando Integral (Balanced Scorecard) con indicadores financieros y operativos.',
    'Auditorías internas': 'Programar auditorías cruzadas entre departamentos para asegurar la objetividad en las revisiones.',
    'Acciones correctivas y preventivas': 'Documentar cada falla mediante el método de los 5 Porqués para eliminar la causa raíz.',
  },
  'LOGÍSTICA DE COMPRAS': {
    'Logística de entrada': 'Homologar proveedores y establecer acuerdos de nivel de servicio (SLA) para insumos críticos.',
    'Gestión de inventarios': 'Implementar un software de gestión de inventarios con alertas de stock mínimo y control PEPS riguroso.',
  },
  'GESTIÓN DE PRODUCCIÓN': {
    'Equipos': 'Establecer un plan de mantenimiento preventivo anual y renovar equipos con baja eficiencia energética.',
    'Infraestructura': 'Rediseñar el flujo de la cocina bajo el principio de \'Marcha Adelante\' para evitar contaminaciones cruzadas.',
    'Distribución de los procesos (flujo)': 'Señalizar áreas de trabajo y optimizar el layout para reducir tiempos de desplazamiento del personal.',
    'Planeación de la producción': 'Implementar fichas técnicas estandarizadas con costeo real para cada plato del menú.',
    'Materia prima': 'Fortalecer la inspección de recibo de mercancía con termómetros y listas de chequeo de calidad.',
    'Control de la producción': 'Digitalizar el registro de tiempos y temperaturas durante el servicio para asegurar inocuidad.',
  },
  'LOGÍSTICA EXTERNA': {
    'Distribución': 'Implementar encuestas de satisfacción digitales (NPS) y protocolos de recuperación de servicios fallidos.',
  },
}

// ── Maturity model (S1) — mirrors backend/app/maturity.py ──────────────────
export const MATURITY_LEVELS = [
  {
    level: 1,
    code: 'N1',
    label: 'Inicial',
    max: 20,
    description: 'Nivel inicial: practicas no formalizadas y resultados sin medicion.',
  },
  {
    level: 2,
    code: 'N2',
    label: 'Básico',
    max: 40,
    description: 'Nivel basico: practicas iniciales en proceso de estandarizacion.',
  },
  {
    level: 3,
    code: 'N3',
    label: 'Definido',
    max: 60,
    description: 'Nivel definido: procesos documentados con control parcial.',
  },
  {
    level: 4,
    code: 'N4',
    label: 'Gestionado',
    max: 80,
    description: 'Nivel gestionado: procesos medidos y controlados sistematicamente.',
  },
  {
    level: 5,
    code: 'N5',
    label: 'Optimizado',
    max: 100,
    description: 'Nivel optimizado: mejora continua basada en datos.',
  },
] as const

const MATURITY_GENERIC_NEXT_ACTION =
  'Definir y ejecutar acciones de mejora sobre este aspecto para aumentar su nivel de madurez.'

const MATURITY_TOP_NEXT_ACTION =
  'Mantener el nivel alcanzado y replicar las mejores practicas en toda la organizacion.'

// Round to one decimal using the same binary-double, ties-to-even semantics as
// Python's round(value, 1), so guest mode matches backend/app/*.py exactly.
export function round1(value: number): number {
  if (!Number.isFinite(value)) return value
  const sign = value < 0 ? -1 : 1
  const abs = Math.abs(value)
  const [intPart, frac = ''] = abs.toFixed(19).split('.')
  const scaled = Number(intPart) * 10 + Number(frac[0] || '0')
  const rest = frac.slice(1)
  const half = '5' + '0'.repeat(Math.max(0, rest.length - 1))
  let rounded = scaled
  if (rest > half || (rest === half && scaled % 2 === 1)) rounded += 1
  return (sign * rounded) / 10
}

export function maturityLevelForPct(pct: number) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0))
  if (clamped <= 20) return MATURITY_LEVELS[0]
  if (clamped <= 40) return MATURITY_LEVELS[1]
  if (clamped <= 60) return MATURITY_LEVELS[2]
  if (clamped <= 80) return MATURITY_LEVELS[3]
  return MATURITY_LEVELS[4]
}

function recommendationForAspect(aspect: string): string | null {
  const elements = RECOMENDACIONES[aspect]
  if (!elements) return null
  const first = Object.values(elements)[0]
  return first ?? null
}

function buildMaturitySummary(
  rawPct: number,
  nextActionFor: (level: number, nextLevel: number | null) => string
): MaturitySummary {
  const pct = round1(Math.max(0, Math.min(100, Number(rawPct) || 0)))
  const current = maturityLevelForPct(pct)
  const next = MATURITY_LEVELS.find((level) => level.level === current.level + 1)
  const gap = next ? Math.max(0, round1(current.max - pct)) : null
  return {
    pct,
    level: current.level,
    code: current.code,
    label: current.label,
    description: current.description,
    next_level: next ? next.level : null,
    next_label: next ? next.label : null,
    gap_to_next: gap,
    next_action: nextActionFor(current.level, next ? next.level : null),
  }
}

function overallNextAction(level: number, nextLevel: number | null): string {
  if (level === 5 || nextLevel === null) return MATURITY_TOP_NEXT_ACTION
  return `Priorizar acciones sobre los aspectos con mayor brecha para avanzar al nivel N${nextLevel}.`
}

export function computeMaturity(
  overallPct: number,
  breakdown: Record<string, number>
): Maturity {
  const byAspect: Record<string, MaturitySummary> = {}

  for (const [aspect, value] of Object.entries(breakdown || {})) {
    byAspect[aspect] = buildMaturitySummary(
      value,
      () => recommendationForAspect(aspect) || MATURITY_GENERIC_NEXT_ACTION
    )
  }

  return {
    overall: buildMaturitySummary(overallPct, overallNextAction),
    by_aspect: byAspect,
  }
}

// ── ISO 9001 referential compliance catalog (S5) ───────────────────────────
export const ISO_FRAMEWORK_LABEL = 'ISO 9001 (referencial)'

export const ISO_CHAPTERS: Array<{
  code: string
  title: string
  description: string
}> = [
  {
    code: '4',
    title: 'Contexto de la organización',
    description: 'Comprensión de la organización y su contexto, partes interesadas y alcance del sistema de gestión.',
  },
  {
    code: '5',
    title: 'Liderazgo',
    description: 'Compromiso de la alta dirección, política de calidad, roles y responsabilidades.',
  },
  {
    code: '6',
    title: 'Planificación',
    description: 'Riesgos y oportunidades, objetivos de calidad y planificación de cambios.',
  },
  {
    code: '7',
    title: 'Apoyo',
    description: 'Recursos, competencia, toma de conciencia, comunicación e información documentada.',
  },
  {
    code: '8',
    title: 'Operación',
    description: 'Planificación y control operacional, requisitos, diseño, compras y producción.',
  },
  {
    code: '9',
    title: 'Evaluación del desempeño',
    description: 'Seguimiento, medición, auditoría interna y revisión por la dirección.',
  },
  {
    code: '10',
    title: 'Mejora',
    description: 'No conformidad, acción correctiva y mejora continua.',
  },
]

// Mirrors backend/app/standards.py ASPECT_TO_CHAPTERS exactly.
export const ASPECT_TO_CHAPTERS: Record<string, string[]> = {
  'PLANEACIÓN': ['4', '5', '6'],
  'ORGANIZACIÓN': ['5', '7'],
  'DIRECCIÓN': ['5', '7'],
  'CONTROL': ['9', '10'],
  'LOGÍSTICA DE COMPRAS': ['8'],
  'GESTIÓN DE PRODUCCIÓN': ['7', '8'],
  'LOGÍSTICA EXTERNA': ['8', '9'],
}

export function standardsStatusForPct(pct: number): 'Cumple' | 'Parcial' | 'Brecha' {
  if (pct >= 75) return 'Cumple'
  if (pct >= 50) return 'Parcial'
  return 'Brecha'
}

export function computeStandards(evaluation: GuestEvaluation): StandardsResponse {
  const paBreakdown = computeBreakdown(evaluation.evaluaciones_pa || {}, MATRIZ_PA)
  const poBreakdown = computeBreakdown(evaluation.evaluaciones_po || {}, MATRIZ_PO)

  const allAspects: Array<{ aspect: string; pct: number; category: 'PA' | 'PO' }> = []
  for (const [aspect, value] of Object.entries(paBreakdown)) {
    allAspects.push({
      aspect,
      pct: round1(Math.max(0, Math.min(100, Number(value) || 0))),
      category: 'PA',
    })
  }
  for (const [aspect, value] of Object.entries(poBreakdown)) {
    allAspects.push({
      aspect,
      pct: round1(Math.max(0, Math.min(100, Number(value) || 0))),
      category: 'PO',
    })
  }

  const chapters: StandardChapter[] = ISO_CHAPTERS.map((chapter) => {
    const aspects = allAspects.filter((item) =>
      (ASPECT_TO_CHAPTERS[item.aspect] || []).includes(chapter.code)
    )
    const compliancePct =
      aspects.length > 0
        ? round1(aspects.reduce((sum, item) => sum + item.pct, 0) / aspects.length)
        : 0
    return {
      code: chapter.code,
      title: chapter.title,
      description: chapter.description,
      compliance_pct: compliancePct,
      status: standardsStatusForPct(compliancePct),
      aspects,
    }
  })

  const mappedPcts = allAspects
    .filter((item) => (ASPECT_TO_CHAPTERS[item.aspect] || []).length > 0)
    .map((item) => item.pct)
  const overallPct =
    mappedPcts.length > 0 ? round1(mappedPcts.reduce((sum, pct) => sum + pct, 0) / mappedPcts.length) : 0

  return {
    framework: ISO_FRAMEWORK_LABEL,
    overall_pct: overallPct,
    chapters,
  }
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function guestId(prefix: string): string {
  const uuid = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `${prefix}-${uuid}`
}

function daysOffset(days: number): Date {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date
}

function buildRatings(matrix: GuestMatrix, aspectRating: Record<string, number>): GuestRatingValues {
  const values: GuestRatingValues = {}
  for (const [aspect, categories] of Object.entries(matrix)) {
    values[aspect] = {}
    let index = 0
    for (const questions of Object.values(categories)) {
      for (const question of questions) {
        const base = aspectRating[aspect] ?? 3
        const variation = index % 3 === 0 ? 0 : index % 3 === 1 ? -1 : 0
        values[aspect][question.id] = Math.max(0, Math.min(5, base + variation))
        index += 1
      }
    }
  }
  return values
}

export function computePriority(paPct: number, poPct: number): 'PA' | 'PO' | 'BALANCED' {
  if (paPct < poPct - 5) return 'PA'
  if (poPct < paPct - 5) return 'PO'
  return 'BALANCED'
}

export function computeBreakdown(evals: GuestRatingValues, matrix: GuestMatrix): Record<string, number> {
  const breakdown: Record<string, number> = {}
  for (const [aspect, categories] of Object.entries(matrix)) {
    const aspectValues = evals?.[aspect]
    if (!aspectValues) {
      breakdown[aspect] = 0
      continue
    }
    const ratings: number[] = []
    for (const questions of Object.values(categories)) {
      for (const question of questions) {
        const rating = aspectValues[question.id]
        if (typeof rating === 'number') ratings.push(rating)
      }
    }
    if (ratings.length > 0) {
      const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length
      breakdown[aspect] = (avg / 5) * 100
    } else {
      breakdown[aspect] = 0
    }
  }
  return breakdown
}

function buildQuestions(evalsPa: GuestRatingValues, evalsPo: GuestRatingValues) {
  const questions: Array<{
    aspect: string
    question: string
    context: string
    rating: number
    percentage: number
  }> = []

  const addMatrixQuestions = (evals: GuestRatingValues, matrix: GuestMatrix) => {
    for (const [aspect, categories] of Object.entries(matrix)) {
      const aspectEvals = evals?.[aspect]
      if (!aspectEvals) continue
      for (const questionsList of Object.values(categories)) {
        for (const question of questionsList) {
          if (question.id in aspectEvals) {
            const rating = aspectEvals[question.id]
            questions.push({
              aspect,
              question: question.pregunta,
              context: question.contexto || '',
              rating,
              percentage: (rating / 5) * 100,
            })
          }
        }
      }
    }
  }

  addMatrixQuestions(evalsPa, MATRIZ_PA)
  addMatrixQuestions(evalsPo, MATRIZ_PO)
  return questions
}

export function computeResultSummary(evalsPa: GuestRatingValues, evalsPo: GuestRatingValues) {
  const paRatings: number[] = []
  const poRatings: number[] = []

  const collect = (evals: GuestRatingValues, target: number[]) => {
    for (const aspect of Object.values(evals || {})) {
      for (const rating of Object.values(aspect || {})) {
        if (typeof rating === 'number') target.push(rating)
      }
    }
  }

  collect(evalsPa, paRatings)
  collect(evalsPo, poRatings)

  const paPct = paRatings.length > 0
    ? (paRatings.reduce((a, b) => a + b, 0) / paRatings.length / 5) * 100
    : 0
  const poPct = poRatings.length > 0
    ? (poRatings.reduce((a, b) => a + b, 0) / poRatings.length / 5) * 100
    : 0
  const allRatings = [...paRatings, ...poRatings]
  const generalPct = allRatings.length > 0
    ? (allRatings.reduce((a, b) => a + b, 0) / allRatings.length / 5) * 100
    : 0

  return {
    general_pct: Math.round(generalPct * 10) / 10,
    pa_pct: Math.round(paPct * 10) / 10,
    po_pct: Math.round(poPct * 10) / 10,
    priority: computePriority(paPct, poPct),
    total_questions_pa: paRatings.length,
    total_questions_po: poRatings.length,
  }
}

export function enrichEvaluation(evaluation: GuestEvaluation) {
  const evalsPa = evaluation.evaluaciones_pa || {}
  const evalsPo = evaluation.evaluaciones_po || {}
  const paPct = Number(evaluation.pa_pct || 0)
  const poPct = Number(evaluation.po_pct || 0)

  const paBreakdown = computeBreakdown(evalsPa, MATRIZ_PA)
  const poBreakdown = computeBreakdown(evalsPo, MATRIZ_PO)
  const maturity = computeMaturity(Number(evaluation.general_pct || 0), {
    ...paBreakdown,
    ...poBreakdown,
  })

  return {
    ...clone(evaluation),
    pa_breakdown: paBreakdown,
    po_breakdown: poBreakdown,
    questions: buildQuestions(evalsPa, evalsPo),
    priority: computePriority(paPct, poPct),
    maturity,
  }
}

export function computeRecommendations(evaluation?: GuestEvaluation) {
  const categoryRatings: Record<string, number[]> = {}

  if (evaluation) {
    const collect = (evals: GuestRatingValues, matrix: GuestMatrix) => {
      for (const [aspect, categories] of Object.entries(matrix)) {
        const aspectEvals = evals?.[aspect] || {}
        for (const [category, questions] of Object.entries(categories)) {
          for (const question of questions) {
            const rating = aspectEvals[question.id]
            if (typeof rating === 'number') {
              if (!categoryRatings[category]) categoryRatings[category] = []
              categoryRatings[category].push(rating)
            }
          }
        }
      }
    }
    collect(evaluation.evaluaciones_pa || {}, MATRIZ_PA)
    collect(evaluation.evaluaciones_po || {}, MATRIZ_PO)
  }

  const recommendations: Array<{
    aspect: string
    element: string
    recommendation: string
    priority: 'ALTA' | 'MEDIA' | 'BAJA'
  }> = []

  for (const [aspect, elements] of Object.entries(RECOMENDACIONES)) {
    for (const [element, recommendation] of Object.entries(elements)) {
      const ratings = categoryRatings[element]
      let priority: 'ALTA' | 'MEDIA' | 'BAJA' = 'MEDIA'
      if (ratings && ratings.length > 0) {
        const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length
        const rounded = Math.trunc(avg)
        priority = rounded <= 2 ? 'ALTA' : rounded === 3 ? 'MEDIA' : 'BAJA'
      }
      recommendations.push({ aspect, element, recommendation, priority })
    }
  }

  return recommendations
}

export function buildBenchmarks(): GuestBenchmark[] {
  const createdAt = new Date().toISOString()
  const source = 'GPP Internal Research 2024'
  const rows: Array<[string, 'PA' | 'PO', string, number, number, number, number]> = [
    ['restaurant', 'PA', 'PLANEACIÓN', 62.0, 48.0, 75.0, 342],
    ['restaurant', 'PA', 'ORGANIZACIÓN', 60.0, 45.0, 74.0, 342],
    ['restaurant', 'PA', 'DIRECCIÓN', 67.0, 54.0, 80.0, 342],
    ['restaurant', 'PA', 'CONTROL', 60.0, 46.0, 73.0, 342],
    ['restaurant', 'PO', 'LOGÍSTICA DE COMPRAS', 68.0, 55.0, 81.0, 298],
    ['restaurant', 'PO', 'GESTIÓN DE PRODUCCIÓN', 63.0, 50.0, 76.0, 298],
    ['restaurant', 'PO', 'LOGÍSTICA EXTERNA', 58.0, 44.0, 72.0, 298],
  ]

  return rows.map(([sector, category, aspect, avgScore, p25, p75, sampleSize], index) => ({
    id: `guest-benchmark-${index + 1}`,
    sector,
    category,
    aspect,
    avg_score: avgScore,
    p25,
    p75,
    sample_size: sampleSize,
    source,
    created_at: createdAt,
  }))
}

export function buildSeedEvaluation(
  id: string,
  fecha: string,
  aspectRating: Record<string, number>,
  establishmentName: string
): GuestEvaluation {
  const evaluacionesPa = buildRatings(MATRIZ_PA, aspectRating)
  const evaluacionesPo = buildRatings(MATRIZ_PO, aspectRating)
  const summary = computeResultSummary(evaluacionesPa, evaluacionesPo)
  const timestamp = `${fecha}T10:00:00.000Z`

  return {
    id,
    user_id: GUEST_USER_ID,
    owner_id: GUEST_USER_ID,
    fecha,
    general_pct: summary.general_pct,
    pa_pct: summary.pa_pct,
    po_pct: summary.po_pct,
    evaluaciones_pa: evaluacionesPa,
    evaluaciones_po: evaluacionesPo,
    establishment_name: establishmentName,
    created_at: timestamp,
    updated_at: timestamp,
  }
}

function createInitialState(): GuestState {
  const today = new Date()
  const eval1Date = toLocalDateString(daysOffset(-75))
  const eval2Date = toLocalDateString(daysOffset(-30))
  const nowIso = today.toISOString()

  const evaluation1 = buildSeedEvaluation(
    'guest-eval-1',
    eval1Date,
    {
      'PLANEACIÓN': 3,
      'ORGANIZACIÓN': 2,
      'DIRECCIÓN': 3,
      'CONTROL': 2,
      'LOGÍSTICA DE COMPRAS': 3,
      'GESTIÓN DE PRODUCCIÓN': 2,
      'LOGÍSTICA EXTERNA': 3,
    },
    'Establecimiento Demo'
  )
  const evaluation2 = buildSeedEvaluation(
    'guest-eval-2',
    eval2Date,
    {
      'PLANEACIÓN': 4,
      'ORGANIZACIÓN': 4,
      'DIRECCIÓN': 5,
      'CONTROL': 4,
      'LOGÍSTICA DE COMPRAS': 4,
      'GESTIÓN DE PRODUCCIÓN': 4,
      'LOGÍSTICA EXTERNA': 5,
    },
    'Establecimiento Demo'
  )

  const template: GuestTemplate = {
    id: 'guest-template-1',
    name: 'Evaluación Trimestral Base',
    description: 'Plantilla de ejemplo con todos los aspectos PA y PO.',
    pa_config: { selected_aspects: Object.keys(MATRIZ_PA), questions: {} },
    po_config: { selected_aspects: Object.keys(MATRIZ_PO), questions: {} },
    is_public: true,
    created_by: GUEST_USER_ID,
    created_at: nowIso,
    updated_at: nowIso,
  }

  const isoAgo = (days: number) => new Date(today.getTime() - days * 86400000).toISOString()

  const sites: GuestSite[] = [
    {
      id: 'guest-site-1',
      owner_id: GUEST_USER_ID,
      name: 'Sede Principal',
      code: 'SED-01',
      address: 'Calle 63 # 45-20, Medellín',
      responsible: 'Coordinación de calidad',
      status: 'activa',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'guest-site-2',
      owner_id: GUEST_USER_ID,
      name: 'Unidad Norte',
      code: 'SED-02',
      address: 'Carrera 52 # 80-15, Medellín',
      responsible: 'Administración de unidad',
      status: 'inactiva',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ]

  const publicLinks: GuestPublicLink[] = [
    {
      id: 'guest-link-1',
      owner_id: GUEST_USER_ID,
      token: 'demo-public-link',
      label: 'Autoevaluación Comunidad',
      site_id: 'guest-site-1',
      status: 'activa',
      expires_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'guest-link-2',
      owner_id: GUEST_USER_ID,
      token: 'guest-link-revoked',
      label: 'Autoevaluación sede norte',
      site_id: 'guest-site-2',
      status: 'revocada',
      expires_at: null,
      created_at: isoAgo(5),
      updated_at: isoAgo(5),
    },
  ]

  const invitations: GuestInvitation[] = [
    {
      id: 'guest-invitation-1',
      owner_id: GUEST_USER_ID,
      email: 'guest@local',
      role: 'editor',
      token: 'demo-invitation',
      status: 'pendiente',
      expires_at: null,
      accepted_at: null,
      created_at: isoAgo(1),
    },
    {
      id: 'guest-invitation-2',
      owner_id: GUEST_USER_ID,
      email: 'colaborador@ejemplo.co',
      role: 'viewer',
      token: 'inv_guest_revoked',
      status: 'revocada',
      expires_at: null,
      accepted_at: null,
      created_at: isoAgo(6),
    },
    {
      id: 'guest-invitation-3',
      owner_id: GUEST_USER_ID,
      email: 'auditor@ejemplo.co',
      role: 'admin',
      token: 'inv_guest_expired',
      status: 'pendiente',
      expires_at: toLocalDateString(daysOffset(-5)),
      accepted_at: null,
      created_at: isoAgo(12),
    },
  ]

  const apiTokens: GuestApiToken[] = [
    {
      id: 'guest-token-1',
      owner_id: GUEST_USER_ID,
      name: 'Integración CI/CD',
      token_prefix: 'gpp_9f3a2b7c',
      last_used_at: isoAgo(1),
      revoked_at: null,
      created_at: isoAgo(15),
    },
    {
      id: 'guest-token-2',
      owner_id: GUEST_USER_ID,
      name: 'Script de migración',
      token_prefix: 'gpp_4d8e1a06',
      last_used_at: isoAgo(20),
      revoked_at: isoAgo(8),
      created_at: isoAgo(40),
    },
  ]

  const webhooks: GuestWebhook[] = [
    {
      id: 'guest-webhook-1',
      owner_id: GUEST_USER_ID,
      name: 'ERP de calidad',
      url: 'https://ejemplo.co/webhooks/gpp',
      secret: 'whsec_7c1f4a9b2d8e6f0a3b5c7d9e1f2a4b6c',
      events: ['nonconformity.created', 'action_plan.created', 'document.approved'],
      active: true,
      created_at: isoAgo(12),
      updated_at: isoAgo(12),
    },
    {
      id: 'guest-webhook-2',
      owner_id: GUEST_USER_ID,
      name: 'Notificaciones legales',
      url: 'https://ejemplo.co/webhooks/legal',
      secret: 'whsec_0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d',
      events: ['evaluation.created'],
      active: false,
      created_at: isoAgo(30),
      updated_at: isoAgo(30),
    },
  ]

  const webhookDeliveries: GuestWebhookDelivery[] = [
    {
      id: 'guest-delivery-1',
      owner_id: GUEST_USER_ID,
      webhook_id: 'guest-webhook-1',
      event: 'action_plan.created',
      payload: {
        action_plan_id: 'guest-plan-3',
        evaluation_id: 'guest-eval-2',
        status: 'en_progreso',
        progress: 60,
        title: 'Socializar la matriz DOFA con los líderes de área',
      },
      status_code: 200,
      success: true,
      error: null,
      created_at: isoAgo(2),
    },
    {
      id: 'guest-delivery-2',
      owner_id: GUEST_USER_ID,
      webhook_id: 'guest-webhook-1',
      event: 'webhook.test',
      payload: { message: 'Prueba de webhook GPP', webhook_id: 'guest-webhook-1' },
      status_code: 200,
      success: true,
      error: null,
      created_at: isoAgo(6),
    },
  ]

  const riskSeed = (
    input: Omit<GuestRisk, 'owner_id' | 'created_at' | 'updated_at' | 'inherent_score' | 'risk_level' | 'residual_score' | 'residual_level'>,
    daysAgo: number
  ): GuestRisk => ({
    ...input,
    owner_id: GUEST_USER_ID,
    ...computeRiskComputed(input),
    created_at: isoAgo(daysAgo),
    updated_at: isoAgo(daysAgo),
  })

  const risks: GuestRisk[] = [
    riskSeed(
      {
        id: 'guest-risk-1',
        title: 'Rotación del personal de cocina en temporada alta',
        description: 'La alta rotación durante los picos de demanda incrementa el riesgo de errores en la preparación de alimentos.',
        type: 'riesgo',
        category: 'Talento humano',
        process_id: 'guest-process-2',
        probability: 4,
        impact: 4,
        mitigation: 'Plan de incentivos y programa de inducción acelerada para nuevos colaboradores.',
        residual_probability: 3,
        residual_impact: 2,
        responsible: 'Coordinación de talento humano',
        due_date: toLocalDateString(daysOffset(10)),
        status: 'en_tratamiento',
      },
      1
    ),
    riskSeed(
      {
        id: 'guest-risk-2',
        title: 'Falla de la cadena de frío en almacenamiento',
        description: 'Cortes de energía o fallas del equipo de refrigeración pueden afectar materias primas perecederas.',
        type: 'riesgo',
        category: 'Operación',
        process_id: 'guest-process-3',
        probability: 3,
        impact: 5,
        mitigation: 'Mantenimiento preventivo de refrigeradores y plan de contingencia con planta de respaldo.',
        residual_probability: null,
        residual_impact: null,
        responsible: 'Jefe de producción',
        due_date: toLocalDateString(daysOffset(20)),
        status: 'abierto',
      },
      2
    ),
    riskSeed(
      {
        id: 'guest-risk-3',
        title: 'Incumplimiento de proveedores críticos',
        description: 'Retrasos o entregas incompletas de materias primas críticas por parte de proveedores no homologados.',
        type: 'riesgo',
        category: 'Compras',
        process_id: null,
        probability: 2,
        impact: 3,
        mitigation: 'Evaluación periódica de proveedores y desarrollo de proveedores alternos.',
        residual_probability: 1,
        residual_impact: 2,
        responsible: 'Coordinación de compras',
        due_date: toLocalDateString(daysOffset(-5)),
        status: 'mitigado',
      },
      4
    ),
    riskSeed(
      {
        id: 'guest-risk-4',
        title: 'Retraso en entregas por congestión vial',
        description: 'El tráfico en horas pico puede retrasar la distribución de productos a los clientes.',
        type: 'riesgo',
        category: 'Logística',
        process_id: 'guest-process-4',
        probability: 3,
        impact: 3,
        mitigation: 'Planificación de rutas alternas y franjas horarias de despacho ampliadas.',
        residual_probability: 2,
        residual_impact: 2,
        responsible: 'Coordinador logístico',
        due_date: toLocalDateString(daysOffset(-15)),
        status: 'cerrado',
      },
      6
    ),
    riskSeed(
      {
        id: 'guest-risk-5',
        title: 'Digitalización de registros de producción',
        description: 'Implementar formatos digitales reduce tiempos de respuesta y mejora la trazabilidad.',
        type: 'oportunidad',
        category: 'Mejora continua',
        process_id: 'guest-process-3',
        probability: 3,
        impact: 4,
        mitigation: 'Piloto con tabletas en la línea principal y capacitación al equipo operativo.',
        residual_probability: 4,
        residual_impact: 4,
        responsible: 'Jefe de producción',
        due_date: toLocalDateString(daysOffset(30)),
        status: 'abierto',
      },
      3
    ),
    riskSeed(
      {
        id: 'guest-risk-6',
        title: 'Observaciones sanitarias en visita de inspección',
        description: 'Posibles hallazgos en la inspección sanitaria por registros de limpieza incompletos.',
        type: 'riesgo',
        category: 'Cumplimiento',
        process_id: 'guest-process-3',
        probability: 2,
        impact: 2,
        mitigation: 'Listas de verificación diarias de limpieza y auditorías internas mensuales.',
        residual_probability: null,
        residual_impact: null,
        responsible: 'Área de calidad',
        due_date: null,
        status: 'abierto',
      },
      8
    ),
  ]

  const audits: GuestAudit[] = [
    {
      id: 'guest-audit-1',
      owner_id: GUEST_USER_ID,
      title: 'Auditoría interna de procesos operativos',
      scope: 'Control de producción y logística externa',
      criteria: 'ISO 9001:2015 · Requisitos internos del sistema de gestión',
      auditor: 'María Fernanda Gómez',
      auditee: 'Jefe de producción',
      planned_date: toLocalDateString(daysOffset(-10)),
      status: 'completada',
      conclusion: 'Se evidencian oportunidades de mejora en registros de temperatura y control de entregas.',
      created_at: isoAgo(20),
      updated_at: isoAgo(9),
    },
    {
      id: 'guest-audit-2',
      owner_id: GUEST_USER_ID,
      title: 'Auditoría interna de gestión administrativa',
      scope: 'Planeación estratégica y gestión del talento humano',
      criteria: 'ISO 9001:2015 · Requisitos internos del sistema de gestión',
      auditor: 'Carlos Andrés Restrepo',
      auditee: 'Gerencia general',
      planned_date: toLocalDateString(daysOffset(7)),
      status: 'planificada',
      conclusion: null,
      created_at: isoAgo(5),
      updated_at: isoAgo(5),
    },
    {
      id: 'guest-audit-3',
      owner_id: GUEST_USER_ID,
      title: 'Auditoría de seguimiento a proveedores',
      scope: 'Proceso de compras y evaluación de proveedores',
      criteria: 'Procedimiento interno de selección y evaluación de proveedores',
      auditor: 'Laura Patricia Muñoz',
      auditee: 'Coordinación de compras',
      planned_date: toLocalDateString(daysOffset(0)),
      status: 'en_curso',
      conclusion: null,
      created_at: isoAgo(2),
      updated_at: isoAgo(0),
    },
  ]

  const nonconformities: GuestNonconformity[] = [
    {
      id: 'guest-nc-1',
      owner_id: GUEST_USER_ID,
      title: 'Falta de registro de temperaturas en línea de producción',
      description: 'Durante la auditoría se identificó que no se registraron las temperaturas de cocción en dos turnos de la semana anterior.',
      source: 'auditoria',
      severity: 'alta',
      status: 'en_accion',
      process_id: 'guest-process-3',
      audit_id: 'guest-audit-1',
      root_cause_method: '5_porques',
      root_cause: 'Ausencia de un formato estandarizado y de la verificación diaria por parte del supervisor.',
      five_whys: [
        'No se registró la temperatura en dos turnos.',
        'El formato no estaba disponible en el punto de control.',
        'No existe un formato estandarizado para el registro.',
        'El procedimiento no define quién verifica los registros.',
        'Falta de control operacional documentado en el plan de calidad.',
      ],
      ishikawa_category: null,
      corrective_action: 'Estandarizar el formato de registro de temperaturas y capacitar a los operarios del proceso.',
      preventive_action: 'Incluir la verificación de registros en la lista de chequeo diaria del supervisor.',
      responsible: 'Jefe de producción',
      due_date: toLocalDateString(daysOffset(5)),
      verification_date: toLocalDateString(daysOffset(15)),
      effectiveness_check: 'Revisión de los registros durante dos semanas consecutivas sin hallazgos.',
      closed_at: null,
      created_at: isoAgo(9),
      updated_at: isoAgo(2),
    },
    {
      id: 'guest-nc-2',
      owner_id: GUEST_USER_ID,
      title: 'Queja de cliente por demora en la entrega',
      description: 'Un cliente reportó un retraso de tres horas en la entrega programada del pedido.',
      source: 'queja',
      severity: 'media',
      status: 'abierta',
      process_id: 'guest-process-4',
      audit_id: null,
      root_cause_method: 'ishikawa',
      root_cause: 'Definición tardía de rutas de despacho en horas de alta demanda.',
      five_whys: [],
      ishikawa_category: 'metodo',
      corrective_action: null,
      preventive_action: 'Actualizar el procedimiento de programación de rutas.',
      responsible: 'Coordinador logístico',
      due_date: toLocalDateString(daysOffset(12)),
      verification_date: null,
      effectiveness_check: null,
      closed_at: null,
      created_at: isoAgo(5),
      updated_at: isoAgo(5),
    },
    {
      id: 'guest-nc-3',
      owner_id: GUEST_USER_ID,
      title: 'Indicador de satisfacción por debajo de la meta',
      description: 'El indicador de satisfacción del último trimestre cerró en 72% frente a una meta de 85%.',
      source: 'indicador',
      severity: 'baja',
      status: 'cerrada',
      process_id: null,
      audit_id: null,
      root_cause_method: 'otro',
      root_cause: 'Tiempos de respuesta percibidos como lentos por los clientes.',
      five_whys: [],
      ishikawa_category: null,
      corrective_action: 'Ajuste en los tiempos de atención en el punto de servicio.',
      preventive_action: 'Seguimiento mensual al indicador con planes de mejora por punto de atención.',
      responsible: 'Gerencia general',
      due_date: toLocalDateString(daysOffset(-20)),
      verification_date: toLocalDateString(daysOffset(-10)),
      effectiveness_check: 'El indicador alcanzó 86% en el trimestre siguiente.',
      closed_at: isoAgo(10),
      created_at: isoAgo(30),
      updated_at: isoAgo(10),
    },
    {
      id: 'guest-nc-4',
      owner_id: GUEST_USER_ID,
      title: 'Insumo recibido sin certificado de calidad',
      description: 'Lote de materia prima recibido sin el certificado de análisis del proveedor.',
      source: 'proveedor',
      severity: 'media',
      status: 'en_analisis',
      process_id: null,
      audit_id: null,
      root_cause_method: null,
      root_cause: null,
      five_whys: [],
      ishikawa_category: null,
      corrective_action: null,
      preventive_action: null,
      responsible: 'Coordinación de compras',
      due_date: toLocalDateString(daysOffset(3)),
      verification_date: null,
      effectiveness_check: null,
      closed_at: null,
      created_at: isoAgo(1),
      updated_at: isoAgo(1),
    },
  ]

  const auditFindings: GuestAuditFinding[] = [
    {
      id: 'guest-finding-1',
      owner_id: GUEST_USER_ID,
      audit_id: 'guest-audit-1',
      aspect: 'GESTIÓN DE PRODUCCIÓN',
      finding_type: 'no_conformidad',
      severity: 'alta',
      description: 'No se registra la temperatura de cocción en dos turnos de la línea principal.',
      evidence: 'Revisión de formatos de registro del 12 al 16 del mes.',
      status: 'en_tratamiento',
      nonconformity_id: 'guest-nc-1',
      created_at: isoAgo(10),
      updated_at: isoAgo(9),
    },
    {
      id: 'guest-finding-2',
      owner_id: GUEST_USER_ID,
      audit_id: 'guest-audit-1',
      aspect: 'LOGÍSTICA EXTERNA',
      finding_type: 'no_conformidad',
      severity: 'media',
      description: 'Las entregas no siempre cuentan con la firma de recibido del cliente.',
      evidence: 'Guías de transporte de los días 3, 4 y 5 sin firma.',
      status: 'abierto',
      nonconformity_id: null,
      created_at: isoAgo(9),
      updated_at: isoAgo(9),
    },
    {
      id: 'guest-finding-3',
      owner_id: GUEST_USER_ID,
      audit_id: 'guest-audit-1',
      aspect: 'CONTROL',
      finding_type: 'conformidad',
      severity: 'baja',
      description: 'Los indicadores de producción se encuentran actualizados y socializados.',
      evidence: 'Tablero de gestión con registros semanales.',
      status: 'cerrado',
      nonconformity_id: null,
      created_at: isoAgo(8),
      updated_at: isoAgo(8),
    },
    {
      id: 'guest-finding-4',
      owner_id: GUEST_USER_ID,
      audit_id: 'guest-audit-3',
      aspect: 'LOGÍSTICA DE COMPRAS',
      finding_type: 'observacion',
      severity: 'baja',
      description: 'La evaluación de proveedores no incluye criterios de desempeño ambiental.',
      evidence: 'Formato de evaluación vigente.',
      status: 'abierto',
      nonconformity_id: null,
      created_at: isoAgo(1),
      updated_at: isoAgo(1),
    },
  ]

  const documents: GuestDocument[] = [
    {
      id: 'guest-doc-1',
      owner_id: GUEST_USER_ID,
      code: 'PROC-PROD-01',
      title: 'Procedimiento de control de producción',
      doc_type: 'procedimiento',
      aspect: 'GESTIÓN DE PRODUCCIÓN',
      process_id: 'guest-process-3',
      version: '1.0',
      status: 'obsoleto',
      description: 'Versión inicial del procedimiento de control de producción.',
      content: 'Define las etapas de programación, ejecución y verificación de la producción.',
      file_url: 'https://example.com/documentos/proc-prod-01-v1.pdf',
      approved_by: 'Gerencia general',
      approved_at: isoAgo(180),
      review_date: toLocalDateString(daysOffset(160)),
      created_at: isoAgo(180),
      updated_at: isoAgo(30),
    },
    {
      id: 'guest-doc-2',
      owner_id: GUEST_USER_ID,
      code: 'PROC-PROD-01',
      title: 'Procedimiento de control de producción',
      doc_type: 'procedimiento',
      aspect: 'GESTIÓN DE PRODUCCIÓN',
      process_id: 'guest-process-3',
      version: '1.1',
      status: 'vigente',
      description: 'Versión actualizada con registros de temperatura y verificación del supervisor.',
      content: 'Incluye controles de temperatura por turno y verificación diaria del supervisor.',
      file_url: 'https://example.com/documentos/proc-prod-01-v1.1.pdf',
      approved_by: 'Gerencia general',
      approved_at: isoAgo(30),
      review_date: toLocalDateString(daysOffset(150)),
      created_at: isoAgo(30),
      updated_at: isoAgo(30),
    },
    {
      id: 'guest-doc-3',
      owner_id: GUEST_USER_ID,
      code: 'POL-CAL-01',
      title: 'Política de calidad institucional',
      doc_type: 'politica',
      aspect: 'DIRECCIÓN',
      process_id: 'guest-process-1',
      version: '2.0',
      status: 'vigente',
      description: 'Política de calidad aprobada por la dirección.',
      content: 'Compromiso con la satisfacción del cliente y la mejora continua.',
      file_url: null,
      approved_by: 'Rectoría',
      approved_at: isoAgo(60),
      review_date: toLocalDateString(daysOffset(120)),
      created_at: isoAgo(60),
      updated_at: isoAgo(60),
    },
    {
      id: 'guest-doc-4',
      owner_id: GUEST_USER_ID,
      code: 'FOR-COMP-02',
      title: 'Formato de evaluación de proveedores',
      doc_type: 'formato',
      aspect: 'LOGÍSTICA DE COMPRAS',
      process_id: null,
      version: '1.0',
      status: 'borrador',
      description: 'Formato para registrar la evaluación periódica de proveedores.',
      content: null,
      file_url: null,
      approved_by: null,
      approved_at: null,
      review_date: toLocalDateString(daysOffset(90)),
      created_at: isoAgo(4),
      updated_at: isoAgo(4),
    },
    {
      id: 'guest-doc-5',
      owner_id: GUEST_USER_ID,
      code: 'REG-TEMP-01',
      title: 'Registro de temperaturas de producción',
      doc_type: 'registro',
      aspect: 'GESTIÓN DE PRODUCCIÓN',
      process_id: 'guest-process-3',
      version: '1.0',
      status: 'en_revision',
      description: 'Formato de registro diario de temperaturas por turno.',
      content: null,
      file_url: null,
      approved_by: null,
      approved_at: null,
      review_date: toLocalDateString(daysOffset(45)),
      created_at: isoAgo(7),
      updated_at: isoAgo(3),
    },
    {
      id: 'guest-doc-6',
      owner_id: GUEST_USER_ID,
      code: 'INS-LIMP-01',
      title: 'Instructivo de limpieza y desinfección',
      doc_type: 'instructivo',
      aspect: 'GESTIÓN DE PRODUCCIÓN',
      process_id: null,
      version: '1.0',
      status: 'vigente',
      description: 'Instructivo para la limpieza y desinfección de áreas y equipos.',
      content: 'Pasos, productos y frecuencias de limpieza.',
      file_url: null,
      approved_by: 'Área de calidad',
      approved_at: isoAgo(100),
      review_date: toLocalDateString(daysOffset(200)),
      created_at: isoAgo(100),
      updated_at: isoAgo(100),
    },
  ]

  const documentAcknowledgments: GuestDocumentAcknowledgment[] = [
    {
      id: 'guest-ack-1',
      owner_id: GUEST_USER_ID,
      document_id: 'guest-doc-2',
      reader_name: 'María Fernanda Gómez',
      reader_email: 'maria.gomez@example.com',
      notes: 'Lectura y aplicación del procedimiento confirmadas.',
      acknowledged_at: isoAgo(5),
    },
    {
      id: 'guest-ack-2',
      owner_id: GUEST_USER_ID,
      document_id: 'guest-doc-2',
      reader_name: 'Carlos Andrés Restrepo',
      reader_email: 'carlos.restrepo@example.com',
      notes: null,
      acknowledged_at: isoAgo(2),
    },
    {
      id: 'guest-ack-3',
      owner_id: GUEST_USER_ID,
      document_id: 'guest-doc-6',
      reader_name: 'Laura Patricia Muñoz',
      reader_email: 'laura.munoz@example.com',
      notes: 'Instructivo socializado con el equipo operativo.',
      acknowledged_at: isoAgo(3),
    },
  ]

  const trainingRecords: GuestTrainingRecord[] = [
    {
      id: 'guest-training-1',
      owner_id: GUEST_USER_ID,
      course_name: 'Inducción en inocuidad alimentaria',
      participant_name: 'María Fernanda Gómez',
      role: 'Jefe de producción',
      category: 'Inocuidad',
      modality: 'presencial',
      provider: 'SENA',
      planned_date: toLocalDateString(daysOffset(-45)),
      completion_date: toLocalDateString(daysOffset(-40)),
      hours: 8,
      status: 'completado',
      score: 92,
      certificate_url: 'https://example.com/certificados/induccion-inocuidad.pdf',
      observations: 'Excelente desempeño en la evaluación práctica.',
      created_at: isoAgo(45),
      updated_at: isoAgo(40),
    },
    {
      id: 'guest-training-2',
      owner_id: GUEST_USER_ID,
      course_name: 'Manejo higiénico de alimentos',
      participant_name: 'Carlos Andrés Restrepo',
      role: 'Auxiliar de cocina',
      category: 'Buenas prácticas',
      modality: 'virtual',
      provider: 'Área de calidad',
      planned_date: toLocalDateString(daysOffset(-10)),
      completion_date: null,
      hours: 6,
      status: 'en_curso',
      score: null,
      certificate_url: null,
      observations: 'En desarrollo de los módulos virtuales.',
      created_at: isoAgo(12),
      updated_at: isoAgo(2),
    },
    {
      id: 'guest-training-3',
      owner_id: GUEST_USER_ID,
      course_name: 'Metodología 5S en planta',
      participant_name: 'Laura Patricia Muñoz',
      role: 'Supervisora de planta',
      category: 'Mejora continua',
      modality: 'mixta',
      provider: 'Consultora externa',
      planned_date: toLocalDateString(daysOffset(15)),
      completion_date: null,
      hours: 4,
      status: 'planificado',
      score: null,
      certificate_url: null,
      observations: null,
      created_at: isoAgo(1),
      updated_at: isoAgo(1),
    },
    {
      id: 'guest-training-4',
      owner_id: GUEST_USER_ID,
      course_name: 'Actualización normativa ISO 9001',
      participant_name: 'Diego Alejandro Pérez',
      role: 'Coordinador SIG',
      category: 'Calidad',
      modality: 'virtual',
      provider: 'ICONTEC',
      planned_date: toLocalDateString(daysOffset(-5)),
      completion_date: null,
      hours: 4,
      status: 'cancelado',
      score: null,
      certificate_url: null,
      observations: 'Reprogramado para el próximo trimestre.',
      created_at: isoAgo(5),
      updated_at: isoAgo(3),
    },
  ]

  const supplierSeed = (
    input: Omit<GuestSupplier, 'owner_id' | 'created_at' | 'updated_at' | 'overall_score' | 'performance_pct'>,
    daysAgo: number
  ): GuestSupplier => ({
    ...input,
    owner_id: GUEST_USER_ID,
    ...computeSupplierComputed(input),
    created_at: isoAgo(daysAgo),
    updated_at: isoAgo(daysAgo),
  })

  const suppliers: GuestSupplier[] = [
    supplierSeed(
      {
        id: 'guest-supplier-1',
        name: 'Distribuidora La Cosecha S.A.S.',
        category: 'Materias primas',
        contact: 'compras@lacosecha.co · 604 555 0101',
        quality_score: 5,
        delivery_score: 4,
        price_score: 4,
        compliance_score: 5,
        status: 'homologado',
        evaluation_date: toLocalDateString(daysOffset(-45)),
        next_evaluation_date: toLocalDateString(daysOffset(135)),
        observations: 'Proveedor estratégico con entregas puntuales y certificaciones vigentes.',
      },
      40
    ),
    supplierSeed(
      {
        id: 'guest-supplier-2',
        name: 'Lácteos del Valle Ltda.',
        category: 'Lácteos',
        contact: 'ventas@lacteosdelvalle.co · 604 555 0202',
        quality_score: 4,
        delivery_score: 3,
        price_score: 4,
        compliance_score: 4,
        status: 'en_evaluacion',
        evaluation_date: toLocalDateString(daysOffset(-15)),
        next_evaluation_date: toLocalDateString(daysOffset(75)),
        observations: 'Presentó dos retrasos menores en el último trimestre.',
      },
      35
    ),
    supplierSeed(
      {
        id: 'guest-supplier-3',
        name: 'Empaques EcoAndes',
        category: 'Empaques',
        contact: 'contacto@ecoandes.co · 604 555 0303',
        quality_score: 2,
        delivery_score: 2,
        price_score: 3,
        compliance_score: 2,
        status: 'suspendido',
        evaluation_date: toLocalDateString(daysOffset(-20)),
        next_evaluation_date: toLocalDateString(daysOffset(40)),
        observations: 'Suspendido temporalmente por incumplimientos en especificaciones de empaque.',
      },
      25
    ),
    supplierSeed(
      {
        id: 'guest-supplier-4',
        name: 'Servicios de Logística Rápida',
        category: 'Transporte',
        contact: 'operaciones@logisticarapida.co · 604 555 0404',
        quality_score: 5,
        delivery_score: 5,
        price_score: 3,
        compliance_score: 4,
        status: 'homologado',
        evaluation_date: toLocalDateString(daysOffset(-30)),
        next_evaluation_date: toLocalDateString(daysOffset(150)),
        observations: 'Cumplimiento destacado en tiempos de entrega.',
      },
      20
    ),
    supplierSeed(
      {
        id: 'guest-supplier-5',
        name: 'Insumos Químicos Andinos',
        category: 'Aseo y desinfección',
        contact: 'gerencia@quimicosandinos.co · 604 555 0505',
        quality_score: 1,
        delivery_score: 2,
        price_score: 1,
        compliance_score: 2,
        status: 'rechazado',
        evaluation_date: toLocalDateString(daysOffset(-60)),
        next_evaluation_date: null,
        observations: 'Rechazado por productos sin registro sanitario.',
      },
      50
    ),
  ]

  return {
    profile: {
      id: GUEST_USER_ID,
      email: 'guest@local',
      full_name: 'Guest User',
      role: 'owner',
      establishment_name: 'Establecimiento Demo',
      logo_url: null,
      primary_color: '#172139',
      footer_text: null,
      notification_preferences: {
        action_plan_reminders: true,
        weekly_summary: true,
        marketing: false,
      },
    },
    notificationPreferences: {
      action_plan_reminders: true,
      weekly_summary: true,
      marketing: false,
    },
    evaluations: [evaluation2, evaluation1],
    actionPlans: [
      {
        id: 'guest-plan-1',
        evaluation_id: evaluation1.id,
        element: 'Procesos documentados',
        action: 'Documentar los procesos críticos del establecimiento',
        responsible: 'Equipo de calidad',
        due_date: toLocalDateString(daysOffset(5)),
        start_date: toLocalDateString(daysOffset(-10)),
        status: 'pendiente',
        priority: 'ALTA',
        why: 'Fortalecer la estandarización y facilitar la inducción del personal.',
        where: 'Área administrativa y operativa',
        how: 'Talleres participativos y elaboración de flujogramas por proceso.',
        how_much: '$1.500.000 COP',
        progress: 25,
        evidence_url: 'https://example.com/evidencia/procesos.pdf',
        owner_id: GUEST_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'guest-plan-2',
        evaluation_id: evaluation1.id,
        element: 'Equipos',
        action: 'Programar mantenimiento preventivo de equipos',
        responsible: 'Jefe de producción',
        due_date: toLocalDateString(daysOffset(-20)),
        start_date: toLocalDateString(daysOffset(-45)),
        status: 'completada',
        priority: 'MEDIA',
        why: 'Reducir paradas no programadas y extender la vida útil de los equipos.',
        where: 'Planta de producción',
        how: 'Cronograma anual de mantenimiento con proveedor especializado.',
        how_much: '$3.200.000 COP',
        progress: 100,
        evidence_url: 'https://example.com/evidencia/mantenimiento.pdf',
        owner_id: GUEST_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'guest-plan-3',
        evaluation_id: evaluation2.id,
        element: 'Análisis del contexto',
        action: 'Socializar la matriz DOFA con los líderes de área',
        responsible: 'Gerencia general',
        due_date: toLocalDateString(daysOffset(14)),
        start_date: toLocalDateString(daysOffset(-4)),
        status: 'en_progreso',
        priority: 'ALTA',
        why: 'Alinear la planeación estratégica con el contexto interno y externo.',
        where: 'Comité de gerencia',
        how: 'Sesiones mensuales de análisis y seguimiento a acciones.',
        how_much: '$600.000 COP',
        progress: 60,
        evidence_url: null,
        owner_id: GUEST_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    processes: [
      {
        id: 'guest-process-1',
        owner_id: GUEST_USER_ID,
        name: 'Planeación estratégica',
        description: 'Definición de misión, visión, objetivos y seguimiento al plan estratégico.',
        category: 'PA',
        aspect: 'PLANEACIÓN',
        responsible: 'Gerencia general',
        inputs: 'Análisis del contexto, requisitos legales, expectativas de partes interesadas',
        outputs: 'Plan estratégico, objetivos de calidad, presupuesto anual',
        interactions: 'Dirección, Control y Gestión de producción',
        criticality: 'alta',
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'guest-process-2',
        owner_id: GUEST_USER_ID,
        name: 'Gestión del talento humano',
        description: 'Selección, inducción, formación y evaluación del personal.',
        category: 'PA',
        aspect: 'ORGANIZACIÓN',
        responsible: 'Coordinación de talento humano',
        inputs: 'Necesidades de personal, perfiles de cargo, plan de formación',
        outputs: 'Personal competente, registros de formación, evaluaciones de desempeño',
        interactions: 'Planeación estratégica y Gestión de producción',
        criticality: 'media',
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'guest-process-3',
        owner_id: GUEST_USER_ID,
        name: 'Control de producción',
        description: 'Programación, ejecución y control de tiempos y temperaturas de producción.',
        category: 'PO',
        aspect: 'GESTIÓN DE PRODUCCIÓN',
        responsible: 'Jefe de producción',
        inputs: 'Materias primas, órdenes de producción, fichas técnicas',
        outputs: 'Producto terminado conforme, registros de proceso',
        interactions: 'Logística de compras, Logística externa y Equipos',
        criticality: 'alta',
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'guest-process-4',
        owner_id: GUEST_USER_ID,
        name: 'Distribución y entrega',
        description: 'Despacho, transporte y entrega del producto al cliente final.',
        category: 'PO',
        aspect: 'LOGÍSTICA EXTERNA',
        responsible: 'Coordinador logístico',
        inputs: 'Producto terminado, guías de transporte, pedidos de clientes',
        outputs: 'Producto entregado, encuestas de satisfacción',
        interactions: 'Control de producción y Gestión comercial',
        criticality: 'baja',
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    templates: [template],
    schedules: [],
    benchmarks: buildBenchmarks(),
    risks,
    nonconformities,
    audits,
    auditFindings,
    documents,
    documentAcknowledgments,
    suppliers,
    trainingRecords,
    sites,
    publicLinks,
    invitations,
    apiTokens,
    webhooks,
    webhookDeliveries,
    uploadedFiles: {},
  }
}

export const guestState: GuestState = createInitialState()

export function resetGuestData(): void {
  Object.assign(guestState, createInitialState())
}

// ── Improvement assistant deterministic helpers (S3) ───────────────────────

export function assistantFmt(value: number): string {
  const rounded = round1(Number(value) || 0)
  if (Number.isInteger(rounded)) return String(rounded)
  return rounded.toFixed(1)
}

function assistantBreakdowns(evaluation: GuestEvaluation) {
  const paBreakdown = computeBreakdown(evaluation.evaluaciones_pa || {}, MATRIZ_PA)
  const poBreakdown = computeBreakdown(evaluation.evaluaciones_po || {}, MATRIZ_PO)
  const maturity = computeMaturity(Number(evaluation.general_pct || 0), {
    ...paBreakdown,
    ...poBreakdown,
  })
  return { paBreakdown, poBreakdown, maturity }
}

function assistantOrderedAspects(
  paBreakdown: Record<string, number>,
  poBreakdown: Record<string, number>
): string[] {
  const ordered: string[] = []
  for (const aspect of [...Object.keys(MATRIZ_PA), ...Object.keys(MATRIZ_PO)]) {
    if (aspect in paBreakdown || aspect in poBreakdown) ordered.push(aspect)
  }
  for (const breakdown of [paBreakdown, poBreakdown]) {
    for (const aspect of Object.keys(breakdown)) {
      if (!ordered.includes(aspect)) ordered.push(aspect)
    }
  }
  return ordered
}

export function assistantAspectOptions(evaluation: GuestEvaluation): Array<{ aspect: string; pct: number }> {
  const { paBreakdown, poBreakdown } = assistantBreakdowns(evaluation)
  const pcts = { ...paBreakdown, ...poBreakdown }
  return assistantOrderedAspects(paBreakdown, poBreakdown).map((aspect) => ({
    aspect,
    pct: pcts[aspect] ?? 0,
  }))
}

export function assistantRecommendationFor(aspect: string): string {
  const elements = ASSISTANT_RECOMENDACIONES[aspect]
  if (elements) {
    const first = Object.values(elements)[0]
    if (first) return first
  }
  return MATURITY_GENERIC_NEXT_ACTION
}

export function resolveAssistantEvaluation(evaluationId?: string | null): GuestEvaluation | undefined {
  if (evaluationId) {
    return guestState.evaluations.find((evaluation) => evaluation.id === evaluationId)
  }
  if (guestState.evaluations.length === 0) return undefined
  return [...guestState.evaluations].sort(
    (a, b) => parseLocalDate(b.fecha).getTime() - parseLocalDate(a.fecha).getTime()
  )[0]
}

export function buildAssistantActionPlanDraft(
  evaluation: GuestEvaluation,
  aspectOverride?: string
): AssistantActionPlanDraft {
  const { paBreakdown, poBreakdown, maturity } = assistantBreakdowns(evaluation)
  const pcts = { ...paBreakdown, ...poBreakdown }
  const ordered = assistantOrderedAspects(paBreakdown, poBreakdown)

  let aspect: string
  if (aspectOverride !== undefined) {
    aspect = aspectOverride
  } else {
    aspect = ordered.reduce((selected, name) => (pcts[name] < pcts[selected] ? name : selected), ordered[0])
  }

  const info = maturity.by_aspect[aspect]
  const currentPct = round1(Number(info.pct))
  const recommendation = assistantRecommendationFor(aspect)
  const pctText = assistantFmt(currentPct)
  const why =
    info.next_level !== null
      ? `El aspecto ${aspect} está en ${pctText}% (nivel ${info.code}) y requiere ${assistantFmt(info.gap_to_next ?? 0)} puntos para avanzar al siguiente nivel.`
      : `El aspecto ${aspect} está en ${pctText}% (nivel ${info.code}) y conviene sostener las prácticas actuales.`

  return {
    source: 'reglas',
    evaluation_id: evaluation.id,
    aspect,
    current_pct: currentPct,
    maturity_code: info.code || '',
    rationale: 'Sugerencia generada a partir de la brecha del aspecto y el catálogo de recomendaciones.',
    draft: {
      title: `Fortalecer ${aspect}`,
      action: recommendation,
      why,
      where: `Proceso relacionado con ${aspect}`,
      how: recommendation,
      how_much: 'Por definir',
      responsible: 'Líder del proceso',
      progress: 0,
      due_date: toLocalDateString(daysOffset(30)),
    },
  }
}

function assistantRiskLevel(risk: GuestRisk): string | null {
  if (risk.probability !== null && risk.probability !== undefined && risk.impact !== null && risk.impact !== undefined) {
    const score = Number(risk.probability) * Number(risk.impact)
    if (!Number.isNaN(score)) {
      if (score >= 16) return 'critico'
      if (score >= 9) return 'alto'
      if (score >= 5) return 'medio'
      return 'bajo'
    }
  }
  return typeof risk.risk_level === 'string' ? risk.risk_level.trim().toLowerCase() : null
}

export function buildAssistantSummary(evaluation: GuestEvaluation): AssistantSummary {
  const { paBreakdown, poBreakdown, maturity } = assistantBreakdowns(evaluation)
  const pcts = { ...paBreakdown, ...poBreakdown }
  const ordered = assistantOrderedAspects(paBreakdown, poBreakdown)
  const standards = computeStandards(evaluation)

  const generalPct = round1(Number(evaluation.general_pct || 0))
  const openNonconformities = guestState.nonconformities.filter(
    (nc) => String(nc.status || '').trim().toLowerCase() !== 'cerrada'
  ).length
  const highOpenRisks = guestState.risks.filter((risk) => {
    if (String(risk.type || 'riesgo').trim().toLowerCase() !== 'riesgo') return false
    const level = assistantRiskLevel(risk)
    if (level !== 'critico' && level !== 'alto') return false
    const status = String(risk.status || '').trim().toLowerCase()
    return status === 'abierto' || status === 'en_tratamiento'
  }).length
  const completedStatuses = ['completada', 'completado', 'completed', 'done']
  const pendingActions = guestState.actionPlans.filter(
    (plan) => !completedStatuses.includes(String(plan.status || '').trim().toLowerCase())
  ).length
  const currentDocuments = guestState.documents.filter(
    (doc) => String(doc.status || '').trim().toLowerCase() === 'vigente'
  ).length
  const overallCompliance = round1(Number(standards.overall_pct || 0))

  const metrics = {
    general_pct: generalPct,
    maturity_code: maturity.overall.code || '',
    maturity_label: maturity.overall.label,
    overall_compliance: overallCompliance,
    open_nonconformities: openNonconformities,
    high_open_risks: highOpenRisks,
    pending_actions: pendingActions,
    current_documents: currentDocuments,
  }

  const summary =
    `La evaluación alcanza ${assistantFmt(generalPct)}% (nivel ${metrics.maturity_code} ${metrics.maturity_label}) ` +
    `y el cumplimiento ISO referencial es ${assistantFmt(overallCompliance)}%. Hay ${openNonconformities} no conformidades abiertas, ` +
    `${highOpenRisks} riesgos altos o críticos abiertos y ${pendingActions} planes de acción pendientes.`

  let highlights: string[] = []
  let priorities: string[] = []
  if (ordered.length > 0) {
    const best = ordered.reduce((selected, name) => (pcts[name] > pcts[selected] ? name : selected), ordered[0])
    const worst = ordered.reduce((selected, name) => (pcts[name] < pcts[selected] ? name : selected), ordered[0])
    highlights = [
      `Fortaleza principal: ${best} (${assistantFmt(pcts[best])}%).`,
      `Mayor brecha: ${worst} (${assistantFmt(pcts[worst])}%).`,
    ]
    priorities = ordered
      .map((name, idx) => ({ name, idx, pct: pcts[name] }))
      .filter((item) => item.pct < 60)
      .sort((a, b) => a.pct - b.pct || a.idx - b.idx)
      .slice(0, 3)
      .map((item) => assistantRecommendationFor(item.name))
  }

  return {
    source: 'reglas',
    evaluation_id: evaluation.id,
    summary,
    highlights,
    priorities,
    metrics,
  }
}

export function buildAssistantRootCause(title: string): AssistantRootCause {
  const trimmed = title.trim()
  return {
    source: 'reglas',
    method: '5_porques',
    five_whys: [
      '¿Qué ocurrió y dónde se detectó?',
      '¿Por qué se produjo esa situación?',
      '¿Por qué no se detectó a tiempo?',
      '¿Por qué el control existente no lo evitó?',
      '¿Qué práctica o estándar falta y debe definirse?',
    ],
    root_cause_guess: 'Falta de estandarización del proceso y control insuficiente de registros.',
    ishikawa_category: 'metodo',
    corrective_action: `Estandarizar y documentar el control relacionado con: ${trimmed}.`,
    preventive_action: 'Definir un control preventivo y verificar su eficacia en la próxima revisión.',
  }
}

export function parseDueDateMs(value: string | null | undefined): number | null {
  if (!value) return null
  const date = parseLocalDate(value)
  if (Number.isNaN(date.getTime())) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setHours(23, 59, 59, 999)
  }
  return date.getTime()
}
