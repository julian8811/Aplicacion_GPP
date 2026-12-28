import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import {
  GUEST_USER_ID,
  MATRIZ_PA,
  MATRIZ_PO,
  assistantAspectOptions,
  buildAssistantActionPlanDraft,
  buildAssistantRootCause,
  buildAssistantSummary,
  clone,
  computeBreakdown,
  computeMaturity,
  computeRecommendations,
  computeResultSummary,
  computeStandards,
  enrichEvaluation,
  guestId,
  guestState,
  parseDueDateMs,
  resolveAssistantEvaluation,
  round1 as pythonRound1,
  computeRiskComputed,
  computeSupplierComputed,
  type GuestActionPlan,
  type GuestApiToken,
  type GuestAudit,
  type GuestAuditFinding,
  type GuestDocument,
  type GuestDocumentAcknowledgment,
  type GuestEvaluation,
  type GuestInvitation,
  type GuestNonconformity,
  type GuestNotificationPreferences,
  type GuestProcess,
  type GuestPublicLink,
  type GuestQuestion,
  type GuestRatingValues,
  type GuestRisk,
  type GuestSchedule,
  type GuestSite,
  type GuestSupplier,
  type GuestTemplate,
  type GuestTrainingRecord,
  type GuestWebhook,
  type GuestWebhookDelivery,
} from './guestData'
import { parseLocalDate, toLocalDateString } from './utils'

function ok(config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse {
  return {
    data,
    status,
    statusText: 'OK',
    headers: {},
    config,
    request: {},
  }
}

function fail(config: InternalAxiosRequestConfig, status: number, detail: string): Promise<never> {
  const response: AxiosResponse = {
    data: { detail },
    status,
    statusText: 'Error',
    headers: {},
    config,
    request: {},
  }
  const error = Object.assign(new Error(detail), {
    isAxiosError: true,
    response,
    config,
    toJSON: () => ({ message: detail, status }),
  })
  return Promise.reject(error)
}

function parseRequest(config: InternalAxiosRequestConfig) {
  const rawUrl = config.url || '/'
  const url = new URL(rawUrl, 'http://guest.local')
  let path = url.pathname.replace(/\/+$/, '')
  if (!path) path = '/'
  if (path.startsWith('/api/')) path = path.slice(4)
  else if (path === '/api') path = '/'

  const query: Record<string, unknown> = {}
  url.searchParams.forEach((value, key) => {
    query[key] = value
  })
  if (config.params && typeof config.params === 'object') {
    for (const [key, value] of Object.entries(config.params as Record<string, unknown>)) {
      if (value !== undefined && value !== null) {
        query[key] = value
      }
    }
  }

  const segments = path
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })

  const method = (config.method || 'get').toLowerCase()
  const body = parseBody(config)

  return { path, method, query, segments, body }
}

function parseBody(config: InternalAxiosRequestConfig): Record<string, any> {
  const data = config.data
  if (!data) return {}
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  if (typeof data === 'object') return data as Record<string, any>
  return {}
}

function isTruthyParam(value: unknown): boolean {
  return value === true || value === 'true' || value === '1'
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function isValidProgress(value: unknown): value is number {
  if (typeof value === 'string' && value.trim() === '') return false
  const numeric = Number(value)
  return Number.isInteger(numeric) && numeric >= 0 && numeric <= 100
}

function nextDueForFrequency(currentIso: string, frequency: GuestSchedule['frequency']): string {
  const date = new Date(currentIso)
  const base = Number.isNaN(date.getTime()) ? new Date() : date
  const days: Record<GuestSchedule['frequency'], number> = {
    monthly: 30,
    quarterly: 90,
    biannual: 180,
    annual: 365,
  }
  base.setDate(base.getDate() + (days[frequency] ?? 30))
  return base.toISOString()
}

function evaluationById(id: string): GuestEvaluation | undefined {
  return guestState.evaluations.find((evaluation) => evaluation.id === id)
}


// ── Roadmap Phase 2: guest parity handlers (S1–S6) ─────────────────────────

const RISK_TYPES = ['riesgo', 'oportunidad']
const RISK_STATUSES = ['abierto', 'en_tratamiento', 'mitigado', 'cerrado']
const NC_SOURCES = ['auditoria', 'queja', 'autoevaluacion', 'indicador', 'proveedor', 'otro']
const NC_SEVERITIES = ['alta', 'media', 'baja']
const NC_STATUSES = ['abierta', 'en_analisis', 'en_accion', 'cerrada']
const ROOT_CAUSE_METHODS = ['5_porques', 'ishikawa', 'otro']
const ISHIKAWA_CATEGORIES = ['mano_de_obra', 'metodo', 'maquina', 'material', 'medicion', 'medio_ambiente']
const AUDIT_STATUSES = ['planificada', 'en_curso', 'completada']
const FINDING_TYPES = ['conformidad', 'no_conformidad', 'observacion', 'oportunidad']
const FINDING_STATUSES = ['abierto', 'en_tratamiento', 'cerrado']
const DOC_TYPES = ['procedimiento', 'politica', 'formato', 'registro', 'instructivo']
const DOC_STATUSES = ['borrador', 'en_revision', 'vigente', 'obsoleto']
const SUPPLIER_STATUSES = ['homologado', 'en_evaluacion', 'rechazado', 'suspendido']
const TRAINING_MODALITIES = ['presencial', 'virtual', 'mixta']
const TRAINING_STATUSES = ['planificado', 'en_curso', 'completado', 'cancelado']
const SITE_STATUSES = ['activa', 'inactiva']
const LINK_STATUSES = ['activa', 'revocada']
const INVITATION_ROLES = ['admin', 'editor', 'viewer']
const INVITATION_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const WEBHOOK_EVENTS = [
  'evaluation.created',
  'action_plan.created',
  'action_plan.updated',
  'nonconformity.created',
  'nonconformity.updated',
  'document.approved',
]

function hasOwn(body: Record<string, any>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

function asInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value)
  return null
}

function inEnum(value: unknown, allowed: string[]): boolean {
  return typeof value === 'string' && allowed.includes(value)
}

interface FieldRule {
  key: string
  nullableOnCreate?: boolean
  nullableOnUpdate?: boolean
  enumValues?: string[]
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false; detail: string }

function validateCreateFields(
  body: Record<string, any>,
  rules: FieldRule[]
): ValidationResult<Record<string, any>> {
  const result: Record<string, any> = {}
  for (const rule of rules) {
    const present = hasOwn(body, rule.key)
    if (!present) continue
    const value = body[rule.key]
    if (value === null) {
      if (rule.nullableOnCreate) {
        result[rule.key] = null
        continue
      }
      return { ok: false, detail: `${rule.key} cannot be null` }
    }
    if (rule.enumValues && !inEnum(value, rule.enumValues)) {
      return { ok: false, detail: `${rule.key} has an invalid value` }
    }
    result[rule.key] = value
  }
  return { ok: true, value: result }
}

function validateUpdateFields(
  body: Record<string, any>,
  rules: FieldRule[]
): ValidationResult<Record<string, any>> {
  const result: Record<string, any> = {}
  for (const rule of rules) {
    if (!hasOwn(body, rule.key)) continue
    const value = body[rule.key]
    if (value === null) {
      if (rule.nullableOnUpdate) {
        result[rule.key] = null
        continue
      }
      return { ok: false, detail: `${rule.key} cannot be null` }
    }
    if (rule.enumValues && !inEnum(value, rule.enumValues)) {
      return { ok: false, detail: `${rule.key} has an invalid value` }
    }
    result[rule.key] = value
  }
  return { ok: true, value: result }
}

function requireNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function requireIntRange(value: unknown, min: number, max: number): number | null {
  const parsed = asInt(value)
  if (parsed === null || parsed < min || parsed > max) return null
  return parsed
}

function processExists(id: unknown): boolean {
  return typeof id === 'string' && guestState.processes.some((process) => process.id === id)
}

function auditExists(id: unknown): boolean {
  return typeof id === 'string' && guestState.audits.some((audit) => audit.id === id)
}

function nonconformityExists(id: unknown): boolean {
  return typeof id === 'string' && guestState.nonconformities.some((nc) => nc.id === id)
}

function siteExists(id: unknown): boolean {
  return typeof id === 'string' && guestState.sites.some((site) => site.id === id)
}

function publicLinkSubmissionsCount(linkId: string): number {
  return guestState.evaluations.filter((evaluation) => evaluation.public_link_id === linkId).length
}

function withPublicLinkOutput(link: GuestPublicLink) {
  return { ...clone(link), submissions_count: publicLinkSubmissionsCount(link.id) }
}

function generatePublicToken(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '')
  }
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}

function activePublicLinkByToken(token: string): GuestPublicLink | null {
  const link = guestState.publicLinks.find((item) => item.token === token)
  if (!link) return null
  if (link.status !== 'activa') return null
  if (link.expires_at && link.expires_at < toLocalDateString()) return null
  return link
}

function siteNameFor(link: GuestPublicLink): string | null {
  if (!link.site_id) return null
  const site = guestState.sites.find((item) => item.id === link.site_id)
  return site ? site.name : null
}

function firstQuestionFor(matrix: typeof MATRIZ_PA, aspect: string): GuestQuestion {
  const categories = matrix[aspect]
  const firstCategory = Object.values(categories)[0]
  return firstCategory[0]
}

function withRiskOutput(risk: GuestRisk): GuestRisk {
  return { ...clone(risk), ...computeRiskComputed(risk) }
}

function withSupplierOutput(supplier: GuestSupplier): GuestSupplier {
  return { ...clone(supplier), ...computeSupplierComputed(supplier) }
}

function handleRisks(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'type', nullableOnCreate: true, enumValues: RISK_TYPES },
    { key: 'status', nullableOnCreate: true, enumValues: RISK_STATUSES },
    { key: 'description', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'category', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'mitigation', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'responsible', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'due_date', nullableOnCreate: true, nullableOnUpdate: true },
  ]
  const nullableProcessRule: FieldRule = { key: 'process_id', nullableOnCreate: true, nullableOnUpdate: true }

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.risks].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, list.map(withRiskOutput))
    }
    if (method === 'post') {
      const title = requireNonEmptyString(hasOwn(body, 'title') ? body.title : undefined)
      if (!title) {
        return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
      }
      const checked = validateCreateFields(body, [...rules, nullableProcessRule])
      if (!checked.ok) return fail(config, 422, checked.detail)

      let probability = 3
      if (hasOwn(body, 'probability') && body.probability !== null) {
        const parsed = requireIntRange(body.probability, 1, 5)
        if (parsed === null) return fail(config, 422, 'La probabilidad debe estar entre 1 y 5')
        probability = parsed
      }
      let impact = 3
      if (hasOwn(body, 'impact') && body.impact !== null) {
        const parsed = requireIntRange(body.impact, 1, 5)
        if (parsed === null) return fail(config, 422, 'El impacto debe estar entre 1 y 5')
        impact = parsed
      }
      let residualProbability: number | null = null
      if (hasOwn(body, 'residual_probability') && body.residual_probability !== null) {
        const parsed = requireIntRange(body.residual_probability, 1, 5)
        if (parsed === null) return fail(config, 422, 'La probabilidad residual debe estar entre 1 y 5')
        residualProbability = parsed
      }
      let residualImpact: number | null = null
      if (hasOwn(body, 'residual_impact') && body.residual_impact !== null) {
        const parsed = requireIntRange(body.residual_impact, 1, 5)
        if (parsed === null) return fail(config, 422, 'El impacto residual debe estar entre 1 y 5')
        residualImpact = parsed
      }
      if (checked.value.process_id !== undefined && checked.value.process_id !== null) {
        if (!processExists(checked.value.process_id)) return fail(config, 404, 'Process not found')
      }
      const nowIso = new Date().toISOString()
      const base: Omit<GuestRisk, 'inherent_score' | 'risk_level' | 'residual_score' | 'residual_level'> = {
        id: guestId('risk'),
        owner_id: GUEST_USER_ID,
        title,
        description: checked.value.description ?? null,
        type: checked.value.type ?? 'riesgo',
        category: checked.value.category ?? null,
        process_id: checked.value.process_id ?? null,
        probability,
        impact,
        mitigation: checked.value.mitigation ?? null,
        residual_probability: residualProbability,
        residual_impact: residualImpact,
        responsible: checked.value.responsible ?? null,
        due_date: checked.value.due_date ?? null,
        status: checked.value.status ?? 'abierto',
        created_at: nowIso,
        updated_at: nowIso,
      }
      const risk: GuestRisk = { ...base, ...computeRiskComputed(base) }
      guestState.risks.unshift(risk)
      return ok(config, withRiskOutput(risk))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.risks.findIndex((risk) => risk.id === id)
    if (index === -1) return fail(config, 404, 'Risk not found')
    const current = guestState.risks[index]
    if (method === 'get') return ok(config, withRiskOutput(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, [...rules, nullableProcessRule])
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'title')) {
        const title = requireNonEmptyString(body.title)
        if (!title) return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
        updates.title = title
      }
      if (hasOwn(body, 'probability')) {
        if (body.probability === null) return fail(config, 422, 'probability cannot be null')
        const parsed = requireIntRange(body.probability, 1, 5)
        if (parsed === null) return fail(config, 422, 'La probabilidad debe estar entre 1 y 5')
        updates.probability = parsed
      }
      if (hasOwn(body, 'impact')) {
        if (body.impact === null) return fail(config, 422, 'impact cannot be null')
        const parsed = requireIntRange(body.impact, 1, 5)
        if (parsed === null) return fail(config, 422, 'El impacto debe estar entre 1 y 5')
        updates.impact = parsed
      }
      if (hasOwn(body, 'residual_probability') && body.residual_probability !== null) {
        const parsed = requireIntRange(body.residual_probability, 1, 5)
        if (parsed === null) return fail(config, 422, 'La probabilidad residual debe estar entre 1 y 5')
        updates.residual_probability = parsed
      }
      if (hasOwn(body, 'residual_impact') && body.residual_impact !== null) {
        const parsed = requireIntRange(body.residual_impact, 1, 5)
        if (parsed === null) return fail(config, 422, 'El impacto residual debe estar entre 1 y 5')
        updates.residual_impact = parsed
      }
      if (hasOwn(body, 'residual_probability') && body.residual_probability === null) {
        updates.residual_probability = null
      }
      if (hasOwn(body, 'residual_impact') && body.residual_impact === null) {
        updates.residual_impact = null
      }
      if (updates.process_id !== undefined && updates.process_id !== null) {
        if (!processExists(updates.process_id)) return fail(config, 404, 'Process not found')
      }
      Object.assign(current, updates)
      Object.assign(current, computeRiskComputed(current))
      current.updated_at = new Date().toISOString()
      return ok(config, withRiskOutput(current))
    }
    if (method === 'delete') {
      guestState.risks.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handleNonconformities(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'source', nullableOnCreate: true, enumValues: NC_SOURCES },
    { key: 'severity', nullableOnCreate: true, enumValues: NC_SEVERITIES },
    { key: 'status', nullableOnCreate: true, enumValues: NC_STATUSES },
    { key: 'description', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'process_id', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'audit_id', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'root_cause_method', nullableOnCreate: true, nullableOnUpdate: true, enumValues: ROOT_CAUSE_METHODS },
    { key: 'root_cause', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'ishikawa_category', nullableOnCreate: true, nullableOnUpdate: true, enumValues: ISHIKAWA_CATEGORIES },
    { key: 'corrective_action', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'preventive_action', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'responsible', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'due_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'verification_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'effectiveness_check', nullableOnCreate: true, nullableOnUpdate: true },
  ]

  const parseFiveWhys = (value: unknown): string[] | null => {
    if (value === null) return []
    if (!Array.isArray(value)) return null
    if (value.some((item) => typeof item !== 'string')) return null
    return value.map((item) => String(item))
  }

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.nonconformities].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, clone(list))
    }
    if (method === 'post') {
      const title = requireNonEmptyString(hasOwn(body, 'title') ? body.title : undefined)
      if (!title) {
        return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
      }
      const checked = validateCreateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      let fiveWhys: string[] = []
      if (hasOwn(body, 'five_whys')) {
        const parsed = parseFiveWhys(body.five_whys)
        if (parsed === null) return fail(config, 422, 'five_whys debe ser una lista de textos')
        fiveWhys = parsed
      }
      if (checked.value.process_id !== undefined && checked.value.process_id !== null) {
        if (!processExists(checked.value.process_id)) return fail(config, 404, 'Process not found')
      }
      if (checked.value.audit_id !== undefined && checked.value.audit_id !== null) {
        if (!auditExists(checked.value.audit_id)) return fail(config, 404, 'Audit not found')
      }
      const nowIso = new Date().toISOString()
      const status = checked.value.status ?? 'abierta'
      const record: GuestNonconformity = {
        id: guestId('nc'),
        owner_id: GUEST_USER_ID,
        title,
        description: checked.value.description ?? null,
        source: checked.value.source ?? 'otro',
        severity: checked.value.severity ?? 'media',
        status,
        process_id: checked.value.process_id ?? null,
        audit_id: checked.value.audit_id ?? null,
        root_cause_method: checked.value.root_cause_method ?? null,
        root_cause: checked.value.root_cause ?? null,
        five_whys: fiveWhys,
        ishikawa_category: checked.value.ishikawa_category ?? null,
        corrective_action: checked.value.corrective_action ?? null,
        preventive_action: checked.value.preventive_action ?? null,
        responsible: checked.value.responsible ?? null,
        due_date: checked.value.due_date ?? null,
        verification_date: checked.value.verification_date ?? null,
        effectiveness_check: checked.value.effectiveness_check ?? null,
        closed_at: status === 'cerrada' ? nowIso : null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.nonconformities.unshift(record)
      dispatchGuestEvent('nonconformity.created', {
        nonconformity_id: record.id,
        title: record.title ?? null,
        status: record.status ?? null,
        severity: record.severity ?? null,
        source: record.source ?? null,
        closed_at: record.closed_at ?? null,
      })
      return ok(config, clone(record))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.nonconformities.findIndex((nc) => nc.id === id)
    if (index === -1) return fail(config, 404, 'Nonconformity not found')
    const current = guestState.nonconformities[index]
    if (method === 'get') return ok(config, clone(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'title')) {
        const title = requireNonEmptyString(body.title)
        if (!title) return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
        updates.title = title
      }
      if (hasOwn(body, 'five_whys')) {
        const parsed = parseFiveWhys(body.five_whys)
        if (parsed === null) return fail(config, 422, 'five_whys debe ser una lista de textos')
        updates.five_whys = parsed
      }
      if (updates.process_id !== undefined && updates.process_id !== null) {
        if (!processExists(updates.process_id)) return fail(config, 404, 'Process not found')
      }
      if (updates.audit_id !== undefined && updates.audit_id !== null) {
        if (!auditExists(updates.audit_id)) return fail(config, 404, 'Audit not found')
      }
      Object.assign(current, updates)
      if (hasOwn(body, 'status')) {
        if (current.status === 'cerrada') {
          current.closed_at = current.closed_at || new Date().toISOString()
        } else {
          current.closed_at = null
        }
      }
      current.updated_at = new Date().toISOString()
      dispatchGuestEvent('nonconformity.updated', {
        nonconformity_id: current.id,
        title: current.title ?? null,
        status: current.status ?? null,
        severity: current.severity ?? null,
        source: current.source ?? null,
        closed_at: current.closed_at ?? null,
      })
      return ok(config, clone(current))
    }
    if (method === 'delete') {
      for (const finding of guestState.auditFindings) {
        if (finding.nonconformity_id === id) finding.nonconformity_id = null
      }
      guestState.nonconformities.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function compareAudits(a: GuestAudit, b: GuestAudit): number {
  if (a.planned_date && b.planned_date) {
    const diff = parseLocalDate(b.planned_date).getTime() - parseLocalDate(a.planned_date).getTime()
    if (diff !== 0) return diff
  } else if (a.planned_date && !b.planned_date) {
    return 1
  } else if (!a.planned_date && b.planned_date) {
    return -1
  }
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
}

function handleAudits(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'status', nullableOnCreate: true, enumValues: AUDIT_STATUSES },
    { key: 'scope', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'criteria', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'auditor', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'auditee', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'planned_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'conclusion', nullableOnCreate: true, nullableOnUpdate: true },
  ]

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.audits].sort(compareAudits)
      return ok(config, clone(list))
    }
    if (method === 'post') {
      const title = requireNonEmptyString(hasOwn(body, 'title') ? body.title : undefined)
      if (!title) {
        return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
      }
      const checked = validateCreateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const nowIso = new Date().toISOString()
      const audit: GuestAudit = {
        id: guestId('audit'),
        owner_id: GUEST_USER_ID,
        title,
        scope: checked.value.scope ?? null,
        criteria: checked.value.criteria ?? null,
        auditor: checked.value.auditor ?? null,
        auditee: checked.value.auditee ?? null,
        planned_date: checked.value.planned_date ?? null,
        status: checked.value.status ?? 'planificada',
        conclusion: checked.value.conclusion ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.audits.unshift(audit)
      return ok(config, clone(audit))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const audit = guestState.audits.find((item) => item.id === id)
    if (!audit) return fail(config, 404, 'Audit not found')
    if (method === 'get') return ok(config, clone(audit))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'title')) {
        const title = requireNonEmptyString(body.title)
        if (!title) return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
        updates.title = title
      }
      Object.assign(audit, updates)
      audit.updated_at = new Date().toISOString()
      return ok(config, clone(audit))
    }
    if (method === 'delete') {
      for (const nc of guestState.nonconformities) {
        if (nc.audit_id === id) nc.audit_id = null
      }
      guestState.auditFindings = guestState.auditFindings.filter((finding) => finding.audit_id !== id)
      guestState.audits = guestState.audits.filter((item) => item.id !== id)
      return ok(config, { message: 'Deleted successfully' })
    }
  }

  if (segments.length === 3 && segments[2] === 'findings') {
    const auditId = segments[1]
    if (!auditExists(auditId)) return fail(config, 404, 'Audit not found')
    if (method === 'get') {
      const list = guestState.auditFindings
        .filter((finding) => finding.audit_id === auditId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      return ok(config, clone(list))
    }
    if (method === 'post') {
      const description = requireNonEmptyString(hasOwn(body, 'description') ? body.description : undefined)
      if (!description) {
        return fail(config, 422, body.description === null ? 'description cannot be null' : 'La descripción es obligatoria')
      }
      const checked = validateCreateFields(body, [
        { key: 'finding_type', nullableOnCreate: true, enumValues: FINDING_TYPES },
        { key: 'severity', nullableOnCreate: true, enumValues: NC_SEVERITIES },
        { key: 'status', nullableOnCreate: true, enumValues: FINDING_STATUSES },
        { key: 'aspect', nullableOnCreate: true },
        { key: 'evidence', nullableOnCreate: true },
        { key: 'nonconformity_id', nullableOnCreate: true },
      ])
      if (!checked.ok) return fail(config, 422, checked.detail)
      if (checked.value.nonconformity_id !== undefined && checked.value.nonconformity_id !== null) {
        if (!nonconformityExists(checked.value.nonconformity_id)) {
          return fail(config, 404, 'Nonconformity not found')
        }
      }
      const nowIso = new Date().toISOString()
      const finding: GuestAuditFinding = {
        id: guestId('finding'),
        owner_id: GUEST_USER_ID,
        audit_id: auditId,
        aspect: checked.value.aspect ?? null,
        finding_type: checked.value.finding_type ?? 'observacion',
        severity: checked.value.severity ?? 'media',
        description,
        evidence: checked.value.evidence ?? null,
        status: checked.value.status ?? 'abierto',
        nonconformity_id: checked.value.nonconformity_id ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.auditFindings.unshift(finding)
      return ok(config, clone(finding))
    }
  }
  return null
}

function handleAuditFindings(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments.length !== 2) return null
  const id = segments[1]
  const index = guestState.auditFindings.findIndex((finding) => finding.id === id)
  if (index === -1) return fail(config, 404, 'Audit finding not found')
  const current = guestState.auditFindings[index]
  if (method === 'get') return ok(config, clone(current))
  if (method === 'put' || method === 'patch') {
    const checked = validateUpdateFields(body, [
      { key: 'finding_type', enumValues: FINDING_TYPES },
      { key: 'severity', enumValues: NC_SEVERITIES },
      { key: 'status', enumValues: FINDING_STATUSES },
      { key: 'aspect', nullableOnUpdate: true },
      { key: 'evidence', nullableOnUpdate: true },
      { key: 'nonconformity_id', nullableOnUpdate: true },
    ])
    if (!checked.ok) return fail(config, 422, checked.detail)
    const updates = checked.value
    if (hasOwn(body, 'description')) {
      const description = requireNonEmptyString(body.description)
      if (!description) {
        return fail(config, 422, body.description === null ? 'description cannot be null' : 'La descripción es obligatoria')
      }
      updates.description = description
    }
    if (updates.nonconformity_id !== undefined && updates.nonconformity_id !== null) {
      if (!nonconformityExists(updates.nonconformity_id)) {
        return fail(config, 404, 'Nonconformity not found')
      }
    }
    Object.assign(current, updates)
    current.updated_at = new Date().toISOString()
    return ok(config, clone(current))
  }
  if (method === 'delete') {
    guestState.auditFindings.splice(index, 1)
    return ok(config, { message: 'Deleted successfully' })
  }
  return null
}

function compareDocuments(a: GuestDocument, b: GuestDocument): number {
  if (a.code !== b.code) return a.code < b.code ? -1 : 1
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
}

function obsoleteOtherVersions(ownerId: string, code: string, excludeId: string | null, nowIso: string): void {
  for (const doc of guestState.documents) {
    if (doc.owner_id === ownerId && doc.code === code && doc.id !== excludeId) {
      doc.status = 'obsoleto'
      doc.updated_at = nowIso
    }
  }
}

function documentAckCount(documentId: string): number {
  return guestState.documentAcknowledgments.filter((ack) => ack.document_id === documentId).length
}

function withDocumentOutput(document: GuestDocument): GuestDocument & { acknowledgments_count: number } {
  return { ...clone(document), acknowledgments_count: documentAckCount(document.id) }
}

function handleDocuments(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const baseRules: FieldRule[] = [
    { key: 'doc_type', enumValues: DOC_TYPES },
    { key: 'status', enumValues: DOC_STATUSES },
    { key: 'aspect', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'process_id', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'description', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'content', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'file_url', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'approved_by', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'review_date', nullableOnCreate: true, nullableOnUpdate: true },
  ]

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.documents].sort(compareDocuments)
      return ok(config, list.map(withDocumentOutput))
    }
    if (method === 'post') {
      const code = requireNonEmptyString(hasOwn(body, 'code') ? body.code : undefined)
      if (!code) return fail(config, 422, body.code === null ? 'code cannot be null' : 'El código es obligatorio')
      const title = requireNonEmptyString(hasOwn(body, 'title') ? body.title : undefined)
      if (!title) return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
      let version = '1.0'
      if (hasOwn(body, 'version')) {
        if (body.version === null) return fail(config, 422, 'version cannot be null')
        const parsed = requireNonEmptyString(body.version)
        if (!parsed) return fail(config, 422, 'La versión es obligatoria')
        version = parsed
      }
      const checked = validateCreateFields(body, baseRules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      if (checked.value.process_id !== undefined && checked.value.process_id !== null) {
        if (!processExists(checked.value.process_id)) return fail(config, 404, 'Process not found')
      }
      const nowIso = new Date().toISOString()
      const status: GuestDocument['status'] = checked.value.status ?? 'borrador'
      const document: GuestDocument = {
        id: guestId('document'),
        owner_id: GUEST_USER_ID,
        code,
        title,
        doc_type: checked.value.doc_type ?? 'procedimiento',
        aspect: checked.value.aspect ?? null,
        process_id: checked.value.process_id ?? null,
        version,
        status,
        description: checked.value.description ?? null,
        content: checked.value.content ?? null,
        file_url: checked.value.file_url ?? null,
        approved_by: checked.value.approved_by ?? null,
        approved_at: status === 'vigente' ? nowIso : null,
        review_date: checked.value.review_date ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      if (status === 'vigente') {
        obsoleteOtherVersions(document.owner_id, document.code, document.id, nowIso)
      }
      guestState.documents.unshift(document)
      if (status === 'vigente') {
        dispatchGuestEvent('document.approved', {
          document_id: document.id,
          code: document.code ?? null,
          title: document.title ?? null,
          version: document.version ?? null,
          status: document.status ?? null,
        })
      }
      return ok(config, withDocumentOutput(document))
    }
  }

  if (segments.length === 3 && segments[2] === 'acknowledgments') {
    const documentId = segments[1]
    if (!guestState.documents.some((doc) => doc.id === documentId)) {
      return fail(config, 404, 'Document not found')
    }
    if (method === 'get') {
      const list = guestState.documentAcknowledgments
        .filter((ack) => ack.document_id === documentId)
        .sort((a, b) => new Date(b.acknowledged_at).getTime() - new Date(a.acknowledged_at).getTime())
      return ok(config, clone(list))
    }
    if (method === 'post') {
      const readerName = requireNonEmptyString(hasOwn(body, 'reader_name') ? body.reader_name : undefined)
      if (!readerName) {
        return fail(
          config,
          422,
          body.reader_name === null ? 'reader_name cannot be null' : 'El nombre del lector es obligatorio'
        )
      }
      const checked = validateCreateFields(body, [
        { key: 'reader_email', nullableOnCreate: true },
        { key: 'notes', nullableOnCreate: true },
      ])
      if (!checked.ok) return fail(config, 422, checked.detail)
      const acknowledgment: GuestDocumentAcknowledgment = {
        id: guestId('ack'),
        owner_id: GUEST_USER_ID,
        document_id: documentId,
        reader_name: readerName,
        reader_email: checked.value.reader_email ?? null,
        notes: checked.value.notes ?? null,
        acknowledged_at: new Date().toISOString(),
      }
      guestState.documentAcknowledgments.unshift(acknowledgment)
      return ok(config, clone(acknowledgment))
    }
  }

  if (segments.length === 3 && segments[2] === 'new-version' && method === 'post') {
    const id = segments[1]
    const source = guestState.documents.find((doc) => doc.id === id)
    if (!source) return fail(config, 404, 'Document not found')
    const match = /^(\d+)\.(\d+)$/.exec(source.version)
    const nextVersion = match ? `${match[1]}.${Number(match[2]) + 1}` : `${source.version}.1`
    const nowIso = new Date().toISOString()
    const cloneDoc: GuestDocument = {
      id: guestId('document'),
      owner_id: source.owner_id,
      code: source.code,
      title: source.title,
      doc_type: source.doc_type,
      aspect: source.aspect,
      process_id: source.process_id,
      version: nextVersion,
      status: 'borrador',
      description: source.description,
      content: source.content,
      file_url: source.file_url,
      approved_by: null,
      approved_at: null,
      review_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    }
    source.status = 'obsoleto'
    source.updated_at = nowIso
    guestState.documents.unshift(cloneDoc)
    return ok(config, withDocumentOutput(cloneDoc))
  }

  if (segments.length === 2) {
    const id = segments[1]
    const document = guestState.documents.find((doc) => doc.id === id)
    if (!document) return fail(config, 404, 'Document not found')
    if (method === 'get') return ok(config, withDocumentOutput(document))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, baseRules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'code')) {
        const code = requireNonEmptyString(body.code)
        if (!code) return fail(config, 422, body.code === null ? 'code cannot be null' : 'El código es obligatorio')
        updates.code = code
      }
      if (hasOwn(body, 'title')) {
        const title = requireNonEmptyString(body.title)
        if (!title) return fail(config, 422, body.title === null ? 'title cannot be null' : 'El título es obligatorio')
        updates.title = title
      }
      if (hasOwn(body, 'version')) {
        if (body.version === null) return fail(config, 422, 'version cannot be null')
        const parsed = requireNonEmptyString(body.version)
        if (!parsed) return fail(config, 422, 'La versión es obligatoria')
        updates.version = parsed
      }
      if (updates.process_id !== undefined && updates.process_id !== null) {
        if (!processExists(updates.process_id)) return fail(config, 404, 'Process not found')
      }
      Object.assign(document, updates)
      document.updated_at = new Date().toISOString()
      if (hasOwn(body, 'status')) {
        if (document.status === 'vigente') {
          document.approved_at = document.approved_at || document.updated_at
          obsoleteOtherVersions(document.owner_id, document.code, document.id, document.updated_at)
        } else if (document.status === 'borrador' || document.status === 'en_revision') {
          document.approved_at = null
        }
      }
      if (hasOwn(body, 'status') && document.status === 'vigente') {
        dispatchGuestEvent('document.approved', {
          document_id: document.id,
          code: document.code ?? null,
          title: document.title ?? null,
          version: document.version ?? null,
          status: document.status ?? null,
        })
      }
      return ok(config, withDocumentOutput(document))
    }
    if (method === 'delete') {
      guestState.documentAcknowledgments = guestState.documentAcknowledgments.filter(
        (ack) => ack.document_id !== id
      )
      guestState.documents = guestState.documents.filter((doc) => doc.id !== id)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handleSuppliers(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'status', nullableOnCreate: true, enumValues: SUPPLIER_STATUSES },
    { key: 'category', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'contact', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'evaluation_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'next_evaluation_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'observations', nullableOnCreate: true, nullableOnUpdate: true },
  ]
  const scoreKeys = ['quality_score', 'delivery_score', 'price_score', 'compliance_score'] as const

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.suppliers].sort((a, b) => a.name.localeCompare(b.name))
      return ok(config, list.map(withSupplierOutput))
    }
    if (method === 'post') {
      const name = requireNonEmptyString(hasOwn(body, 'name') ? body.name : undefined)
      if (!name) return fail(config, 422, body.name === null ? 'name cannot be null' : 'El nombre es obligatorio')
      const checked = validateCreateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const scores: Record<string, number> = {}
      for (const key of scoreKeys) {
        if (!hasOwn(body, key) || body[key] === null) {
          scores[key] = 3
          continue
        }
        const parsed = requireIntRange(body[key], 1, 5)
        if (parsed === null) return fail(config, 422, 'La puntuación debe estar entre 1 y 5')
        scores[key] = parsed
      }
      const nowIso = new Date().toISOString()
      const base = {
        id: guestId('supplier'),
        owner_id: GUEST_USER_ID,
        name,
        category: checked.value.category ?? null,
        contact: checked.value.contact ?? null,
        quality_score: scores.quality_score,
        delivery_score: scores.delivery_score,
        price_score: scores.price_score,
        compliance_score: scores.compliance_score,
        status: (checked.value.status ?? 'en_evaluacion') as GuestSupplier['status'],
        evaluation_date: checked.value.evaluation_date ?? null,
        next_evaluation_date: checked.value.next_evaluation_date ?? null,
        observations: checked.value.observations ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      const supplier: GuestSupplier = { ...base, ...computeSupplierComputed(base) }
      guestState.suppliers.unshift(supplier)
      return ok(config, withSupplierOutput(supplier))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.suppliers.findIndex((supplier) => supplier.id === id)
    if (index === -1) return fail(config, 404, 'Supplier not found')
    const current = guestState.suppliers[index]
    if (method === 'get') return ok(config, withSupplierOutput(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'name')) {
        const name = requireNonEmptyString(body.name)
        if (!name) return fail(config, 422, body.name === null ? 'name cannot be null' : 'El nombre es obligatorio')
        updates.name = name
      }
      for (const key of scoreKeys) {
        if (!hasOwn(body, key)) continue
        if (body[key] === null) return fail(config, 422, `${key} cannot be null`)
        const parsed = requireIntRange(body[key], 1, 5)
        if (parsed === null) return fail(config, 422, 'La puntuación debe estar entre 1 y 5')
        updates[key] = parsed
      }
      Object.assign(current, updates)
      Object.assign(current, computeSupplierComputed(current))
      current.updated_at = new Date().toISOString()
      return ok(config, withSupplierOutput(current))
    }
    if (method === 'delete') {
      guestState.suppliers.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handleTraining(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const nullableRules: FieldRule[] = [
    { key: 'role', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'category', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'provider', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'planned_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'completion_date', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'score', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'certificate_url', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'observations', nullableOnCreate: true, nullableOnUpdate: true },
  ]
  const nonNullableRules: FieldRule[] = [
    { key: 'modality', enumValues: TRAINING_MODALITIES },
    { key: 'status', enumValues: TRAINING_STATUSES },
  ]

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.trainingRecords].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, clone(list))
    }
    if (method === 'post') {
      const courseName = requireNonEmptyString(hasOwn(body, 'course_name') ? body.course_name : undefined)
      if (!courseName) {
        return fail(
          config,
          422,
          body.course_name === null ? 'course_name cannot be null' : 'El nombre del curso es obligatorio'
        )
      }
      const participantName = requireNonEmptyString(
        hasOwn(body, 'participant_name') ? body.participant_name : undefined
      )
      if (!participantName) {
        return fail(
          config,
          422,
          body.participant_name === null
            ? 'participant_name cannot be null'
            : 'El nombre del participante es obligatorio'
        )
      }
      const checked = validateCreateFields(body, [
        { key: 'modality', nullableOnCreate: true, enumValues: TRAINING_MODALITIES },
        { key: 'status', nullableOnCreate: true, enumValues: TRAINING_STATUSES },
        ...nullableRules,
      ])
      if (!checked.ok) return fail(config, 422, checked.detail)

      let hours = 0
      if (hasOwn(body, 'hours') && body.hours !== null) {
        const parsed = asInt(body.hours)
        if (parsed === null || parsed < 0) {
          return fail(config, 422, 'Las horas deben ser un entero mayor o igual a 0')
        }
        hours = parsed
      }
      let score: number | null = null
      if (hasOwn(body, 'score') && body.score !== null) {
        const parsed = requireIntRange(body.score, 0, 100)
        if (parsed === null) return fail(config, 422, 'La calificación debe estar entre 0 y 100')
        score = parsed
      }

      const nowIso = new Date().toISOString()
      const record: GuestTrainingRecord = {
        id: guestId('training'),
        owner_id: GUEST_USER_ID,
        course_name: courseName,
        participant_name: participantName,
        role: checked.value.role ?? null,
        category: checked.value.category ?? null,
        modality: checked.value.modality ?? 'presencial',
        provider: checked.value.provider ?? null,
        planned_date: checked.value.planned_date ?? null,
        completion_date: checked.value.completion_date ?? null,
        hours,
        status: checked.value.status ?? 'planificado',
        score,
        certificate_url: checked.value.certificate_url ?? null,
        observations: checked.value.observations ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.trainingRecords.unshift(record)
      return ok(config, clone(record))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.trainingRecords.findIndex((record) => record.id === id)
    if (index === -1) return fail(config, 404, 'Training record not found')
    const current = guestState.trainingRecords[index]
    if (method === 'get') return ok(config, clone(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, [...nonNullableRules, ...nullableRules])
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value

      if (hasOwn(body, 'course_name')) {
        if (body.course_name === null) return fail(config, 422, 'course_name cannot be null')
        const courseName = requireNonEmptyString(body.course_name)
        if (!courseName) return fail(config, 422, 'El nombre del curso es obligatorio')
        updates.course_name = courseName
      }
      if (hasOwn(body, 'participant_name')) {
        if (body.participant_name === null) return fail(config, 422, 'participant_name cannot be null')
        const participantName = requireNonEmptyString(body.participant_name)
        if (!participantName) return fail(config, 422, 'El nombre del participante es obligatorio')
        updates.participant_name = participantName
      }
      if (hasOwn(body, 'hours')) {
        if (body.hours === null) return fail(config, 422, 'hours cannot be null')
        const parsed = asInt(body.hours)
        if (parsed === null || parsed < 0) {
          return fail(config, 422, 'Las horas deben ser un entero mayor o igual a 0')
        }
        updates.hours = parsed
      }
      if (hasOwn(body, 'score')) {
        if (body.score === null) {
          updates.score = null
        } else {
          const parsed = requireIntRange(body.score, 0, 100)
          if (parsed === null) return fail(config, 422, 'La calificación debe estar entre 0 y 100')
          updates.score = parsed
        }
      }

      if (Object.keys(updates).length === 0) return ok(config, clone(current))
      Object.assign(current, updates)
      current.updated_at = new Date().toISOString()
      return ok(config, clone(current))
    }
    if (method === 'delete') {
      guestState.trainingRecords.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handleSites(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'status', nullableOnCreate: true, enumValues: SITE_STATUSES },
    { key: 'code', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'address', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'responsible', nullableOnCreate: true, nullableOnUpdate: true },
  ]

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.sites].sort((a, b) => a.name.localeCompare(b.name))
      return ok(config, clone(list))
    }
    if (method === 'post') {
      if (hasOwn(body, 'name') && body.name === null) {
        return fail(config, 422, 'name cannot be null')
      }
      const name = requireNonEmptyString(hasOwn(body, 'name') ? body.name : undefined)
      if (!name) return fail(config, 422, 'El nombre de la sede es obligatorio')
      const checked = validateCreateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const nowIso = new Date().toISOString()
      const site: GuestSite = {
        id: guestId('site'),
        owner_id: GUEST_USER_ID,
        name,
        code: checked.value.code ?? null,
        address: checked.value.address ?? null,
        responsible: checked.value.responsible ?? null,
        status: (checked.value.status ?? 'activa') as GuestSite['status'],
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.sites.push(site)
      return ok(config, clone(site))
    }
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.sites.findIndex((site) => site.id === id)
    if (index === -1) return fail(config, 404, 'Site not found')
    const current = guestState.sites[index]
    if (method === 'get') return ok(config, clone(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'name')) {
        if (body.name === null) return fail(config, 422, 'name cannot be null')
        const name = requireNonEmptyString(body.name)
        if (!name) return fail(config, 422, 'El nombre de la sede es obligatorio')
        updates.name = name
      }
      Object.assign(current, updates)
      current.updated_at = new Date().toISOString()
      return ok(config, clone(current))
    }
    if (method === 'delete') {
      for (const evaluation of guestState.evaluations) {
        if (evaluation.site_id === id) evaluation.site_id = null
      }
      for (const link of guestState.publicLinks) {
        if (link.site_id === id) link.site_id = null
      }
      guestState.sites.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handleLinks(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  const rules: FieldRule[] = [
    { key: 'site_id', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'expires_at', nullableOnCreate: true, nullableOnUpdate: true },
    { key: 'status', enumValues: LINK_STATUSES },
  ]

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.publicLinks].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, list.map(withPublicLinkOutput))
    }
    if (method === 'post') {
      if (hasOwn(body, 'label') && body.label === null) {
        return fail(config, 422, 'label cannot be null')
      }
      const label = requireNonEmptyString(hasOwn(body, 'label') ? body.label : undefined)
      if (!label) return fail(config, 422, 'El nombre del enlace es obligatorio')
      const checked = validateCreateFields(body, [
        { key: 'site_id', nullableOnCreate: true },
        { key: 'expires_at', nullableOnCreate: true },
        { key: 'status', nullableOnCreate: true, enumValues: LINK_STATUSES },
      ])
      if (!checked.ok) return fail(config, 422, checked.detail)
      if (checked.value.site_id !== undefined && checked.value.site_id !== null) {
        if (typeof checked.value.site_id !== 'string') {
          return fail(config, 422, 'site_id must be a string')
        }
        if (!siteExists(checked.value.site_id)) return fail(config, 404, 'Site not found')
      }
      const nowIso = new Date().toISOString()
      const link: GuestPublicLink = {
        id: guestId('link'),
        owner_id: GUEST_USER_ID,
        token: generatePublicToken(),
        label,
        site_id: checked.value.site_id ?? null,
        status: (checked.value.status ?? 'activa') as GuestPublicLink['status'],
        expires_at: checked.value.expires_at ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.publicLinks.unshift(link)
      return ok(config, withPublicLinkOutput(link))
    }
  }

  if (segments.length === 3 && segments[2] === 'regenerate' && method === 'post') {
    const id = segments[1]
    const link = guestState.publicLinks.find((item) => item.id === id)
    if (!link) return fail(config, 404, 'Link not found')
    link.token = generatePublicToken()
    link.updated_at = new Date().toISOString()
    return ok(config, withPublicLinkOutput(link))
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.publicLinks.findIndex((link) => link.id === id)
    if (index === -1) return fail(config, 404, 'Link not found')
    const current = guestState.publicLinks[index]
    if (method === 'get') return ok(config, withPublicLinkOutput(current))
    if (method === 'put' || method === 'patch') {
      const checked = validateUpdateFields(body, rules)
      if (!checked.ok) return fail(config, 422, checked.detail)
      const updates = checked.value
      if (hasOwn(body, 'label')) {
        if (body.label === null) return fail(config, 422, 'label cannot be null')
        const label = requireNonEmptyString(body.label)
        if (!label) return fail(config, 422, 'El nombre del enlace es obligatorio')
        updates.label = label
      }
      if (hasOwn(body, 'status') && body.status === null) {
        return fail(config, 422, 'status cannot be null')
      }
      if (updates.site_id !== undefined && updates.site_id !== null) {
        if (typeof updates.site_id !== 'string') return fail(config, 422, 'site_id must be a string')
        if (!siteExists(updates.site_id)) return fail(config, 404, 'Site not found')
      }
      Object.assign(current, updates)
      current.updated_at = new Date().toISOString()
      return ok(config, withPublicLinkOutput(current))
    }
    if (method === 'delete') {
      for (const evaluation of guestState.evaluations) {
        if (evaluation.public_link_id === id) evaluation.public_link_id = null
      }
      guestState.publicLinks.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const parsed = parseLocalDate(value)
  if (Number.isNaN(parsed.getTime())) return false
  return toLocalDateString(parsed) === value
}

function isInvitationExpired(invitation: GuestInvitation): boolean {
  return Boolean(invitation.expires_at) && (invitation.expires_at as string) < toLocalDateString()
}

function withInvitationOutput(invitation: GuestInvitation) {
  return { ...clone(invitation), is_expired: isInvitationExpired(invitation) }
}

function generateInvitationToken(): string {
  let token = `inv_${randomHex(32)}`
  let attempts = 0
  while (guestState.invitations.some((item) => item.token === token) && attempts < 5) {
    token = `inv_${randomHex(32)}`
    attempts += 1
  }
  return token
}

function invitationPublicInfo(invitation: GuestInvitation) {
  return {
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expires_at: invitation.expires_at,
    valid: invitation.status === 'pendiente' && !isInvitationExpired(invitation),
  }
}

function handleInvitations(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments.length === 3 && segments[1] === 'token' && method === 'get') {
    const invitation = guestState.invitations.find((item) => item.token === segments[2])
    if (!invitation) return fail(config, 404, 'Invitation not found')
    return ok(config, invitationPublicInfo(invitation))
  }

  if (
    segments.length === 4 &&
    segments[1] === 'token' &&
    segments[3] === 'accept' &&
    method === 'post'
  ) {
    const invitation = guestState.invitations.find((item) => item.token === segments[2])
    if (!invitation) return fail(config, 404, 'Invitation not found')
    if (invitation.status !== 'pendiente' || isInvitationExpired(invitation)) {
      return fail(config, 422, 'Invitation is not valid')
    }
    const currentEmail = (guestState.profile.email || '').trim().toLowerCase()
    if (currentEmail !== invitation.email.trim().toLowerCase()) {
      return fail(config, 403, 'Invitation email does not match current user')
    }
    if (guestState.profile.role === 'owner') {
      return fail(config, 409, 'Owner role cannot be replaced by accepting an invitation')
    }
    invitation.status = 'aceptada'
    invitation.accepted_at = new Date().toISOString()
    guestState.profile.role = invitation.role
    return ok(config, { message: 'Invitation accepted', role: invitation.role })
  }

  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.invitations]
        .filter((item) => item.owner_id === GUEST_USER_ID)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      return ok(config, list.map(withInvitationOutput))
    }
    if (method === 'post') {
      if (hasOwn(body, 'email') && body.email === null) {
        return fail(config, 422, 'email cannot be null')
      }
      const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      if (!rawEmail) return fail(config, 422, 'El correo electrónico es obligatorio')
      if (!INVITATION_EMAIL_RE.test(rawEmail)) {
        return fail(config, 422, 'El formato del correo electrónico no es válido')
      }
      let role: GuestInvitation['role'] = 'editor'
      if (hasOwn(body, 'role') && body.role !== undefined) {
        if (body.role === null || !inEnum(body.role, INVITATION_ROLES)) {
          return fail(config, 422, 'El rol no es válido')
        }
        role = body.role as GuestInvitation['role']
      }
      let expiresAt: string | null = null
      if (
        hasOwn(body, 'expires_at') &&
        body.expires_at !== undefined &&
        body.expires_at !== null &&
        body.expires_at !== ''
      ) {
        if (typeof body.expires_at !== 'string' || !isValidIsoDate(body.expires_at.trim())) {
          return fail(config, 422, 'La fecha de expiración debe tener el formato YYYY-MM-DD')
        }
        const normalizedDate = body.expires_at.trim()
        if (normalizedDate < toLocalDateString()) {
          return fail(config, 422, 'La fecha de expiración debe ser hoy o posterior')
        }
        expiresAt = normalizedDate
      }
      const duplicate = guestState.invitations.some(
        (item) =>
          item.owner_id === GUEST_USER_ID &&
          item.status === 'pendiente' &&
          item.email.trim().toLowerCase() === rawEmail
      )
      if (duplicate) return fail(config, 422, 'Pending invitation already exists')
      const invitation: GuestInvitation = {
        id: guestId('invitation'),
        owner_id: GUEST_USER_ID,
        email: rawEmail,
        role,
        token: generateInvitationToken(),
        status: 'pendiente',
        expires_at: expiresAt,
        accepted_at: null,
        created_at: new Date().toISOString(),
      }
      guestState.invitations.unshift(invitation)
      return ok(config, withInvitationOutput(invitation))
    }
  }

  if (segments.length === 2 && method === 'delete') {
    const id = segments[1]
    const invitation = guestState.invitations.find(
      (item) => item.id === id && item.owner_id === GUEST_USER_ID
    )
    if (!invitation) return fail(config, 404, 'Invitation not found')
    if (invitation.status === 'aceptada') return fail(config, 422, 'Invitation already accepted')
    invitation.status = 'revocada'
    return ok(config, withInvitationOutput(invitation))
  }

  return null
}

function randomHex(length: number): string {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const bytes = new Uint8Array(Math.ceil(length / 2))
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, length)
  }
  return Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}

function withApiTokenOutput(token: GuestApiToken) {
  return { ...clone(token), is_active: token.revoked_at === null }
}

function handleApiTokens(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.apiTokens].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, list.map(withApiTokenOutput))
    }
    if (method === 'post') {
      if (hasOwn(body, 'name') && body.name === null) {
        return fail(config, 422, 'name cannot be null')
      }
      const name = requireNonEmptyString(hasOwn(body, 'name') ? body.name : undefined)
      if (!name) return fail(config, 422, 'El nombre del token es obligatorio')
      const nowIso = new Date().toISOString()
      const plaintext = `gpp_guest_${randomHex(24)}`
      const token: GuestApiToken = {
        id: guestId('token'),
        owner_id: GUEST_USER_ID,
        name,
        token_prefix: plaintext.slice(0, 12),
        last_used_at: null,
        revoked_at: null,
        created_at: nowIso,
      }
      guestState.apiTokens.unshift(token)
      return ok(config, { ...withApiTokenOutput(token), token: plaintext }, 201)
    }
  }

  if (segments.length === 2 && method === 'delete') {
    const id = segments[1]
    const token = guestState.apiTokens.find((item) => item.id === id)
    if (!token) return fail(config, 404, 'Token not found')
    if (token.revoked_at === null) {
      token.revoked_at = new Date().toISOString()
    }
    return ok(config, withApiTokenOutput(token))
  }
  return null
}

function isBlockedWebhookHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  const blockedHosts = new Set([
    'localhost',
    'localhost.localdomain',
    'ip6-localhost',
    'metadata.google.internal',
  ])
  if (blockedHosts.has(host)) return true
  if (['.localhost', '.local', '.internal', '.home.arpa', '.lan'].some((suffix) => host.endsWith(suffix))) {
    return true
  }
  // Block literal private/loopback/link-local IPv4; IPv6 literals in brackets.
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number)
    if (parts.some((part) => part > 255)) return true
    const [a, b] = parts
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }
  if (host.includes(':')) {
    const bare = host.replace(/^\[|\]$/g, '')
    if (bare === '::' || bare === '::1') return true
    if (/^f[cd][0-9a-f]{2}:/i.test(bare)) return true // fc00::/7
    if (/^fe[89ab][0-9a-f]:/i.test(bare)) return true // fe80::/10
    if (/^ff[0-9a-f]{2}:/i.test(bare)) return true // multicast
  }
  return false
}

function validateWebhookUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  if (value !== value.trim() || value.length > 2048) return null
  if (/[\s\x00-\x1f\x7f]/.test(value)) return null
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname || !parsed.host) return null
    if (isBlockedWebhookHost(parsed.hostname)) return null
    return value
  } catch {
    return null
  }
}

function normalizeWebhookEvents(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !WEBHOOK_EVENTS.includes(item)) return null
    if (!seen.has(item)) {
      seen.add(item)
      result.push(item)
    }
  }
  return result.length > 0 ? result : null
}

function webhookDeliveriesCount(webhookId: string): number {
  return guestState.webhookDeliveries.filter((delivery) => delivery.webhook_id === webhookId).length
}

function withWebhookOutput(webhook: GuestWebhook) {
  return { ...clone(webhook), deliveries_count: webhookDeliveriesCount(webhook.id) }
}

function sortedWebhookDeliveries(webhookId: string): GuestWebhookDelivery[] {
  return guestState.webhookDeliveries
    .filter((delivery) => delivery.webhook_id === webhookId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
}

function dispatchGuestEvent(event: string, payload: Record<string, unknown>): void {
  const nowIso = new Date().toISOString()
  for (const webhook of guestState.webhooks) {
    if (!webhook.active) continue
    if (!Array.isArray(webhook.events) || !webhook.events.includes(event)) continue
    guestState.webhookDeliveries.unshift({
      id: guestId('delivery'),
      owner_id: GUEST_USER_ID,
      webhook_id: webhook.id,
      event,
      payload: clone(payload),
      status_code: 200,
      success: true,
      error: null,
      created_at: nowIso,
    })
  }
}

function handleWebhooks(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments.length === 1) {
    if (method === 'get') {
      const list = [...guestState.webhooks].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      return ok(config, list.map(withWebhookOutput))
    }
    if (method === 'post') {
      if (hasOwn(body, 'name') && body.name === null) {
        return fail(config, 422, 'name cannot be null')
      }
      const name = requireNonEmptyString(hasOwn(body, 'name') ? body.name : undefined)
      if (!name) return fail(config, 422, 'El nombre del webhook es obligatorio')
      if (hasOwn(body, 'url') && body.url === null) {
        return fail(config, 422, 'url cannot be null')
      }
      const url = validateWebhookUrl(body.url)
      if (!url) return fail(config, 422, 'La URL debe ser una URL HTTPS pública válida')
      if (!hasOwn(body, 'events') || body.events === null) {
        return fail(config, 422, body.events === null ? 'events cannot be null' : 'Debe seleccionar al menos un evento')
      }
      const events = normalizeWebhookEvents(body.events)
      if (!events) return fail(config, 422, 'Los eventos deben ser una lista válida de eventos soportados')
      let active = true
      if (hasOwn(body, 'active')) {
        if (typeof body.active !== 'boolean') return fail(config, 422, 'active debe ser booleano')
        active = body.active
      }
      const nowIso = new Date().toISOString()
      const webhook: GuestWebhook = {
        id: guestId('webhook'),
        owner_id: GUEST_USER_ID,
        name,
        url,
        secret: `whsec_${randomHex(32)}`,
        events,
        active,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.webhooks.unshift(webhook)
      return ok(config, withWebhookOutput(webhook), 201)
    }
  }

  if (segments.length === 3 && segments[2] === 'test' && method === 'post') {
    const id = segments[1]
    const webhook = guestState.webhooks.find((item) => item.id === id)
    if (!webhook) return fail(config, 404, 'Webhook not found')
    const delivery: GuestWebhookDelivery = {
      id: guestId('delivery'),
      owner_id: GUEST_USER_ID,
      webhook_id: id,
      event: 'webhook.test',
      payload: { message: 'Prueba de webhook GPP', webhook_id: id },
      status_code: 200,
      success: true,
      error: null,
      created_at: new Date().toISOString(),
    }
    guestState.webhookDeliveries.unshift(delivery)
    return ok(config, clone(delivery))
  }

  if (segments.length === 3 && segments[2] === 'deliveries' && method === 'get') {
    const id = segments[1]
    if (!guestState.webhooks.some((item) => item.id === id)) {
      return fail(config, 404, 'Webhook not found')
    }
    return ok(config, clone(sortedWebhookDeliveries(id)))
  }

  if (segments.length === 2) {
    const id = segments[1]
    const index = guestState.webhooks.findIndex((item) => item.id === id)
    if (index === -1) return fail(config, 404, 'Webhook not found')
    const current = guestState.webhooks[index]
    if (method === 'get') return ok(config, withWebhookOutput(current))
    if (method === 'put' || method === 'patch') {
      for (const [key, value] of Object.entries(body)) {
        if (value === null) return fail(config, 422, `${key} cannot be null`)
      }
      const updates: Partial<Pick<GuestWebhook, 'name' | 'url' | 'events' | 'active'>> = {}
      if (hasOwn(body, 'name')) {
        const name = requireNonEmptyString(body.name)
        if (!name) return fail(config, 422, 'El nombre del webhook es obligatorio')
        updates.name = name
      }
      if (hasOwn(body, 'url')) {
        const url = validateWebhookUrl(body.url)
        if (!url) return fail(config, 422, 'La URL debe ser una URL HTTPS pública válida')
        updates.url = url
      }
      if (hasOwn(body, 'events')) {
        const events = normalizeWebhookEvents(body.events)
        if (!events) return fail(config, 422, 'Los eventos deben ser una lista válida de eventos soportados')
        updates.events = events
      }
      if (hasOwn(body, 'active')) {
        if (typeof body.active !== 'boolean') return fail(config, 422, 'active debe ser booleano')
        updates.active = body.active
      }
      Object.assign(current, updates)
      current.updated_at = new Date().toISOString()
      return ok(config, withWebhookOutput(current))
    }
    if (method === 'delete') {
      guestState.webhookDeliveries = guestState.webhookDeliveries.filter(
        (delivery) => delivery.webhook_id !== id
      )
      guestState.webhooks.splice(index, 1)
      return ok(config, { message: 'Deleted successfully' })
    }
  }
  return null
}

function handlePublicLinks(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[],
  body: Record<string, any>
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments[0] !== 'public' || segments[1] !== 'links') return null

  if (method === 'get' && segments.length === 3) {
    const link = activePublicLinkByToken(segments[2])
    if (!link) return fail(config, 404, 'Link not found')
    const aspects = [
      ...Object.keys(MATRIZ_PA).map((aspect) => ({
        aspect,
        category: 'PA' as const,
        question: firstQuestionFor(MATRIZ_PA, aspect).pregunta,
      })),
      ...Object.keys(MATRIZ_PO).map((aspect) => ({
        aspect,
        category: 'PO' as const,
        question: firstQuestionFor(MATRIZ_PO, aspect).pregunta,
      })),
    ]
    return ok(config, {
      label: link.label,
      establishment_name: guestState.profile.establishment_name ?? null,
      site_name: siteNameFor(link),
      aspects,
    })
  }

  if (method === 'post' && segments.length === 4 && segments[3] === 'submit') {
    const link = activePublicLinkByToken(segments[2])
    if (!link) return fail(config, 404, 'Link not found')

    const rawScores = body.scores
    if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) {
      return fail(config, 422, 'scores must be an object with all 7 aspects')
    }
    const requiredPa = Object.keys(MATRIZ_PA)
    const requiredPo = Object.keys(MATRIZ_PO)
    const requiredAspects = [...requiredPa, ...requiredPo]
    const providedKeys = Object.keys(rawScores)
    for (const aspect of requiredAspects) {
      if (!hasOwn(rawScores, aspect)) {
        return fail(config, 422, `Missing aspect score: ${aspect}`)
      }
    }
    for (const key of providedKeys) {
      if (!requiredAspects.includes(key)) {
        return fail(config, 422, `Unknown aspect score: ${key}`)
      }
    }
    const scores: Record<string, number> = {}
    for (const aspect of requiredAspects) {
      const raw = rawScores[aspect]
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < 0 ||
        raw > 5
      ) {
        return fail(config, 422, `Score for ${aspect} must be an integer between 0 and 5`)
      }
      scores[aspect] = raw
    }

    let respondentName: string | null = null
    if (hasOwn(body, 'respondent_name') && body.respondent_name !== null && body.respondent_name !== undefined) {
      if (typeof body.respondent_name !== 'string') {
        return fail(config, 422, 'respondent_name must be a string')
      }
      const trimmed = body.respondent_name.trim()
      respondentName = trimmed ? trimmed : null
    }

    const evalsPa: GuestRatingValues = {}
    for (const aspect of requiredPa) {
      evalsPa[aspect] = { [firstQuestionFor(MATRIZ_PA, aspect).id]: scores[aspect] }
    }
    const evalsPo: GuestRatingValues = {}
    for (const aspect of requiredPo) {
      evalsPo[aspect] = { [firstQuestionFor(MATRIZ_PO, aspect).id]: scores[aspect] }
    }

    const paAspectPcts = requiredPa.map((aspect) => (scores[aspect] / 5) * 100)
    const poAspectPcts = requiredPo.map((aspect) => (scores[aspect] / 5) * 100)
    const allAspectPcts = [...paAspectPcts, ...poAspectPcts]
    const paPct = pythonRound1(paAspectPcts.reduce((a, b) => a + b, 0) / paAspectPcts.length)
    const poPct = pythonRound1(poAspectPcts.reduce((a, b) => a + b, 0) / poAspectPcts.length)
    const generalPct = pythonRound1(allAspectPcts.reduce((a, b) => a + b, 0) / allAspectPcts.length)

    const nowIso = new Date().toISOString()
    const evaluation: GuestEvaluation = {
      id: guestId('eval'),
      user_id: link.owner_id,
      owner_id: link.owner_id,
      fecha: toLocalDateString(),
      general_pct: generalPct,
      pa_pct: paPct,
      po_pct: poPct,
      evaluaciones_pa: evalsPa,
      evaluaciones_po: evalsPo,
      establishment_name: siteNameFor(link) || link.label,
      site_id: link.site_id,
      public_link_id: link.id,
      respondent_name: respondentName,
      created_at: nowIso,
      updated_at: nowIso,
    }
    guestState.evaluations.unshift(evaluation)

    const maturity = computeMaturity(generalPct, {})
    return ok(config, {
      evaluation_id: evaluation.id,
      general_pct: generalPct,
      pa_pct: paPct,
      po_pct: poPct,
      maturity_code: maturity.overall.code,
      maturity_label: maturity.overall.label,
    })
  }

  return null
}

function handleDocumentAcknowledgments(
  config: InternalAxiosRequestConfig,
  method: string,
  segments: string[]
): Promise<AxiosResponse> | AxiosResponse | null {
  if (segments.length !== 2 || method !== 'delete') return null
  const id = segments[1]
  const index = guestState.documentAcknowledgments.findIndex((ack) => ack.id === id)
  if (index === -1) return fail(config, 404, 'Acknowledgment not found')
  guestState.documentAcknowledgments.splice(index, 1)
  return ok(config, { message: 'Deleted successfully' })
}

// ── Roadmap Phase 3C: guest file uploads (S1 parity) ───────────────────────

const UPLOAD_MAX_BYTES = 5 * 1024 * 1024
const UPLOAD_FOLDER_PATTERN = /^[a-z0-9_-]{1,30}$/
const UPLOAD_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  csv: 'text/csv',
  txt: 'text/plain',
}

function uploadUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '')
  }
  const hex = '0123456789abcdef'
  let out = ''
  for (let index = 0; index < 32; index += 1) {
    out += hex[Math.floor(Math.random() * 16)]
  }
  return out
}

function readAsDataUrl(file: Blob, contentType: string): Promise<string | null> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      try {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(file)
      } catch {
        resolve(null)
      }
    })
  }
  const BufferCtor = (
    globalThis as {
      Buffer?: { from: (input: ArrayBuffer) => { toString: (encoding: string) => string } }
    }
  ).Buffer
  if (BufferCtor && typeof file.arrayBuffer === 'function') {
    return file
      .arrayBuffer()
      .then((buffer) => `data:${contentType};base64,${BufferCtor.from(buffer).toString('base64')}`)
      .catch(() => null)
  }
  return Promise.resolve(null)
}

async function uploadFileUrl(file: Blob, contentType: string): Promise<string> {
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(file)
    }
  } catch {
    // Fall through to the data URL fallback.
  }
  const dataUrl = await readAsDataUrl(file, contentType)
  return dataUrl ?? `data:${contentType};base64,`
}

function isGuestStoragePath(path: string): boolean {
  const match = /^guest\/([a-z0-9_-]{1,30})\/([a-f0-9]{32})\.([a-z0-9]+)$/.exec(path)
  return Boolean(match && Object.prototype.hasOwnProperty.call(UPLOAD_CONTENT_TYPES, match[3]))
}

async function handleUploads(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const data = config.data as unknown
  if (typeof FormData === 'undefined' || !(data instanceof FormData)) {
    return await fail(config, 422, 'File is required')
  }
  let folder = 'general'
  if (data.has('folder')) {
    const rawFolder = data.get('folder')
    if (typeof rawFolder !== 'string' || !UPLOAD_FOLDER_PATTERN.test(rawFolder)) {
      return await fail(config, 422, 'Invalid folder')
    }
    folder = rawFolder
  }
  const rawFile = data.get('file')
  if (!rawFile || typeof rawFile === 'string' || typeof (rawFile as Blob).size !== 'number') {
    return await fail(config, 422, 'File is required')
  }
  const file = rawFile as File
  const rawName = typeof file.name === 'string' ? file.name : ''
  const baseName = rawName.split(/[\\/]/).pop() || ''
  const dotIndex = baseName.lastIndexOf('.')
  const ext = dotIndex >= 0 ? baseName.slice(dotIndex + 1).toLowerCase() : ''
  const contentType = Object.prototype.hasOwnProperty.call(UPLOAD_CONTENT_TYPES, ext)
    ? UPLOAD_CONTENT_TYPES[ext]
    : null
  if (!contentType) {
    return await fail(config, 422, 'Unsupported file type')
  }
  if (file.size <= 0) {
    return await fail(config, 422, 'File is empty')
  }
  if (file.size > UPLOAD_MAX_BYTES) {
    return await fail(config, 413, 'File too large')
  }
  const url = await uploadFileUrl(file, contentType)
  const path = `guest/${folder}/${uploadUuid()}.${ext}`
  guestState.uploadedFiles[path] = url
  return ok(config, {
    path,
    url,
    bucket: 'guest',
    filename: baseName || `upload.${ext}`,
    content_type: contentType,
    size: file.size,
    expires_in: 300,
  })
}

export async function guestAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const { path, method, query, segments, body } = parseRequest(config)

  // File uploads (Roadmap Phase 3C S1 + defensive private storage)
  if (method === 'post' && segments.length === 1 && segments[0] === 'uploads') {
    return handleUploads(config)
  }
  if (
    method === 'get' &&
    segments.length === 2 &&
    segments[0] === 'uploads' &&
    segments[1] === 'signed-url'
  ) {
    const rawPath = typeof query.path === 'string' ? query.path : ''
    if (!rawPath) return fail(config, 422, 'path is required')
    if (!isGuestStoragePath(rawPath)) return fail(config, 404, 'File not found')
    const url = guestState.uploadedFiles[rawPath]
    if (!url) return fail(config, 404, 'File not found')
    return ok(config, { path: rawPath, url, bucket: 'guest', expires_in: 300 })
  }

  // Matrices
  if (method === 'get' && segments.length === 1 && segments[0] === 'matrices') {
    return ok(config, clone({ PA: MATRIZ_PA, PO: MATRIZ_PO }))
  }

  // Results calculation
  if (method === 'post' && segments.length === 2 && segments[0] === 'results' && segments[1] === 'calculate') {
    const evalsPa = (body.evals_pa || {}) as GuestRatingValues
    const evalsPo = (body.evals_po || {}) as GuestRatingValues
    return ok(config, computeResultSummary(evalsPa, evalsPo))
  }

  // Evaluations
  if (segments[0] === 'evaluations') {
    if (segments.length === 1) {
      if (method === 'get') {
        const list = [...guestState.evaluations].sort(
          (a, b) => parseLocalDate(b.fecha).getTime() - parseLocalDate(a.fecha).getTime()
        )
        return ok(config, clone(list))
      }
      if (method === 'post') {
        let siteId: string | null = null
        if (hasOwn(body, 'site_id') && body.site_id !== null && body.site_id !== undefined) {
          if (typeof body.site_id !== 'string') {
            return fail(config, 422, 'site_id must be a string')
          }
          if (!siteExists(body.site_id)) return fail(config, 404, 'Site not found')
          siteId = body.site_id
        }
        const nowIso = new Date().toISOString()
        const evaluation: GuestEvaluation = {
          id: guestId('eval'),
          user_id: GUEST_USER_ID,
          owner_id: GUEST_USER_ID,
          fecha: body.fecha || toLocalDateString(),
          general_pct: Number(body.general_pct ?? 0),
          pa_pct: Number(body.pa_pct ?? 0),
          po_pct: Number(body.po_pct ?? 0),
          evaluaciones_pa: (body.evaluaciones_pa || {}) as GuestRatingValues,
          evaluaciones_po: (body.evaluaciones_po || {}) as GuestRatingValues,
          establishment_name: body.establishment_name ?? guestState.profile.establishment_name ?? undefined,
          site_id: siteId,
          public_link_id: null,
          respondent_name: null,
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.evaluations.unshift(evaluation)
        dispatchGuestEvent('evaluation.created', {
          evaluation_id: evaluation.id,
          general_pct: evaluation.general_pct ?? null,
          pa_pct: evaluation.pa_pct ?? null,
          po_pct: evaluation.po_pct ?? null,
          site_id: evaluation.site_id ?? null,
          public_link_id: evaluation.public_link_id ?? null,
        })
        return ok(config, clone(evaluation), 201)
      }
    }

    if (segments.length === 2) {
      const id = segments[1]
      const evaluation = evaluationById(id)
      if (!evaluation) return fail(config, 404, 'Evaluation not found')

      if (method === 'get') {
        return ok(config, clone(enrichEvaluation(evaluation)))
      }
      if (method === 'put' || method === 'patch') {
        let siteIdUpdate: string | undefined
        if (hasOwn(body, 'site_id') && body.site_id !== null && body.site_id !== undefined) {
          if (typeof body.site_id !== 'string') {
            return fail(config, 422, 'site_id must be a string')
          }
          if (!siteExists(body.site_id)) return fail(config, 404, 'Site not found')
          siteIdUpdate = body.site_id
        }
        const keys: Array<keyof GuestEvaluation> = [
          'fecha',
          'general_pct',
          'pa_pct',
          'po_pct',
          'evaluaciones_pa',
          'evaluaciones_po',
          'establishment_name',
        ]
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            ;(evaluation as Record<string, unknown>)[key] = body[key]
          }
        }
        if (siteIdUpdate !== undefined) {
          evaluation.site_id = siteIdUpdate
        }
        evaluation.updated_at = new Date().toISOString()
        return ok(config, clone(evaluation))
      }
      if (method === 'delete') {
        guestState.evaluations = guestState.evaluations.filter((item) => item.id !== id)
        guestState.actionPlans = guestState.actionPlans.filter((plan) => plan.evaluation_id !== id)
        return ok(config, { message: 'Deleted successfully' })
      }
    }
  }

  // Action plans
  if (segments[0] === 'action-plans') {
    if (segments.length === 1) {
      if (method === 'get') {
        let plans = [...guestState.actionPlans]
        if (query.evaluation_id) {
          plans = plans.filter((plan) => plan.evaluation_id === query.evaluation_id)
        }
        if (query.status) {
          const status = String(query.status).toLowerCase()
          plans = plans.filter((plan) => plan.status.toLowerCase() === status)
        }
        const now = Date.now()
        if (isTruthyParam(query.overdue)) {
          plans = plans.filter((plan) => {
            const due = parseDueDateMs(plan.due_date)
            const completed = ['completada', 'completado', 'completed', 'done'].includes(plan.status.toLowerCase())
            return due !== null && due < now && !completed
          })
        }
        if (isTruthyParam(query.due_this_week)) {
          const weekEnd = now + 7 * 24 * 60 * 60 * 1000
          plans = plans.filter((plan) => {
            const due = parseDueDateMs(plan.due_date)
            const completed = ['completada', 'completado', 'completed', 'done'].includes(plan.status.toLowerCase())
            return due !== null && due >= now && due <= weekEnd && !completed
          })
        }
        return ok(config, clone(plans))
      }
      if (method === 'post') {
        if (body.evaluation_id && !evaluationById(body.evaluation_id)) {
          return fail(config, 404, 'Evaluation not found')
        }
        if (body.progress !== undefined && body.progress !== null && !isValidProgress(body.progress)) {
          return fail(config, 422, 'El avance debe ser un entero entre 0 y 100')
        }
        const nowIso = new Date().toISOString()
        const plan: GuestActionPlan = {
          id: guestId('plan'),
          evaluation_id: body.evaluation_id || '',
          element: body.element || body.title || '',
          action: body.action || body.description || '',
          responsible: body.responsible || '',
          due_date: body.due_date || null,
          status: body.status || 'pendiente',
          priority: body.priority,
          why: body.why ?? null,
          where: body.where ?? null,
          how: body.how ?? null,
          how_much: body.how_much ?? null,
          progress: body.progress === undefined || body.progress === null ? 0 : Number(body.progress),
          evidence_url: body.evidence_url || null,
          start_date: body.start_date || null,
          reminder_sent: false,
          owner_id: GUEST_USER_ID,
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.actionPlans.unshift(plan)
        dispatchGuestEvent('action_plan.created', {
          action_plan_id: plan.id,
          evaluation_id: plan.evaluation_id ?? null,
          status: plan.status ?? null,
          progress: plan.progress ?? null,
          title: (plan as unknown as { title?: string }).title || plan.action || '',
        })
        return ok(config, clone(plan), 201)
      }
    }

    if (segments.length === 2) {
      const id = segments[1]
      const index = guestState.actionPlans.findIndex((plan) => plan.id === id)
      if (index === -1) return fail(config, 404, 'Action plan not found')

      if (method === 'put' || method === 'patch') {
        const current = guestState.actionPlans[index]
        const keys: Array<keyof GuestActionPlan> = [
          'evaluation_id',
          'element',
          'action',
          'responsible',
          'due_date',
          'status',
          'priority',
          'why',
          'where',
          'how',
          'how_much',
          'evidence_url',
          'start_date',
          'reminder_sent',
        ]
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            ;(current as unknown as Record<string, unknown>)[key] = body[key]
          }
        }
        if (Object.prototype.hasOwnProperty.call(body, 'progress')) {
          if (body.progress === null) {
            current.progress = null
          } else if (isValidProgress(body.progress)) {
            current.progress = Number(body.progress)
          } else {
            return fail(config, 422, 'El avance debe ser un entero entre 0 y 100')
          }
        }
        current.updated_at = new Date().toISOString()
        dispatchGuestEvent('action_plan.updated', {
          action_plan_id: current.id,
          evaluation_id: current.evaluation_id ?? null,
          status: current.status ?? null,
          progress: current.progress ?? null,
          title: (current as unknown as { title?: string }).title || current.action || '',
        })
        return ok(config, clone(current))
      }
      if (method === 'delete') {
        guestState.actionPlans.splice(index, 1)
        return ok(config, { message: 'Deleted successfully' })
      }
    }
  }

  // Processes (S2)
  if (segments[0] === 'processes') {
    if (segments.length === 1) {
      if (method === 'get') {
        const list = [...guestState.processes].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
        return ok(config, clone(list))
      }
      if (method === 'post') {
        const name = String(body.name || '').trim()
        if (!name) return fail(config, 422, 'El nombre del proceso es obligatorio')
        let category: 'PA' | 'PO' = 'PA'
        if (body.category !== undefined && body.category !== null) {
          if (body.category !== 'PA' && body.category !== 'PO') {
            return fail(config, 422, 'La categoría debe ser PA o PO')
          }
          category = body.category
        }
        let criticality: GuestProcess['criticality'] = 'media'
        if (body.criticality !== undefined && body.criticality !== null) {
          if (body.criticality !== 'alta' && body.criticality !== 'media' && body.criticality !== 'baja') {
            return fail(config, 422, 'La criticidad debe ser alta, media o baja')
          }
          criticality = body.criticality
        }
        const rawAspect = body.aspect
        const aspect =
          typeof rawAspect === 'string' && rawAspect.trim() ? rawAspect.trim() : null
        const nowIso = new Date().toISOString()
        const process: GuestProcess = {
          id: guestId('process'),
          owner_id: GUEST_USER_ID,
          name,
          description: body.description ?? null,
          category,
          aspect,
          responsible: body.responsible ?? null,
          inputs: body.inputs ?? null,
          outputs: body.outputs ?? null,
          interactions: body.interactions ?? null,
          criticality,
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.processes.unshift(process)
        return ok(config, clone(process), 201)
      }
    }

    if (segments.length === 2) {
      const id = segments[1]
      const index = guestState.processes.findIndex((item) => item.id === id)
      if (index === -1) return fail(config, 404, 'Process not found')
      const current = guestState.processes[index]

      if (method === 'get') {
        return ok(config, clone(current))
      }
      if (method === 'put' || method === 'patch') {
        if (Object.prototype.hasOwnProperty.call(body, 'name')) {
          if (body.name === null) return fail(config, 422, 'El nombre del proceso es obligatorio')
          const name = String(body.name).trim()
          if (!name) return fail(config, 422, 'El nombre del proceso es obligatorio')
          current.name = name
        }
        if (Object.prototype.hasOwnProperty.call(body, 'category')) {
          if (body.category !== 'PA' && body.category !== 'PO') {
            return fail(config, 422, 'La categoría debe ser PA o PO')
          }
          current.category = body.category
        }
        if (Object.prototype.hasOwnProperty.call(body, 'aspect')) {
          const rawAspect = body.aspect
          current.aspect =
            typeof rawAspect === 'string' && rawAspect.trim() ? rawAspect.trim() : null
        }
        const nullableKeys: Array<'description' | 'responsible' | 'inputs' | 'outputs' | 'interactions'> = [
          'description',
          'responsible',
          'inputs',
          'outputs',
          'interactions',
        ]
        for (const key of nullableKeys) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            current[key] = body[key]
          }
        }
        if (Object.prototype.hasOwnProperty.call(body, 'criticality')) {
          if (body.criticality !== 'alta' && body.criticality !== 'media' && body.criticality !== 'baja') {
            return fail(config, 422, 'La criticidad debe ser alta, media o baja')
          }
          current.criticality = body.criticality
        }
        current.updated_at = new Date().toISOString()
        return ok(config, clone(current))
      }
      if (method === 'delete') {
        guestState.processes.splice(index, 1)
        return ok(config, { message: 'Deleted successfully' })
      }
    }
  }

  // Risks & Opportunities (S1)
  if (segments[0] === 'risks') {
    const handled = handleRisks(config, method, segments, body)
    if (handled) return handled
  }

  // Nonconformities & CAPA (S2)
  if (segments[0] === 'nonconformities') {
    const handled = handleNonconformities(config, method, segments, body)
    if (handled) return handled
  }

  // Internal audits & findings (S3)
  if (segments[0] === 'audits') {
    const handled = handleAudits(config, method, segments, body)
    if (handled) return handled
  }
  if (segments[0] === 'audit-findings') {
    const handled = handleAuditFindings(config, method, segments, body)
    if (handled) return handled
  }

  // Document control (S4) + acknowledgments (Phase 3 S2)
  if (segments[0] === 'documents') {
    const handled = handleDocuments(config, method, segments, body)
    if (handled) return handled
  }
  if (segments[0] === 'document-acknowledgments') {
    const handled = handleDocumentAcknowledgments(config, method, segments)
    if (handled) return handled
  }

  // Training & competence (Phase 3 S1)
  if (segments[0] === 'training') {
    const handled = handleTraining(config, method, segments, body)
    if (handled) return handled
  }

  // Improvement assistant (Phase 3 S3)
  if (segments[0] === 'assistant') {
    if (method === 'post' && segments.length === 2 && segments[1] === 'action-plan-draft') {
      const rawEvaluationId = hasOwn(body, 'evaluation_id') ? body.evaluation_id : undefined
      if (rawEvaluationId !== undefined && rawEvaluationId !== null && typeof rawEvaluationId !== 'string') {
        return fail(config, 422, 'evaluation_id must be a string')
      }
      const evaluation = resolveAssistantEvaluation(rawEvaluationId as string | null | undefined)
      if (!evaluation) return fail(config, 404, 'Evaluation not found')
      let aspectOverride: string | undefined
      if (hasOwn(body, 'aspect') && body.aspect !== undefined && body.aspect !== null) {
        if (typeof body.aspect !== 'string') return fail(config, 422, 'Aspect not found')
        const trimmed = body.aspect.trim()
        const options = assistantAspectOptions(evaluation)
        if (!options.some((option) => option.aspect === trimmed)) {
          return fail(config, 422, `Aspect not found: ${body.aspect}`)
        }
        aspectOverride = trimmed
      }
      return ok(config, buildAssistantActionPlanDraft(evaluation, aspectOverride))
    }
    if (method === 'post' && segments.length === 2 && segments[1] === 'summary') {
      const rawEvaluationId = hasOwn(body, 'evaluation_id') ? body.evaluation_id : undefined
      if (rawEvaluationId !== undefined && rawEvaluationId !== null && typeof rawEvaluationId !== 'string') {
        return fail(config, 422, 'evaluation_id must be a string')
      }
      const evaluation = resolveAssistantEvaluation(rawEvaluationId as string | null | undefined)
      if (!evaluation) return fail(config, 404, 'Evaluation not found')
      return ok(config, buildAssistantSummary(evaluation))
    }
    if (method === 'post' && segments.length === 2 && segments[1] === 'root-cause') {
      if (!hasOwn(body, 'title') || body.title === null) {
        return fail(config, 422, 'El título es obligatorio')
      }
      if (typeof body.title !== 'string' || !body.title.trim()) {
        return fail(config, 422, 'El título es obligatorio')
      }
      if (hasOwn(body, 'description') && body.description !== null && typeof body.description !== 'string') {
        return fail(config, 422, 'description must be a string')
      }
      return ok(config, buildAssistantRootCause(body.title))
    }
  }

  // Suppliers (S5)
  if (segments[0] === 'suppliers') {
    const handled = handleSuppliers(config, method, segments, body)
    if (handled) return handled
  }

  // Sites / units (Roadmap Phase 3B S1)
  if (segments[0] === 'sites') {
    const handled = handleSites(config, method, segments, body)
    if (handled) return handled
  }

  // Public self-assessment links (Roadmap Phase 3B S3)
  if (segments[0] === 'links') {
    const handled = handleLinks(config, method, segments, body)
    if (handled) return handled
  }

  // Invitations (Roadmap Phase 3E S1)
  if (segments[0] === 'invitations') {
    const handled = handleInvitations(config, method, segments, body)
    if (handled) return handled
  }

  // Personal API tokens (Roadmap Phase 3D S1)
  if (segments[0] === 'api-tokens') {
    const handled = handleApiTokens(config, method, segments, body)
    if (handled) return handled
  }

  // Webhooks (Roadmap Phase 3D S2)
  if (segments[0] === 'webhooks') {
    const handled = handleWebhooks(config, method, segments, body)
    if (handled) return handled
  }

  if (segments[0] === 'public') {
    const handled = handlePublicLinks(config, method, segments, body)
    if (handled) return handled
  }

  // ISO 9001 referential compliance (S5)
  if (method === 'get' && segments[0] === 'standards' && segments.length === 2) {
    const evaluation = evaluationById(segments[1])
    if (!evaluation) return fail(config, 404, 'Evaluation not found')
    return ok(config, computeStandards(evaluation))
  }

  // Recommendations
  if (method === 'get' && segments.length === 1 && segments[0] === 'recommendations') {
    const evaluationId = query.evaluation_id ? String(query.evaluation_id) : ''
    if (evaluationId) {
      const evaluation = evaluationById(evaluationId)
      if (!evaluation) return fail(config, 404, 'Evaluation not found')
      return ok(config, computeRecommendations(evaluation))
    }
    return ok(config, computeRecommendations())
  }

  // Profiles
  if (segments[0] === 'profiles' && segments[1] === 'me') {
    if (segments.length === 2) {
      if (method === 'get') {
        return ok(config, clone(guestState.profile))
      }
      if (method === 'patch' || method === 'put') {
        const allowed = ['full_name', 'establishment_name', 'logo_url', 'primary_color', 'footer_text']
        for (const key of allowed) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            ;(guestState.profile as unknown as Record<string, unknown>)[key] = body[key]
          }
        }
        return ok(config, clone(guestState.profile))
      }
    }
    if (segments.length === 3 && segments[2] === 'branding' && method === 'get') {
      return ok(config, {
        logo_url: guestState.profile.logo_url,
        primary_color: guestState.profile.primary_color,
        footer_text: guestState.profile.footer_text,
      })
    }
  }

  // Notification preferences
  if (segments[0] === 'notifications') {
    if (segments[1] === 'preferences') {
      if (method === 'get') {
        return ok(config, clone(guestState.notificationPreferences))
      }
      if (method === 'put' || method === 'patch') {
        const current = guestState.notificationPreferences
        const next: GuestNotificationPreferences = {
          action_plan_reminders: body.action_plan_reminders ?? current.action_plan_reminders,
          weekly_summary: body.weekly_summary ?? current.weekly_summary,
          marketing: body.marketing ?? current.marketing,
        }
        guestState.notificationPreferences = next
        guestState.profile.notification_preferences = next
        return ok(config, { success: true, preferences: clone(next) })
      }
    }
    if (segments[1] === 'test' || segments[1] === 'send') {
      return ok(config, { success: true, message: 'Notificación simulada en modo invitado' })
    }
  }

  // Benchmarks
  if (segments[0] === 'benchmarks') {
    if (method === 'get' && segments.length === 3 && segments[1] === 'sectors' && segments[2] === 'list') {
      const sectors = Array.from(new Set(guestState.benchmarks.map((benchmark) => benchmark.sector))).sort()
      return ok(config, sectors.map((sector) => ({ sector })))
    }
    if (method === 'get' && segments.length === 1) {
      let list = [...guestState.benchmarks]
      if (query.sector) {
        list = list.filter((benchmark) => benchmark.sector === query.sector)
      }
      if (query.category) {
        list = list.filter((benchmark) => benchmark.category === query.category)
      }
      list.sort((a, b) => a.category.localeCompare(b.category) || a.aspect.localeCompare(b.aspect))
      return ok(config, clone(list))
    }
    if (method === 'get' && segments.length === 2) {
      const benchmark = guestState.benchmarks.find((item) => item.id === segments[1])
      if (!benchmark) return fail(config, 404, 'Benchmark not found')
      return ok(config, clone(benchmark))
    }
  }

  // Templates
  if (segments[0] === 'templates') {
    if (method === 'post' && segments.length === 3 && segments[1] === 'from-evaluation') {
      const evaluation = evaluationById(segments[2])
      if (!evaluation) return fail(config, 404, 'Evaluation not found')
      const nowIso = new Date().toISOString()
      const template: GuestTemplate = {
        id: guestId('template'),
        name: body.name || 'Plantilla',
        description: body.description || `Plantilla creada desde evaluación`,
        pa_config: {
          selected_aspects: Object.keys(evaluation.evaluaciones_pa || {}),
          questions: clone(evaluation.evaluaciones_pa || {}),
        },
        po_config: {
          selected_aspects: Object.keys(evaluation.evaluaciones_po || {}),
          questions: clone(evaluation.evaluaciones_po || {}),
        },
        is_public: false,
        created_by: GUEST_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      }
      guestState.templates.unshift(template)
      return ok(config, clone(template), 201)
    }

    if (segments.length === 1) {
      if (method === 'get') {
        const list = [...guestState.templates].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
        return ok(config, clone(list))
      }
      if (method === 'post') {
        const nowIso = new Date().toISOString()
        const template: GuestTemplate = {
          id: guestId('template'),
          name: body.name || 'Plantilla',
          description: body.description,
          pa_config: body.pa_config || { selected_aspects: [], questions: {} },
          po_config: body.po_config || { selected_aspects: [], questions: {} },
          is_public: Boolean(body.is_public),
          created_by: GUEST_USER_ID,
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.templates.unshift(template)
        return ok(config, clone(template), 201)
      }
    }

    if (segments.length === 2) {
      const id = segments[1]
      const template = guestState.templates.find((item) => item.id === id)
      if (!template) return fail(config, 404, 'Template not found')
      if (method === 'get') {
        return ok(config, clone(template))
      }
      if (method === 'put' || method === 'patch') {
        const allowed = ['name', 'description', 'pa_config', 'po_config', 'is_public']
        for (const key of allowed) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            ;(template as unknown as Record<string, unknown>)[key] = body[key]
          }
        }
        template.updated_at = new Date().toISOString()
        return ok(config, clone(template))
      }
      if (method === 'delete') {
        guestState.templates = guestState.templates.filter((item) => item.id !== id)
        return ok(config, { message: 'Template deleted successfully' })
      }
    }
  }

  // Schedules
  if (segments[0] === 'schedules') {
    if (segments.length === 1) {
      if (method === 'get') {
        const list = [...guestState.schedules].sort(
          (a, b) => parseLocalDate(a.next_due).getTime() - parseLocalDate(b.next_due).getTime()
        )
        return ok(config, clone(list))
      }
      if (method === 'post') {
        const nowIso = new Date().toISOString()
        const schedule: GuestSchedule = {
          id: guestId('schedule'),
          name: body.name || '',
          frequency: body.frequency || 'quarterly',
          next_due: body.next_due || nowIso,
          reminder_days_before: Number(body.reminder_days_before ?? 7),
          active: body.active ?? true,
          created_by: GUEST_USER_ID,
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.schedules.push(schedule)
        return ok(config, clone(schedule), 201)
      }
    }

    if (segments.length === 2) {
      const id = segments[1]
      const schedule = guestState.schedules.find((item) => item.id === id)
      if (!schedule) return fail(config, 404, 'Schedule not found')
      if (method === 'get') {
        return ok(config, clone(schedule))
      }
      if (method === 'put' || method === 'patch') {
        const allowed = ['name', 'frequency', 'next_due', 'reminder_days_before', 'active']
        for (const key of allowed) {
          if (Object.prototype.hasOwnProperty.call(body, key)) {
            ;(schedule as unknown as Record<string, unknown>)[key] = body[key]
          }
        }
        schedule.updated_at = new Date().toISOString()
        return ok(config, clone(schedule))
      }
      if (method === 'delete') {
        guestState.schedules = guestState.schedules.filter((item) => item.id !== id)
        return ok(config, { message: 'Schedule deleted successfully' })
      }
    }

    if (segments.length === 3 && segments[2] === 'trigger' && method === 'post') {
      const id = segments[1]
      const schedule = guestState.schedules.find((item) => item.id === id)
      if (!schedule) return fail(config, 404, 'Schedule not found')
      const nextDue = nextDueForFrequency(schedule.next_due, schedule.frequency)
      schedule.next_due = nextDue
      schedule.updated_at = new Date().toISOString()
      return ok(config, { message: 'Reminder triggered successfully', next_due: nextDue })
    }
  }

  // Comparison
  if (method === 'get' && segments.length === 3 && segments[0] === 'comparison') {
    const evalA = evaluationById(segments[1])
    const evalB = evaluationById(segments[2])
    if (!evalA) return fail(config, 404, 'Evaluation A not found')
    if (!evalB) return fail(config, 404, 'Evaluation B not found')

    const paBreakdownA = computeBreakdown(evalA.evaluaciones_pa || {}, MATRIZ_PA)
    const paBreakdownB = computeBreakdown(evalB.evaluaciones_pa || {}, MATRIZ_PA)
    const poBreakdownA = computeBreakdown(evalA.evaluaciones_po || {}, MATRIZ_PO)
    const poBreakdownB = computeBreakdown(evalB.evaluaciones_po || {}, MATRIZ_PO)

    const buildRows = (breakdownA: Record<string, number>, breakdownB: Record<string, number>) =>
      Object.keys(breakdownA).map((aspect) => {
        const valA = breakdownA[aspect] || 0
        const valB = breakdownB[aspect] || 0
        const delta = valB - valA
        return {
          aspect,
          eval_a_value: round1(valA),
          eval_b_value: round1(valB),
          delta: round1(delta),
          delta_pct: valA > 0 ? round1((delta / valA) * 100) : null,
        }
      })

    const paPctA = Number(evalA.pa_pct || 0)
    const paPctB = Number(evalB.pa_pct || 0)
    const poPctA = Number(evalA.po_pct || 0)
    const poPctB = Number(evalB.po_pct || 0)
    const generalPctA = Number(evalA.general_pct || 0)
    const generalPctB = Number(evalB.general_pct || 0)

    return ok(config, {
      evaluation_a: clone(evalA),
      evaluation_b: clone(evalB),
      pa_comparison: buildRows(paBreakdownA, paBreakdownB),
      po_comparison: buildRows(poBreakdownA, poBreakdownB),
      overall: {
        eval_a: {
          id: evalA.id,
          fecha: evalA.fecha,
          general_pct: round1(generalPctA),
          pa_pct: round1(paPctA),
          po_pct: round1(poPctA),
        },
        eval_b: {
          id: evalB.id,
          fecha: evalB.fecha,
          general_pct: round1(generalPctB),
          pa_pct: round1(paPctB),
          po_pct: round1(poPctB),
        },
        delta: {
          general_pct: round1(generalPctB - generalPctA),
          pa_pct: round1(paPctB - paPctA),
          po_pct: round1(poPctB - poPctA),
        },
      },
    })
  }

  // Binary exports are not available in guest mode; the UI handles the error toast.
  if (
    (segments[0] === 'pdf') ||
    (segments[0] === 'export') ||
    (segments[0] === 'exports')
  ) {
    return fail(config, 501, 'No disponible en modo invitado')
  }

  return fail(config, 404, `Endpoint no implementado en modo invitado: ${method.toUpperCase()} ${path}`)
}
