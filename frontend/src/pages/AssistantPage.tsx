import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useEvaluations, useMatrices } from '@/hooks/useApi'
import {
  useAssistantActionPlanDraft,
  useAssistantRootCause,
  useAssistantSummary,
} from '@/hooks/useAssistant'
import { Sparkles, Copy, Check, AlertCircle } from 'lucide-react'
import { formatDate, parseLocalDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { AssistantActionPlanDraft } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const LINK_BUTTON_CLASS =
  'inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border bg-white px-4 text-sm font-medium text-foreground transition-colors hover:border-colmayor-teal-300 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2'

const FALLBACK_PA_ASPECTS = [
  'PLANEACIÓN',
  'ORGANIZACIÓN',
  'DIRECCIÓN',
  'CONTROL',
]
const FALLBACK_PO_ASPECTS = [
  'LOGÍSTICA DE COMPRAS',
  'GESTIÓN DE PRODUCCIÓN',
  'LOGÍSTICA EXTERNA',
]

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { detail?: unknown } } }).response
    const detail = response?.data?.detail
    if (typeof detail === 'string' && detail) return detail
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: string }
      if (first && typeof first.msg === 'string') return first.msg
    }
  }
  if (error instanceof Error && error.message) return error.message
  return fallback
}

function SourceBadge({ source, testId }: { source: 'reglas' | 'llm'; testId: string }) {
  const isLlm = source === 'llm'
  return (
    <span
      data-testid={testId}
      data-source={source}
      className={
        isLlm
          ? 'inline-flex items-center rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-colmayor-teal-800'
          : 'inline-flex items-center rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground'
      }
    >
      {isLlm ? 'Fuente: IA (LLM)' : 'Fuente: Reglas deterministas'}
    </span>
  )
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-error/25 bg-error/10 px-4 py-3 text-sm text-error">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="break-words">{message}</span>
    </div>
  )
}

export function AssistantPage() {
  const {
    data: evaluations,
    isLoading: evaluationsLoading,
    isError: evaluationsError,
  } = useEvaluations()
  const { data: matricesData } = useMatrices()
  const summaryMutation = useAssistantSummary()
  const draftMutation = useAssistantActionPlanDraft()
  const rootCauseMutation = useAssistantRootCause()

  const [selectedId, setSelectedId] = useState('')
  const [aspect, setAspect] = useState('')
  const [rootTitle, setRootTitle] = useState('')
  const [rootDescription, setRootDescription] = useState('')
  const [copied, setCopied] = useState(false)

  const sortedEvaluations = useMemo(
    () =>
      [...(evaluations || [])].sort(
        (a, b) => parseLocalDate(b.fecha).getTime() - parseLocalDate(a.fecha).getTime()
      ),
    [evaluations]
  )

  const selectedEvaluation =
    sortedEvaluations.find((evaluation) => evaluation.id === selectedId) || sortedEvaluations[0]
  const effectiveEvaluationId = selectedEvaluation?.id || ''

  useEffect(() => {
    if (selectedId && !sortedEvaluations.some((evaluation) => evaluation.id === selectedId)) {
      setSelectedId('')
    }
  }, [selectedId, sortedEvaluations])

  const matrices = matricesData as
    | { PA?: Record<string, unknown>; PO?: Record<string, unknown> }
    | undefined
  const paAspects = Object.keys(matrices?.PA || {})
  const poAspects = Object.keys(matrices?.PO || {})
  const aspectGroups = [
    { label: 'PA', options: paAspects.length > 0 ? paAspects : FALLBACK_PA_ASPECTS },
    { label: 'PO', options: poAspects.length > 0 ? poAspects : FALLBACK_PO_ASPECTS },
  ]

  const generateSummary = () => {
    if (!effectiveEvaluationId) {
      toast.error('Selecciona una evaluación para generar el resumen')
      return
    }
    summaryMutation.mutate({ evaluation_id: effectiveEvaluationId })
  }

  const proposePlan = () => {
    if (!effectiveEvaluationId) {
      toast.error('Selecciona una evaluación para proponer un plan')
      return
    }
    draftMutation.mutate({
      evaluation_id: effectiveEvaluationId,
      ...(aspect ? { aspect } : {}),
    })
    setCopied(false)
  }

  const copyPlan = async (draft: AssistantActionPlanDraft['draft']) => {
    const text = [
      `Título: ${draft.title}`,
      `Acción: ${draft.action}`,
      `Por qué: ${draft.why}`,
      `Dónde: ${draft.where}`,
      `Cómo: ${draft.how}`,
      `Cuánto: ${draft.how_much}`,
      `Responsable: ${draft.responsible}`,
      `Fecha límite: ${draft.due_date}`,
      `Avance: ${draft.progress}%`,
    ].join('\n')
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(text)
      setCopied(true)
      toast.success('Plan copiado al portapapeles')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('No se pudo copiar el plan al portapapeles')
    }
  }

  const handleRootCause = (event: FormEvent) => {
    event.preventDefault()
    if (!rootTitle.trim()) {
      toast.error('El título es obligatorio')
      return
    }
    rootCauseMutation.mutate({
      title: rootTitle.trim(),
      ...(rootDescription.trim() ? { description: rootDescription.trim() } : {}),
    })
  }

  const summaryData = summaryMutation.data
  const draftData = draftMutation.data
  const rootCauseData = rootCauseMutation.data

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Sparkles className="h-7 w-7 shrink-0 text-colmayor-teal" aria-hidden="true" />
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Asistente de Mejora
          </h1>
        </div>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          Genera sugerencias deterministas de mejora, planes de acción y análisis de causa raíz a
          partir de tus evaluaciones y registros del sistema de gestión.
        </p>
      </div>

      {/* Evaluation + aspect selector */}
      <Card className="mb-0">
        <CardHeader>
          <CardTitle>Contexto de la sugerencia</CardTitle>
          <p className="text-sm text-muted-foreground">
            Selecciona la evaluación y, si lo deseas, el aspecto que quieres priorizar.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {evaluationsLoading ? (
            <p className="text-sm text-muted-foreground">Cargando evaluaciones...</p>
          ) : evaluationsError ? (
            <ErrorAlert message="No se pudieron cargar las evaluaciones. Intenta de nuevo más tarde." />
          ) : sortedEvaluations.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-secondary/40 px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Aún no tienes evaluaciones registradas. Crea una evaluación para usar el resumen y el
                plan de acción sugerido.
              </p>
              <Link to="/evaluate" className={LINK_BUTTON_CLASS}>
                Crear evaluación
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="assistant-evaluation" className="mb-1 block text-sm font-medium">
                  Evaluación
                </label>
                <select
                  id="assistant-evaluation"
                  value={effectiveEvaluationId}
                  onChange={(event) => {
                    setSelectedId(event.target.value)
                    summaryMutation.reset()
                    draftMutation.reset()
                    setCopied(false)
                  }}
                  className={SELECT_CLASS}
                >
                  {sortedEvaluations.map((evaluation) => (
                    <option key={evaluation.id} value={evaluation.id}>
                      {formatDate(evaluation.fecha)} · {evaluation.general_pct}%
                    </option>
                  ))}
                </select>
                {effectiveEvaluationId && (
                  <Link
                    to={`/results/${encodeURIComponent(effectiveEvaluationId)}`}
                    className="mt-2 inline-block text-sm font-semibold text-colmayor-teal-700 hover:underline"
                  >
                    Ver resultados de la evaluación
                  </Link>
                )}
              </div>
              <div className="min-w-0">
                <label htmlFor="assistant-aspect" className="mb-1 block text-sm font-medium">
                  Aspecto a priorizar (opcional)
                </label>
                <select
                  id="assistant-aspect"
                  value={aspect}
                  onChange={(event) => setAspect(event.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Aspecto con mayor brecha</option>
                  {aspectGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map((option) => (
                        <option key={`${group.label}-${option}`} value={option}>
                          {option}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Summary */}
        <Card className="mb-0 min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>Resumen ejecutivo</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Panorama de la evaluación y del cumplimiento del sistema de gestión.
                </p>
              </div>
              <Button
                variant="brand"
                onClick={generateSummary}
                disabled={!effectiveEvaluationId || summaryMutation.isPending}
              >
                {summaryMutation.isPending ? 'Generando...' : 'Generar resumen'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {!effectiveEvaluationId ? (
              <p className="text-sm text-muted-foreground">
                Selecciona una evaluación para generar el resumen.
              </p>
            ) : summaryMutation.isError ? (
              <ErrorAlert
                message={extractErrorMessage(
                  summaryMutation.error,
                  'No se pudo generar el resumen. Intenta de nuevo.'
                )}
              />
            ) : summaryData ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={summaryData.source} testId="assistant-summary-source" />
                </div>
                <p className="break-words text-sm leading-relaxed text-foreground">
                  {summaryData.summary}
                </p>

                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex items-center rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-1 text-xs font-bold text-colmayor-teal-800">
                    General: {summaryData.metrics.general_pct}%
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-secondary px-3 py-1 text-xs font-bold text-foreground">
                    Nivel: {summaryData.metrics.maturity_code} {summaryData.metrics.maturity_label}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Cumplimiento ISO: {summaryData.metrics.overall_compliance}%
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    NC abiertas: {summaryData.metrics.open_nonconformities}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Riesgos altos: {summaryData.metrics.high_open_risks}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Planes pendientes: {summaryData.metrics.pending_actions}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Documentos vigentes: {summaryData.metrics.current_documents}
                  </span>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    Destacados
                  </h4>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                    {summaryData.highlights.map((highlight) => (
                      <li key={highlight} className="break-words">
                        {highlight}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    Prioridades
                  </h4>
                  {summaryData.priorities.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No hay aspectos por debajo del 60% de cumplimiento.
                    </p>
                  ) : (
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                      {summaryData.priorities.map((priority, index) => (
                        <li key={`${index}-${priority}`} className="break-words">
                          {priority}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Presiona «Generar resumen» para obtener el análisis de la evaluación seleccionada.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Action plan draft */}
        <Card className="mb-0 min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>Plan de acción sugerido</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Borrador editable basado en el aspecto seleccionado o en la mayor brecha.
                </p>
              </div>
              <Button
                variant="brand"
                onClick={proposePlan}
                disabled={!effectiveEvaluationId || draftMutation.isPending}
              >
                {draftMutation.isPending ? 'Proponiendo...' : 'Proponer plan de acción'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!effectiveEvaluationId ? (
              <p className="text-sm text-muted-foreground">
                Selecciona una evaluación para proponer un plan de acción.
              </p>
            ) : draftMutation.isError ? (
              <ErrorAlert
                message={extractErrorMessage(
                  draftMutation.error,
                  'No se pudo proponer el plan de acción. Intenta de nuevo.'
                )}
              />
            ) : draftData ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={draftData.source} testId="assistant-draft-source" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-1 text-xs font-bold text-colmayor-teal-800">
                    {draftData.aspect}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Brecha actual: {draftData.current_pct}%
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-foreground">
                    Nivel {draftData.maturity_code}
                  </span>
                </div>
                <p className="break-words text-sm text-muted-foreground">{draftData.rationale}</p>

                <dl className="grid grid-cols-1 gap-3 rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-4 sm:grid-cols-2">
                  {[
                    ['Título', draftData.draft.title],
                    ['Acción', draftData.draft.action],
                    ['Por qué', draftData.draft.why],
                    ['Dónde', draftData.draft.where],
                    ['Cómo', draftData.draft.how],
                    ['Cuánto', draftData.draft.how_much],
                    ['Responsable', draftData.draft.responsible],
                    ['Fecha límite', draftData.draft.due_date],
                    ['Avance', `${draftData.draft.progress}%`],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                        {label}
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-foreground">{value}</dd>
                    </div>
                  ))}
                </dl>

                <p className="rounded-lg border border-colmayor-yellow-200 bg-colmayor-yellow-50 px-3 py-2 text-xs leading-relaxed text-[#8A5A06]">
                  Sugerencia determinista: revisa y ajusta el plan antes de llevarlo a tus planes de
                  acción.
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => copyPlan(draftData.draft)}>
                    {copied ? <Check className="mr-1 h-4 w-4" /> : <Copy className="mr-1 h-4 w-4" />}
                    {copied ? 'Copiado' : 'Copiar plan'}
                  </Button>
                  <Link to="/action-plans" className={LINK_BUTTON_CLASS}>
                    Ir a planes de acción
                  </Link>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Presiona «Proponer plan de acción» para generar un borrador con el aspecto de mayor
                brecha o el aspecto seleccionado.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Root cause */}
        <Card className="mb-0 min-w-0 xl:col-span-2">
          <CardHeader>
            <CardTitle>Análisis de causa raíz</CardTitle>
            <p className="text-sm text-muted-foreground">
              Sugerencia guiada con la metodología de los 5 porqués y categoría Ishikawa.
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            <form onSubmit={handleRootCause} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="root-cause-title" className="mb-1 block text-sm font-medium">
                    Título de la no conformidad o problema *
                  </label>
                  <Input
                    id="root-cause-title"
                    value={rootTitle}
                    onChange={(event) => setRootTitle(event.target.value)}
                    placeholder="Ej: Falta de registro de temperaturas en producción"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="root-cause-description" className="mb-1 block text-sm font-medium">
                    Descripción (opcional)
                  </label>
                  <textarea
                    id="root-cause-description"
                    value={rootDescription}
                    onChange={(event) => setRootDescription(event.target.value)}
                    placeholder="Detalle del problema observado..."
                    className={TEXTAREA_CLASS}
                  />
                </div>
              </div>
              <div>
                <Button type="submit" variant="brand" disabled={rootCauseMutation.isPending}>
                  {rootCauseMutation.isPending ? 'Sugiriendo...' : 'Sugerir causa raíz'}
                </Button>
              </div>
            </form>

            {rootCauseMutation.isError && (
              <ErrorAlert
                message={extractErrorMessage(
                  rootCauseMutation.error,
                  'No se pudo sugerir la causa raíz. Intenta de nuevo.'
                )}
              />
            )}

            {rootCauseData && (
              <div className="space-y-4 rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={rootCauseData.source} testId="assistant-root-cause-source" />
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                    Los 5 porqués
                  </h4>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                    {rootCauseData.five_whys.map((why) => (
                      <li key={why} className="break-words">
                        {why}
                      </li>
                    ))}
                  </ol>
                </div>
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      Causa raíz probable
                    </dt>
                    <dd className="mt-0.5 break-words text-sm text-foreground">
                      {rootCauseData.root_cause_guess}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      Categoría Ishikawa
                    </dt>
                    <dd className="mt-0.5 break-words text-sm text-foreground">
                      {rootCauseData.ishikawa_category}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      Acción correctiva
                    </dt>
                    <dd className="mt-0.5 break-words text-sm text-foreground">
                      {rootCauseData.corrective_action}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      Acción preventiva
                    </dt>
                    <dd className="mt-0.5 break-words text-sm text-foreground">
                      {rootCauseData.preventive_action}
                    </dd>
                  </div>
                </dl>
                <p className="rounded-lg border border-colmayor-yellow-200 bg-colmayor-yellow-50 px-3 py-2 text-xs leading-relaxed text-[#8A5A06]">
                  Sugerencia determinista: valida la causa raíz y las acciones propuestas antes de
                  registrarlas en una no conformidad.
                </p>
                <div>
                  <Link to="/nonconformities" className={LINK_BUTTON_CLASS}>
                    Ir a no conformidades
                  </Link>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
