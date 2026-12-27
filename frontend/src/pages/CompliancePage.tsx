import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { useEvaluations } from '@/hooks/useApi'
import { useStandards } from '@/hooks/useStandards'
import { ShieldCheck, ExternalLink, AlertCircle } from 'lucide-react'
import { cn, formatDate, parseLocalDate } from '@/lib/utils'
import type { StandardChapter, StandardStatus } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

function statusVariant(status: StandardStatus | string) {
  if (status === 'Cumple') return 'success' as const
  if (status === 'Parcial') return 'warning' as const
  return 'error' as const
}

function barColor(status: StandardStatus | string) {
  if (status === 'Cumple') return 'bg-colmayor-teal'
  if (status === 'Parcial') return 'bg-colmayor-orange'
  return 'bg-error'
}

function ChapterCard({ chapter }: { chapter: StandardChapter }) {
  const pct = Math.max(0, Math.min(100, Number(chapter.compliance_pct) || 0))
  return (
    <Card className="mb-0 flex min-w-0 flex-col overflow-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-colmayor-navy text-base font-bold text-white">
            {chapter.code}
          </span>
          <div className="min-w-0">
            <h3 className="break-words text-base font-semibold leading-snug text-foreground">
              {chapter.title}
            </h3>
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Capítulo {chapter.code}
            </p>
          </div>
        </div>
        <Badge variant={statusVariant(chapter.status)} className="shrink-0">
          {chapter.status}
        </Badge>
      </div>

      <p className="mt-3 break-words text-sm leading-relaxed text-muted-foreground">
        {chapter.description}
      </p>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Cumplimiento del capítulo</span>
          <b className="text-sm text-foreground">{pct.toFixed(0)}%</b>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-colmayor-navy/[0.06]">
          <div
            className={cn('h-full rounded-full transition-all', barColor(chapter.status))}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {chapter.aspects && chapter.aspects.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {chapter.aspects.map((item) => (
            <span
              key={item.aspect}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-colmayor-navy/[0.09] bg-[#F8FAF9] px-2.5 py-1 text-xs text-foreground"
            >
              <span
                className={cn(
                  'rounded px-1 text-[10px] font-bold uppercase',
                  item.category === 'PA'
                    ? 'bg-colmayor-navy text-white'
                    : 'bg-colmayor-teal-600 text-white'
                )}
              >
                {item.category}
              </span>
              <span className="break-words">{item.aspect}</span>
              <b className="shrink-0">{Math.round(Number(item.pct) || 0)}%</b>
            </span>
          ))}
        </div>
      )}
    </Card>
  )
}

export function CompliancePage() {
  const { data: evaluations, isLoading: evaluationsLoading } = useEvaluations()
  const [searchParams, setSearchParams] = useSearchParams()

  const sortedEvaluations = useMemo(
    () =>
      [...(evaluations || [])].sort(
        (a, b) => parseLocalDate(b.fecha).getTime() - parseLocalDate(a.fecha).getTime()
      ),
    [evaluations]
  )

  const requestedId = searchParams.get('evaluation_id') || ''
  const selectedId = requestedId && sortedEvaluations.some((item) => item.id === requestedId)
    ? requestedId
    : sortedEvaluations[0]?.id || ''

  const { data: standards, isLoading: standardsLoading, isError } = useStandards(selectedId)

  const handleSelect = (id: string) => {
    setSearchParams({ evaluation_id: id })
  }

  if (evaluationsLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando evaluaciones...</p>
      </div>
    )
  }

  if (sortedEvaluations.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Cumplimiento ISO
          </h1>
          <p className="mt-1 text-muted-foreground">
            Cumplimiento referencial frente a los capítulos 4 a 10 de la norma ISO 9001.
          </p>
        </div>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <ShieldCheck className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no hay evaluaciones registradas. Realiza tu primera evaluación para calcular el
              cumplimiento ISO referencial.
            </p>
            <Link to="/evaluate" className="mt-4">
              <Button>Nueva evaluación</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  const overallPct = Math.max(
    0,
    Math.min(100, Number(standards?.overall_pct ?? sortedEvaluations[0]?.general_pct ?? 0))
  )
  const chapters = standards?.chapters || []
  const framework = standards?.framework || 'ISO 9001 (referencial)'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Cumplimiento ISO
          </h1>
          <p className="mt-1 text-muted-foreground">
            Cumplimiento referencial frente a los capítulos 4 a 10 de la norma ISO 9001.
          </p>
        </div>
        <div className="w-full lg:w-auto lg:min-w-[320px]">
          <label htmlFor="compliance-evaluation" className="mb-1 block text-sm font-medium">
            Evaluación
          </label>
          <select
            id="compliance-evaluation"
            value={selectedId}
            onChange={(event) => handleSelect(event.target.value)}
            className={SELECT_CLASS}
          >
            {sortedEvaluations.map((evaluation, index) => (
              <option key={evaluation.id} value={evaluation.id}>
                {formatDate(evaluation.fecha)}
                {index === 0 ? ' · Última' : ''} · {Number(evaluation.general_pct ?? 0).toFixed(0)}%
              </option>
            ))}
          </select>
        </div>
      </div>

      {standardsLoading ? (
        <div className="flex h-52 items-center justify-center">
          <p className="text-muted-foreground">Calculando cumplimiento...</p>
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-error" />
            <p className="text-muted-foreground">
              No se pudo calcular el cumplimiento ISO para esta evaluación.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Overall */}
          <Card className="mb-0 overflow-hidden">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-2 rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-colmayor-teal-800">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {framework}
                </span>
                <h2 className="mt-3 text-xl font-semibold tracking-tight text-foreground">
                  Cumplimiento global referencial
                </h2>
                <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                  Promedio de cumplimiento de los capítulos evaluados a partir de los aspectos PA y PO
                  de la evaluación seleccionada.
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-5">
                <div>
                  <p className="text-[48px] font-bold leading-none tracking-[-0.04em] text-colmayor-teal-700">
                    {overallPct.toFixed(0)}%
                  </p>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Cumplimiento
                  </p>
                </div>
                <Link to={`/results?id=${selectedId}`}>
                  <Button variant="outline">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Ver resultados
                  </Button>
                </Link>
              </div>
            </div>
            <div className="mt-5 h-3 overflow-hidden rounded-full bg-colmayor-navy/[0.06]">
              <div
                className="h-full rounded-full bg-colmayor-teal"
                style={{ width: `${overallPct}%` }}
              />
            </div>
          </Card>

          {/* Chapters */}
          {chapters.length > 0 && (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  Capítulos ISO 9001
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {(['Cumple', 'Parcial', 'Brecha'] as const).map((status) => (
                    <span key={status} className="inline-flex items-center gap-1.5">
                      <Badge variant={statusVariant(status)}>{status}</Badge>
                      <span>
                        {chapters.filter((chapter) => chapter.status === status).length}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {chapters.map((chapter) => (
                  <ChapterCard key={chapter.code} chapter={chapter} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
