/**
 * Centralized shared TypeScript types for GPP frontend.
 * All shared types should be imported from this file.
 */

// User types
export interface User {
  id: string
  email: string
  full_name?: string
  role: Role
  establishment_name?: string
}

export type Role = 'owner' | 'admin' | 'editor' | 'viewer'

// Maturity model types (S1)
export interface MaturitySummary {
  pct: number
  level: number
  code?: string
  label: string
  description?: string
  next_level: number | null
  next_label: string | null
  gap_to_next: number | null
  next_action: string | null
}

export interface Maturity {
  overall: MaturitySummary
  by_aspect: Record<string, MaturitySummary>
}

// Evaluation types
export interface Evaluation {
  id: string
  user_id: string
  fecha: string
  general_pct: number
  pa_pct: number
  po_pct: number
  evaluaciones_pa: Record<string, Record<string, number>>
  evaluaciones_po: Record<string, Record<string, number>>
  pa_breakdown?: Record<string, number>
  po_breakdown?: Record<string, number>
  maturity?: Maturity
  owner_id?: string
  establishment_name?: string
  site_id?: string | null
  public_link_id?: string | null
  respondent_name?: string | null
  action_plans?: ActionPlan[]
}

// Sites / units (Roadmap Phase 3B S1)
export type SiteStatus = 'activa' | 'inactiva'

export interface Site {
  id: string
  owner_id?: string
  name: string
  code?: string | null
  address?: string | null
  responsible?: string | null
  status: SiteStatus
  created_at?: string
  updated_at?: string
}

export interface SiteInput {
  name: string
  code?: string | null
  address?: string | null
  responsible?: string | null
  status?: SiteStatus
}

// Public self-assessment links (Roadmap Phase 3B S3)
export type PublicLinkStatus = 'activa' | 'revocada'

export interface PublicLink {
  id: string
  owner_id?: string
  token: string
  label: string
  site_id?: string | null
  status: PublicLinkStatus
  expires_at?: string | null
  submissions_count: number
  created_at?: string
  updated_at?: string
}

export interface PublicLinkInput {
  label: string
  site_id?: string | null
  expires_at?: string | null
  status?: PublicLinkStatus
}

export interface PublicLinkAspect {
  aspect: string
  category: 'PA' | 'PO'
  question: string
}

export interface PublicLinkInfo {
  label: string
  establishment_name?: string | null
  site_name?: string | null
  aspects: PublicLinkAspect[]
}

export interface PublicSubmitPayload {
  respondent_name?: string | null
  scores: Record<string, number>
}

export interface PublicSubmitResult {
  evaluation_id: string
  general_pct: number
  pa_pct: number
  po_pct: number
  maturity_code: string
  maturity_label: string
}

// Action Plan types
export interface ActionPlan {
  id: string
  evaluation_id: string
  element: string
  action: string
  responsible?: string
  due_date?: string | null
  status: ActionPlanStatus
  priority?: string
  why?: string | null
  where?: string | null
  how?: string | null
  how_much?: string | null
  progress?: number | null
  evidence_url?: string | null
  start_date?: string | null
  reminder_sent?: boolean
  owner_id?: string
  created_at?: string
  updated_at?: string
}

export type ActionPlanStatus = 'pendiente' | 'en_progreso' | 'completada'

// Process map types (S2)
export type ProcessCategory = 'PA' | 'PO'
export type ProcessCriticality = 'alta' | 'media' | 'baja'

export interface ProcessRecord {
  id: string
  owner_id?: string
  name: string
  description?: string | null
  category: ProcessCategory
  aspect: string | null
  responsible?: string | null
  inputs?: string | null
  outputs?: string | null
  interactions?: string | null
  criticality: ProcessCriticality
  created_at?: string
  updated_at?: string
}

export type ProcessInput = Omit<ProcessRecord, 'id' | 'owner_id' | 'created_at' | 'updated_at'>

// ISO 9001 referential compliance types (S5)
export type StandardStatus = 'Cumple' | 'Parcial' | 'Brecha'

export interface StandardAspect {
  aspect: string
  pct: number
  category: ProcessCategory
}

export interface StandardChapter {
  code: string
  title: string
  description: string
  compliance_pct: number
  status: StandardStatus
  aspects: StandardAspect[]
}

export interface StandardsResponse {
  framework: string
  overall_pct: number
  chapters: StandardChapter[]
}

// Template types
export interface Template {
  id: string
  name: string
  description?: string
  pa_config: TemplateConfig
  po_config: TemplateConfig
  is_public: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface TemplateConfig {
  selected_aspects: string[]
  questions: Record<string, Record<string, number>>
}

// Benchmark types
export interface Benchmark {
  id: string
  sector: string
  category: 'PA' | 'PO'
  aspect: string
  avg_score: number
  sample_size: number
  source: string
}

// Schedule types
export interface EvaluationSchedule {
  id: string
  name: string
  frequency: 'monthly' | 'quarterly' | 'biannual' | 'annual'
  next_due: string
  reminder_days_before: number
  active: boolean
  created_by: string
  created_at: string
}

// Notification types
export interface NotificationPreferences {
  action_plan_reminders: boolean
  weekly_summary: boolean
  marketing: boolean
}

// Branding types
export interface BrandingSettings {
  logo_url: string | null
  primary_color: string
  footer_text?: string
}

// Auth types
export interface AuthSession {
  access_token: string
  refresh_token: string
  user: User
}

// Risks & Opportunities types (S1)
export type RiskType = 'riesgo' | 'oportunidad'
export type RiskStatus = 'abierto' | 'en_tratamiento' | 'mitigado' | 'cerrado'
export type RiskLevel = 'critico' | 'alto' | 'medio' | 'bajo'

export interface RiskRecord {
  id: string
  owner_id?: string
  title: string
  description?: string | null
  type: RiskType
  category?: string | null
  process_id?: string | null
  probability: number
  impact: number
  mitigation?: string | null
  residual_probability?: number | null
  residual_impact?: number | null
  responsible?: string | null
  due_date?: string | null
  status: RiskStatus
  inherent_score: number
  risk_level: RiskLevel
  residual_score: number | null
  residual_level: RiskLevel | null
  created_at?: string
  updated_at?: string
}

export type RiskInput = Omit<
  RiskRecord,
  'id' | 'owner_id' | 'created_at' | 'updated_at' | 'inherent_score' | 'risk_level' | 'residual_score' | 'residual_level'
>

// Nonconformities & CAPA types (S2)
export type NonconformitySource = 'auditoria' | 'queja' | 'autoevaluacion' | 'indicador' | 'proveedor' | 'otro'
export type NonconformitySeverity = 'alta' | 'media' | 'baja'
export type NonconformityStatus = 'abierta' | 'en_analisis' | 'en_accion' | 'cerrada'
export type RootCauseMethod = '5_porques' | 'ishikawa' | 'otro'
export type IshikawaCategory = 'mano_de_obra' | 'metodo' | 'maquina' | 'material' | 'medicion' | 'medio_ambiente'

export interface NonconformityRecord {
  id: string
  owner_id?: string
  title: string
  description?: string | null
  source: NonconformitySource
  severity: NonconformitySeverity
  status: NonconformityStatus
  process_id?: string | null
  audit_id?: string | null
  root_cause_method?: RootCauseMethod | null
  root_cause?: string | null
  five_whys: string[]
  ishikawa_category?: IshikawaCategory | null
  corrective_action?: string | null
  preventive_action?: string | null
  responsible?: string | null
  due_date?: string | null
  verification_date?: string | null
  effectiveness_check?: string | null
  closed_at?: string | null
  created_at?: string
  updated_at?: string
}

export type NonconformityInput = Omit<
  NonconformityRecord,
  'id' | 'owner_id' | 'closed_at' | 'created_at' | 'updated_at'
>

// Internal audits types (S3)
export type AuditStatus = 'planificada' | 'en_curso' | 'completada'

export interface AuditRecord {
  id: string
  owner_id?: string
  title: string
  scope?: string | null
  criteria?: string | null
  auditor?: string | null
  auditee?: string | null
  planned_date?: string | null
  status: AuditStatus
  conclusion?: string | null
  created_at?: string
  updated_at?: string
}

export type AuditInput = Omit<AuditRecord, 'id' | 'owner_id' | 'created_at' | 'updated_at'>

export type AuditFindingType = 'conformidad' | 'no_conformidad' | 'observacion' | 'oportunidad'
export type AuditFindingSeverity = 'alta' | 'media' | 'baja'
export type AuditFindingStatus = 'abierto' | 'en_tratamiento' | 'cerrado'

export interface AuditFindingRecord {
  id: string
  owner_id?: string
  audit_id: string
  aspect?: string | null
  finding_type: AuditFindingType
  severity: AuditFindingSeverity
  description: string
  evidence?: string | null
  status: AuditFindingStatus
  nonconformity_id?: string | null
  created_at?: string
  updated_at?: string
}

export type AuditFindingInput = Omit<
  AuditFindingRecord,
  'id' | 'owner_id' | 'audit_id' | 'created_at' | 'updated_at'
>

// Document control types (S4)
export type DocumentType = 'procedimiento' | 'politica' | 'formato' | 'registro' | 'instructivo'
export type DocumentStatus = 'borrador' | 'en_revision' | 'vigente' | 'obsoleto'

export interface DocumentRecord {
  id: string
  owner_id?: string
  code: string
  title: string
  doc_type: DocumentType
  aspect?: string | null
  process_id?: string | null
  version: string
  status: DocumentStatus
  description?: string | null
  content?: string | null
  file_url?: string | null
  approved_by?: string | null
  approved_at?: string | null
  review_date?: string | null
  created_at?: string
  updated_at?: string
  acknowledgments_count?: number
}

export type DocumentInput = Omit<
  DocumentRecord,
  'id' | 'owner_id' | 'approved_at' | 'created_at' | 'updated_at' | 'acknowledgments_count'
>

// Document acknowledgments (acuses de lectura) — Roadmap Phase 3 (S2)
export interface DocumentAcknowledgment {
  id: string
  owner_id?: string
  document_id: string
  reader_name: string
  reader_email?: string | null
  notes?: string | null
  acknowledged_at: string
}

export interface DocumentAcknowledgmentInput {
  reader_name: string
  reader_email?: string | null
  notes?: string | null
}

// Training & competence (S1) — Roadmap Phase 3
export type TrainingModality = 'presencial' | 'virtual' | 'mixta'
export type TrainingStatus = 'planificado' | 'en_curso' | 'completado' | 'cancelado'

export interface TrainingRecord {
  id: string
  owner_id?: string
  course_name: string
  participant_name: string
  role?: string | null
  category?: string | null
  modality: TrainingModality
  provider?: string | null
  planned_date?: string | null
  completion_date?: string | null
  hours: number
  status: TrainingStatus
  score?: number | null
  certificate_url?: string | null
  observations?: string | null
  created_at?: string
  updated_at?: string
}

export type TrainingInput = Omit<TrainingRecord, 'id' | 'owner_id' | 'created_at' | 'updated_at'>

// File uploads (Roadmap Phase 3C S1)
export interface UploadResponse {
  path: string
  url: string
  bucket: string
  filename: string
  content_type: string
  size: number
  expires_in?: number
}

export interface SignedUrlResponse {
  path: string
  url: string
  bucket: string
  expires_in: number
}

// Improvement assistant (S3) — deterministic rules or optional LLM, human-review suggestions
export type AssistantSource = 'reglas' | 'llm'

export interface AssistantActionPlanDraft {
  source: AssistantSource
  evaluation_id: string
  aspect: string
  current_pct: number
  maturity_code: string
  rationale: string
  draft: {
    title: string
    action: string
    why: string
    where: string
    how: string
    how_much: string
    responsible: string
    progress: number
    due_date: string
  }
}

export interface AssistantSummaryMetrics {
  general_pct: number
  maturity_code: string
  maturity_label: string
  overall_compliance: number
  open_nonconformities: number
  high_open_risks: number
  pending_actions: number
  current_documents: number
}

export interface AssistantSummary {
  source: AssistantSource
  evaluation_id: string
  summary: string
  highlights: string[]
  priorities: string[]
  metrics: AssistantSummaryMetrics
}

export interface AssistantRootCause {
  source: AssistantSource
  method: '5_porques'
  five_whys: string[]
  root_cause_guess: string
  ishikawa_category: IshikawaCategory
  corrective_action: string
  preventive_action: string
}

// Suppliers types (S5)
export type SupplierStatus = 'homologado' | 'en_evaluacion' | 'rechazado' | 'suspendido'

export interface SupplierRecord {
  id: string
  owner_id?: string
  name: string
  category?: string | null
  contact?: string | null
  quality_score: number
  delivery_score: number
  price_score: number
  compliance_score: number
  status: SupplierStatus
  evaluation_date?: string | null
  next_evaluation_date?: string | null
  observations?: string | null
  overall_score: number
  performance_pct: number
  created_at?: string
  updated_at?: string
}

export type SupplierInput = Omit<
  SupplierRecord,
  'id' | 'owner_id' | 'created_at' | 'updated_at' | 'overall_score' | 'performance_pct'
>

// Invitations & team roles (Roadmap Phase 3E S1)
export type InvitationRole = 'admin' | 'editor' | 'viewer'
export type InvitationStatus = 'pendiente' | 'aceptada' | 'revocada'

export interface Invitation {
  id: string
  owner_id?: string
  email: string
  role: InvitationRole
  token: string
  status: InvitationStatus
  expires_at?: string | null
  accepted_at?: string | null
  created_at?: string
  is_expired: boolean
}

export interface InvitationInput {
  email: string
  role?: InvitationRole
  expires_at?: string | null
}

export interface PublicInvitationInfo {
  email: string
  role: InvitationRole
  status: InvitationStatus
  expires_at?: string | null
  valid: boolean
}

export interface InvitationAcceptResponse {
  message: string
  role: InvitationRole
}

// Personal API tokens (Roadmap Phase 3D S1)
export interface ApiToken {
  id: string
  owner_id?: string
  name: string
  token_prefix: string
  last_used_at?: string | null
  revoked_at?: string | null
  created_at?: string
  is_active: boolean
}

export interface ApiTokenCreated extends ApiToken {
  token: string
}

// Webhooks (Roadmap Phase 3D S2)
export const SUPPORTED_WEBHOOK_EVENTS = [
  'evaluation.created',
  'action_plan.created',
  'action_plan.updated',
  'nonconformity.created',
  'nonconformity.updated',
  'document.approved',
] as const

export type WebhookEvent = (typeof SUPPORTED_WEBHOOK_EVENTS)[number]

export interface Webhook {
  id: string
  owner_id?: string
  name: string
  url: string
  secret: string
  events: WebhookEvent[]
  active: boolean
  created_at?: string
  updated_at?: string
  deliveries_count: number
}

export interface WebhookInput {
  name: string
  url: string
  events: WebhookEvent[]
  active?: boolean
}

export interface WebhookDelivery {
  id: string
  owner_id?: string
  webhook_id: string
  event: string
  payload: Record<string, unknown>
  status_code: number | null
  success: boolean
  error: string | null
  created_at?: string
}

export type WebhookTestResponse = WebhookDelivery

// API Response types
export interface ApiError {
  error: string
  message: string
  status_code?: number
}