import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import {
  GUEST_USER_ID,
  MATRIZ_PA,
  MATRIZ_PO,
  clone,
  computeBreakdown,
  computeRecommendations,
  computeResultSummary,
  computeStandards,
  enrichEvaluation,
  guestId,
  guestState,
  parseDueDateMs,
  type GuestActionPlan,
  type GuestEvaluation,
  type GuestNotificationPreferences,
  type GuestProcess,
  type GuestRatingValues,
  type GuestSchedule,
  type GuestTemplate,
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

export async function guestAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const { path, method, query, segments, body } = parseRequest(config)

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
          created_at: nowIso,
          updated_at: nowIso,
        }
        guestState.evaluations.unshift(evaluation)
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
