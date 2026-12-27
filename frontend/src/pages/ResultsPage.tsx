import { useParams, Link, useSearchParams } from 'react-router-dom'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import {
  RadialBarChart,
  RadialBar,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Cell,
  Tooltip,
  LabelList,
} from 'recharts'
import { Download, Plus, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { cn, formatDate, getScoreColor, parseLocalDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import { BRAND, CHART_SERIES_PA, CHART_SERIES_PO, getScoreHex } from '@/lib/brand'
import type { Maturity, MaturitySummary } from '@/types'

const MATURITY_SCALE = [
  { level: 1, code: 'N1', label: 'Inicial', range: '0–20%' },
  { level: 2, code: 'N2', label: 'Básico', range: '>20–40%' },
  { level: 3, code: 'N3', label: 'Definido', range: '>40–60%' },
  { level: 4, code: 'N4', label: 'Gestionado', range: '>60–80%' },
  { level: 5, code: 'N5', label: 'Optimizado', range: '>80–100%' },
] as const

function maturityLevelMeta(level: number) {
  return MATURITY_SCALE.find((entry) => entry.level === level) || MATURITY_SCALE[0]
}

function maturityPillClasses(level: number) {
  if (level >= 5) return 'bg-colmayor-lime text-colmayor-navy'
  if (level === 4) return 'bg-colmayor-teal text-white'
  if (level === 3) return 'bg-colmayor-teal-100 text-colmayor-teal-800'
  if (level === 2) return 'bg-warning/10 text-warning'
  return 'bg-error/10 text-error'
}

function MaturitySection({ maturity }: { maturity?: Maturity }) {
  if (!maturity || !maturity.overall) return null

  const overall: MaturitySummary = maturity.overall
  const levelMeta = maturityLevelMeta(overall.level)
  const code = overall.code || levelMeta.code
  const pct = Math.max(0, Math.min(100, Number(overall.pct) || 0))
  const aspectEntries = Object.entries(maturity.by_aspect || {})

  return (
    <Card className="mb-0 overflow-hidden">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle>Madurez</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Nivel de madurez de la gestión según tus resultados
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span
              className={cn(
                'inline-flex items-center rounded-full px-3 py-1 text-sm font-bold',
                maturityPillClasses(overall.level)
              )}
            >
              {code} · {overall.label}
            </span>
            <span className="text-3xl font-bold leading-none tracking-tight text-foreground">
              {pct.toFixed(0)}%
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {MATURITY_SCALE.map((entry) => {
              const active = entry.level === overall.level
              const reached = entry.level <= overall.level
              return (
                <div
                  key={entry.level}
                  className={cn(
                    'rounded-lg border px-1.5 py-2 text-center transition-colors sm:px-3',
                    active
                      ? 'border-colmayor-teal bg-colmayor-teal-50 text-colmayor-teal-800'
                      : reached
                      ? 'border-colmayor-teal/30 bg-colmayor-teal-50/40 text-foreground'
                      : 'border-border bg-secondary/30 text-muted-foreground'
                  )}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wide sm:text-xs">
                    {entry.code}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-medium sm:text-xs">
                    {entry.label}
                  </span>
                  <span className="hidden text-[10px] text-muted-foreground sm:block">
                    {entry.range}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-colmayor-navy/[0.06]">
            <div
              className="h-full rounded-full bg-colmayor-teal"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {overall.description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{overall.description}</p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Próximo nivel
            </p>
            {overall.next_label ? (
              <p className="mt-1.5 text-sm font-semibold text-foreground">
                {overall.gap_to_next !== null && overall.gap_to_next !== undefined
                  ? `Faltan ${overall.gap_to_next} pts para N${overall.next_level} ${overall.next_label}`
                  : `Siguiente: N${overall.next_level} ${overall.next_label}`}
              </p>
            ) : (
              <p className="mt-1.5 text-sm font-semibold text-foreground">Nivel máximo alcanzado</p>
            )}
          </div>
          <div className="min-w-0 rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Próxima acción
            </p>
            <p className="mt-1.5 break-words text-sm leading-relaxed text-foreground">
              {overall.next_action || 'Mantener y replicar las buenas prácticas.'}
            </p>
          </div>
        </div>

        {aspectEntries.length > 0 && (
          <div>
            <h3 className="mb-3 text-sm font-medium text-muted-foreground">Madurez por aspecto</h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {aspectEntries.map(([aspect, info]) => {
                const aspectPct = Math.max(0, Math.min(100, Number(info.pct) || 0))
                const aspectMeta = maturityLevelMeta(info.level)
                return (
                  <div
                    key={aspect}
                    className="min-w-0 rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-sm font-semibold leading-snug">{aspect}</p>
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          maturityPillClasses(info.level)
                        )}
                      >
                        {aspectMeta.code} · {info.label || aspectMeta.label}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-colmayor-navy/[0.08]">
                        <div
                          className="h-full rounded-full bg-colmayor-teal"
                          style={{ width: `${aspectPct}%` }}
                        />
                      </div>
                      <span className="shrink-0 text-sm font-bold text-foreground">
                        {aspectPct.toFixed(0)}%
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {info.next_label && info.gap_to_next !== null && info.gap_to_next !== undefined
                        ? `Brecha: ${info.gap_to_next} pts para ${info.next_label}`
                        : 'Nivel máximo alcanzado'}
                    </p>
                    {info.next_action && (
                      <p className="mt-2 break-words text-xs leading-relaxed text-foreground/80">
                        {info.next_action}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Types for ResultsPage
interface ResultsData {
  general_pct: number
  pa_pct: number
  po_pct: number
  priority: 'PA' | 'PO' | 'BALANCED'
  pa_breakdown: Record<string, number>
  po_breakdown: Record<string, number>
  questions: Array<{
    aspect: string
    question: string
    context: string
    rating: number
    percentage: number
  }>
}

// Helper to get gauge color based on percentage
function getGaugeColor(pct: number): string {
  return getScoreHex(pct)
}

// Gauge component using RadialBarChart
function HealthGauge({ percentage }: { percentage: number }) {
  const color = getGaugeColor(percentage)

  return (
    <div className="relative flex items-center justify-center">
      <ResponsiveContainer width={240} height={240}>
        <RadialBarChart
          cx="50%"
          cy="50%"
          innerRadius="60%"
          outerRadius="90%"
          barSize={20}
          data={[{ value: percentage, fill: color }]}
          startAngle={180}
          endAngle={0}
        >
          <RadialBar
            background={{ fill: BRAND.border }}
            dataKey="value"
            cornerRadius={10}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[48px] font-bold leading-none" style={{ color }}>
          {percentage.toFixed(0)}%
        </span>
        <span className="text-sm text-muted-foreground">Cumplimiento General</span>
      </div>
    </div>
  )
}

// Bar chart for PA or PO aspects
function AspectBarChart({
  data,
  title,
  colors,
}: {
  data: { aspect: string; percentage: number }[]
  title: string
  colors: string[]
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <ResponsiveContainer width="100%" height={250}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 5, right: 24, left: 150, bottom: 5 }}
        >
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
          <YAxis type="category" dataKey="aspect" width={140} tick={{ fontSize: 14 }} />
          <Tooltip formatter={(value: number) => [`${value.toFixed(0)}%`, 'Porcentaje']} />
          <Bar dataKey="percentage" radius={[0, 4, 4, 0]}>
            {data.map((_, index) => (
              <Cell key={`cell-${index}`} fill={colors[index % colors.length]} />
            ))}
            <LabelList
              dataKey="percentage"
              position="right"
              formatter={(v: number) => `${v.toFixed(0)}%`}
              style={{ fontSize: 14, fill: BRAND.mutedText }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// Collapsible detail table
function DetailTable({
  questions,
}: {
  questions: ResultsData['questions']
}) {
  const [expandedAspect, setExpandedAspect] = useState<string | null>(null)

  // Group questions by aspect
  const groupedQuestions = questions.reduce(
    (acc, q) => {
      if (!acc[q.aspect]) acc[q.aspect] = []
      acc[q.aspect].push(q)
      return acc
    },
    {} as Record<string, typeof questions>
  )

  const aspects = Object.keys(groupedQuestions).sort()

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground mb-3">
        Detalle de Preguntas
      </h3>
      {aspects.map((aspect) => (
        <div key={aspect} className="border rounded-lg overflow-hidden">
          <button
            onClick={() =>
              setExpandedAspect(expandedAspect === aspect ? null : aspect)
            }
            aria-expanded={expandedAspect === aspect}
            className="w-full flex items-center justify-between p-3 bg-secondary hover:bg-secondary/80 transition-colors"
          >
            <span className="font-medium">{aspect}</span>
            <div className="flex items-center gap-2">
              <Badge
                variant={
                  groupedQuestions[aspect][0].percentage >= 75
                    ? 'success'
                    : groupedQuestions[aspect][0].percentage >= 60
                    ? 'warning'
                    : 'error'
                }
              >
                {groupedQuestions[aspect].length} preguntas
              </Badge>
              {expandedAspect === aspect ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>
          {expandedAspect === aspect && (
            <div className="overflow-x-auto p-3">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 text-muted-foreground">Pregunta</th>
                    <th className="text-center py-2 text-muted-foreground w-20">
                      Puntuacion
                    </th>
                    <th className="text-right py-2 text-muted-foreground w-20">
                      Porcentaje
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groupedQuestions[aspect].map((q, idx) => (
                    <tr key={idx} className="border-b last:border-0">
                      <td className="py-2">
                        <p className="font-medium">{q.question}</p>
                        {q.context && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {q.context}
                          </p>
                        )}
                      </td>
                      <td className="text-center py-2">
                        <Badge variant="default">{q.rating}/5</Badge>
                      </td>
                      <td className="text-right py-2">
                        <span className={cn('font-semibold', getScoreColor(q.percentage))}>
                          {q.percentage.toFixed(0)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// PDF download handler
async function handleDownloadPDF(id: string) {
  try {
    const response = await api.get(`/pdf/${id}`, { responseType: 'blob' })
    const url = window.URL.createObjectURL(new Blob([response.data]))
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `auditoria-${id}.pdf`)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.URL.revokeObjectURL(url)
  } catch (error) {
    toast.error('Error al descargar el PDF')
  }
}

// Excel export handler
async function handleDownloadExcel(id: string) {
  try {
    const response = await api.get(`/export/excel/${id}`, { responseType: 'blob' })
    const url = window.URL.createObjectURL(new Blob([response.data]))
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `auditoria-${id}.xlsx`)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.URL.revokeObjectURL(url)
  } catch (error) {
    toast.error('Error al descargar el Excel')
  }
}

export function ResultsPage() {
  const { id: idParam } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const idFromQuery = searchParams.get('id')
  const requestedId = idParam || idFromQuery || ''

  // When no id is supplied, resolve the latest evaluation.
  const { data: evaluations, isLoading: evaluationsLoading } = useQuery({
    queryKey: ['evaluations'],
    queryFn: async () => {
      const response = await api.get('/evaluations')
      return (response.data || []) as Array<{ id: string; fecha: string }>
    },
    enabled: !requestedId,
  })

  const latestEvaluation =
    evaluations && evaluations.length > 0
      ? [...evaluations].sort(
          (a, b) => parseLocalDate(b.fecha).getTime() - parseLocalDate(a.fecha).getTime()
        )[0]
      : undefined
  const id = requestedId || latestEvaluation?.id || ''

  const { data: evaluation, isLoading: evaluationLoading } = useQuery({
    queryKey: ['evaluations', id],
    queryFn: async () => {
      const response = await api.get(`/evaluations/${id}`)
      return response.data
    },
    enabled: !!id,
    retry: false,
  })

  const { data: actionPlans } = useQuery({
    queryKey: ['action-plans', id],
    queryFn: async () => {
      const response = await api.get('/action-plans', { params: { evaluation_id: id } })
      return response.data
    },
    enabled: !!id,
  })

  // Build results data from evaluation (API now provides enriched data)
  const resultsData: ResultsData | null = evaluation
    ? {
        general_pct: Number(evaluation.general_pct ?? 0),
        pa_pct: Number(evaluation.pa_pct ?? 0),
        po_pct: Number(evaluation.po_pct ?? 0),
        priority: evaluation.pa_pct < evaluation.po_pct - 5
          ? 'PA'
          : evaluation.po_pct < evaluation.pa_pct - 5
          ? 'PO'
          : 'BALANCED',
        pa_breakdown: evaluation.pa_breakdown || {},
        po_breakdown: evaluation.po_breakdown || {},
        questions: evaluation.questions || [],
      }
    : null

  if (evaluationLoading || (!requestedId && evaluationsLoading)) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Cargando resultados...</p>
      </div>
    )
  }

  if (!id) {
    return (
      <div className="space-y-6">
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">Resultados</h1>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <p className="text-muted-foreground text-center">
              Aún no hay evaluaciones registradas. Crea tu primera evaluación para ver los resultados.
            </p>
            <Link to="/evaluate" className="mt-4">
              <Button>Nueva evaluación</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!evaluation || !resultsData) {
    return (
      <div className="space-y-6">
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">Resultados</h1>
        <p className="text-muted-foreground">No se encontró la evaluación.</p>
        <div className="flex gap-2">
          <Link to="/evaluate">
            <Button>Nueva evaluación</Button>
          </Link>
          <Link to="/history">
            <Button variant="outline">Ver historial</Button>
          </Link>
        </div>
      </div>
    )
  }

  // PA aspects data for bar chart
  const paAspects = [
    { aspect: 'PLANEACIÓN', percentage: resultsData.pa_breakdown['PLANEACIÓN'] || 0 },
    { aspect: 'ORGANIZACIÓN', percentage: resultsData.pa_breakdown['ORGANIZACIÓN'] || 0 },
    { aspect: 'DIRECCIÓN', percentage: resultsData.pa_breakdown['DIRECCIÓN'] || 0 },
    { aspect: 'CONTROL', percentage: resultsData.pa_breakdown['CONTROL'] || 0 },
  ]

  // PO aspects data for bar chart
  const poAspects = [
    { aspect: 'LOGÍSTICA DE COMPRAS', percentage: resultsData.po_breakdown['LOGÍSTICA DE COMPRAS'] || 0 },
    { aspect: 'GESTIÓN DE PRODUCCIÓN', percentage: resultsData.po_breakdown['GESTIÓN DE PRODUCCIÓN'] || 0 },
    { aspect: 'LOGÍSTICA EXTERNA', percentage: resultsData.po_breakdown['LOGÍSTICA EXTERNA'] || 0 },
  ]

  const existingActionPlan = actionPlans && actionPlans.length > 0

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">Resultados</h1>
          <p className="text-muted-foreground">
            Evaluación del {formatDate(evaluation.fecha)}
          </p>
          <div className="mt-2">
            <Badge
              variant={
                resultsData.priority === 'PA'
                  ? 'default'
                  : resultsData.priority === 'PO'
                  ? 'warning'
                  : 'success'
              }
            >
              {resultsData.priority === 'PA'
                ? 'Prioridad: Gestión (PA)'
                : resultsData.priority === 'PO'
                ? 'Prioridad: Operaciones (PO)'
                : 'Prioridad: Balanceado'}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => handleDownloadPDF(evaluation.id)}
          >
            <Download className="w-4 h-4 mr-2" />
            Descargar PDF
          </Button>
          <Button
            variant="outline"
            onClick={() => handleDownloadExcel(evaluation.id)}
          >
            <Download className="w-4 h-4 mr-2" />
            Exportar Excel
          </Button>
          {existingActionPlan ? (
            <Link to={`/action-plans?evaluation_id=${evaluation.id}`}>
              <Button>
                <ExternalLink className="w-4 h-4 mr-2" />
                Ver Plan de Accion
              </Button>
            </Link>
          ) : (
            <Link to={`/action-plans?evaluation_id=${evaluation.id}`}>
              <Button>
                <Plus className="w-4 h-4 mr-2" />
                Crear Plan de Accion
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Summary bento */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <Card className="mb-0 flex flex-col">
          <CardHeader>
            <CardTitle>Indice de Salud</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 items-center justify-center pb-2">
            <HealthGauge percentage={resultsData.general_pct} />
          </CardContent>
        </Card>
        <Card className="mb-0 flex flex-col">
          <CardContent className="flex flex-1 flex-col justify-center py-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-muted-foreground">PA (Gestion)</p>
                <p className={cn('mt-1 text-4xl font-bold', getScoreColor(resultsData.pa_pct))}>
                  {resultsData.pa_pct.toFixed(0)}%
                </p>
              </div>
              <Badge
                variant={
                  resultsData.pa_pct >= 75 ? 'success' : resultsData.pa_pct >= 60 ? 'warning' : 'error'
                }
              >
                {resultsData.pa_pct >= 75 ? 'Bueno' : resultsData.pa_pct >= 60 ? 'Regular' : 'Necesita mejorar'}
              </Badge>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Nivel de cumplimiento de los procesos administrativos.
            </p>
          </CardContent>
        </Card>
        <Card className="mb-0 flex flex-col">
          <CardContent className="flex flex-1 flex-col justify-center py-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-muted-foreground">PO (Operaciones)</p>
                <p className={cn('mt-1 text-4xl font-bold', getScoreColor(resultsData.po_pct))}>
                  {resultsData.po_pct.toFixed(0)}%
                </p>
              </div>
              <Badge
                variant={
                  resultsData.po_pct >= 75 ? 'success' : resultsData.po_pct >= 60 ? 'warning' : 'error'
                }
              >
                {resultsData.po_pct >= 75 ? 'Bueno' : resultsData.po_pct >= 60 ? 'Regular' : 'Necesita mejorar'}
              </Badge>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Nivel de cumplimiento de los procesos operativos.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Maturity */}
      <MaturitySection maturity={evaluation.maturity as Maturity | undefined} />

      {/* PA and PO bar charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="mb-0">
          <CardHeader>
            <CardTitle>Desglose PA - Gestion</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden">
              <AspectBarChart
                data={paAspects}
                title="Porcentaje por aspecto"
                colors={[...CHART_SERIES_PA]}
              />
            </div>
          </CardContent>
        </Card>
        <Card className="mb-0">
          <CardHeader>
            <CardTitle>Desglose PO - Operaciones</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden">
              <AspectBarChart
                data={poAspects}
                title="Porcentaje por aspecto"
                colors={[...CHART_SERIES_PO]}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Detail Table */}
      {resultsData.questions.length > 0 && (
        <Card>
          <CardContent className="pt-6">
            <DetailTable questions={resultsData.questions} />
          </CardContent>
        </Card>
      )}

    </div>
  )
}