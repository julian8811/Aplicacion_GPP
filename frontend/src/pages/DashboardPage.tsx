import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/hooks/useAuth'
import api from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { useActionPlans } from '@/hooks/useApi'
import { useActionPlanStats } from '@/hooks/useActionPlanStats'
import { ClipboardList, Eye, PlusCircle } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { Skeleton } from '@/components/shared/Skeleton'
import { BRAND } from '@/lib/brand'

const ASPECT_BAR_COLORS = [BRAND.navy, BRAND.teal, BRAND.cyan, BRAND.lime, BRAND.yellow, BRAND.orange]

function formatShortDate(date: string | Date) {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(date))
    .replace('.', '')
}

function scorePillClasses(pct: number) {
  if (pct >= 75) return 'bg-colmayor-teal-50 text-colmayor-teal-700'
  if (pct >= 60) return 'bg-colmayor-orange-50 text-[#9A540E]'
  return 'bg-[#FDF0EF] text-error'
}

function planStatusMeta(status?: string) {
  const normalized = (status || '').toLowerCase()
  if (normalized === 'completada' || normalized === 'completado') {
    return { label: 'Completada', color: 'bg-colmayor-teal', text: 'text-colmayor-teal-700' }
  }
  if (normalized === 'en_progreso') {
    return { label: 'En progreso', color: 'bg-colmayor-orange', text: 'text-[#9A540E]' }
  }
  return { label: 'Pendiente', color: 'bg-error', text: 'text-error' }
}

export function DashboardPage() {
  const { user, isGuest } = useAuth()

  const { data: evaluations, isLoading } = useQuery({
    queryKey: ['evaluations'],
    queryFn: async () => {
      const response = await api.get('/evaluations')
      return response.data
    },
  })

  const { data: stats } = useActionPlanStats()
  const { data: plans } = useActionPlans()

  const latestEval = evaluations?.[0]

  const { data: latestDetail } = useQuery({
    queryKey: ['evaluation-detail', latestEval?.id],
    queryFn: async () => {
      const response = await api.get(`/evaluations/${latestEval.id}`)
      return response.data
    },
    enabled: !!latestEval?.id,
  })

  const healthPct = latestEval ? Number(latestEval.general_pct ?? 0) : 0
  const gaugeRing = latestEval
    ? `conic-gradient(${healthPct >= 60 ? BRAND.lime : BRAND.orange} 0 ${healthPct}%, rgba(255,255,255,0.18) ${healthPct}% 100%)`
    : 'rgba(255,255,255,0.14)'

  const breakdown = latestDetail?.pa_breakdown && Object.keys(latestDetail.pa_breakdown).length > 0
    ? latestDetail.pa_breakdown
    : latestDetail?.po_breakdown || {}
  const breakdownEntries: Array<[string, number]> = Object.entries(breakdown)
  const breakdownTitle = latestDetail?.pa_breakdown && Object.keys(latestDetail.pa_breakdown).length > 0
    ? 'Aspectos PA'
    : 'Aspectos PO'

  const displayName = isGuest ? 'Invitado' : user?.email?.split('@')[0] || 'Usuario'

  return (
    <div className="space-y-8">
      {/* Page head */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-foreground md:text-[34px]">
            Hola, {displayName}
          </h1>
          <p className="mt-2 text-base text-muted-foreground">
            Así van tus procesos este mes en el establecimiento.
          </p>
          {isGuest && (
            <p className="mt-2 text-sm text-muted-foreground">Modo invitado · los cambios no se guardarán</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/history">
            <Button variant="outline">
              <Eye className="mr-2 h-4 w-4" />
              Historial
            </Button>
          </Link>
          <Link to="/evaluate">
            <Button>
              <PlusCircle className="mr-2 h-4 w-4" />
              Nueva Evaluacion
            </Button>
          </Link>
        </div>
      </div>

      {/* Bento grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Hero card */}
        <section className="relative col-span-1 overflow-hidden rounded-[20px] p-7 text-white shadow-[0_18px_40px_-28px_rgba(23,33,57,0.55)] sm:p-8 lg:col-span-7">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_88%_10%,rgba(0,174,172,0.55),transparent_42%),linear-gradient(130deg,#195855_0%,#108181_55%,#172139_130%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -right-16 h-60 w-60 rounded-full border border-white/15"
          />
          <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-colmayor-cyan">
                <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
                {latestEval ? `Última evaluación · ${formatShortDate(latestEval.fecha)}` : 'Panel de gestión'}
              </span>
              <h2 className="mt-4 max-w-[420px] text-[26px] font-bold leading-[1.15] tracking-[-0.03em] text-white sm:text-[30px]">
                {latestEval ? 'Tu gestión avanza con paso firme.' : 'Comienza tu primera evaluación.'}
              </h2>
              <p className="mt-3 max-w-[420px] text-sm leading-relaxed text-white/80">
                {latestEval
                  ? `Índice de salud general de ${healthPct.toFixed(0)}%. Revisa los resultados por aspecto y convierte las brechas en planes de acción.`
                  : 'Evalúa los procesos administrativos y operativos para obtener tu índice de salud y priorizar oportunidades de mejora.'}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                {latestEval ? (
                  <Link
                    to={`/results?id=${latestEval.id}`}
                    className="inline-flex h-11 items-center justify-center rounded-md bg-white px-5 text-sm font-semibold text-colmayor-navy transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                  >
                    Ver resultados
                  </Link>
                ) : (
                  <Link
                    to="/evaluate"
                    className="inline-flex h-11 items-center justify-center rounded-md bg-white px-5 text-sm font-semibold text-colmayor-navy transition-colors hover:bg-white/90"
                  >
                    Nueva evaluación
                  </Link>
                )}
                <Link
                  to="/action-plans"
                  className="inline-flex h-11 items-center justify-center rounded-md border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                >
                  Plan de acción
                </Link>
              </div>
            </div>

            <div
              className="grid h-44 w-44 shrink-0 place-items-center rounded-full p-4"
              style={{ background: gaugeRing }}
              role="img"
              aria-label={latestEval ? `Índice de salud ${healthPct.toFixed(0)}%` : 'Sin evaluación'}
            >
              <div className="grid h-full w-full place-items-center rounded-full bg-[#1c5560] text-center">
                <div>
                  <strong className="block text-[36px] font-bold leading-none tracking-[-0.04em] text-white">
                    {isLoading ? '…' : latestEval ? `${healthPct.toFixed(0)}%` : '--'}
                  </strong>
                  <span className="mt-1.5 block text-xs font-semibold uppercase tracking-[0.13em] text-white/75">
                    Salud
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* KPI cards */}
        <div className="col-span-1 grid grid-cols-2 gap-5 lg:col-span-5">
          <div className="flex min-h-[132px] flex-col justify-between rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
            <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Evaluaciones</span>
            <div>
              <Skeleton isLoading={isLoading} className="mt-2 h-7 w-14">
                <div className="text-4xl font-bold leading-none tracking-[-0.04em]">{evaluations?.length || 0}</div>
              </Skeleton>
              <p className="mt-2 text-xs text-muted-foreground">
                Última: {latestEval ? formatDate(latestEval.fecha) : 'Sin evaluaciones'}
              </p>
            </div>
          </div>

          <div className="flex min-h-[132px] flex-col justify-between rounded-[18px] border border-[#E4EBB9] bg-colmayor-lime-50 p-5">
            <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">PA promedio</span>
            <div>
              <Skeleton isLoading={isLoading} className="mt-2 h-7 w-16">
                <div className="text-4xl font-bold leading-none tracking-[-0.04em]">
                  {latestEval ? latestEval.pa_pct?.toFixed(0) || '--' : '--'}%
                </div>
              </Skeleton>
              <p className="mt-2 text-xs text-muted-foreground">Gestión administrativa</p>
            </div>
          </div>

          <div className="flex min-h-[132px] flex-col justify-between rounded-[18px] border border-[#BDEBEA] bg-colmayor-cyan-50 p-5">
            <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">PO promedio</span>
            <div>
              <Skeleton isLoading={isLoading} className="mt-2 h-7 w-16">
                <div className="text-4xl font-bold leading-none tracking-[-0.04em]">
                  {latestEval ? latestEval.po_pct?.toFixed(0) || '--' : '--'}%
                </div>
              </Skeleton>
              <p className="mt-2 text-xs text-muted-foreground">Gestión operativa</p>
            </div>
          </div>

          <div className="flex min-h-[132px] flex-col justify-between rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
            <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Planes activos</span>
            <div>
              <div className="text-4xl font-bold leading-none tracking-[-0.04em]">
                {stats?.pending ?? 0}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {stats?.overdue ? `${stats.overdue} vencido${stats.overdue > 1 ? 's' : ''}` : 'Al día'}
              </p>
            </div>
          </div>
        </div>

        {/* Recent evaluations */}
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] lg:col-span-5">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold tracking-[-0.01em]">Evaluaciones recientes</h3>
            <Link to="/history" className="text-xs font-semibold text-colmayor-teal-700 hover:underline">
              Ver historial →
            </Link>
          </div>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : evaluations && evaluations.length > 0 ? (
            <div className="space-y-3">
              {evaluations.slice(0, 3).map((eval_: any) => (
                <div
                  key={eval_.id}
                  className="flex items-center justify-between gap-3 rounded-[14px] border border-colmayor-navy/[0.05] bg-[#F8FAF9] px-4 py-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{formatDate(eval_.fecha)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {eval_.establishment_name ? `${eval_.establishment_name} · ` : ''}
                      PA {eval_.pa_pct?.toFixed(0) ?? '--'}% · PO {eval_.po_pct?.toFixed(0) ?? '--'}%
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex min-w-[46px] items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold ${scorePillClasses(Number(eval_.general_pct || 0))}`}
                    >
                      {eval_.general_pct?.toFixed(0) ?? '--'}%
                    </span>
                    <Link
                      to={`/results?id=${eval_.id}`}
                      aria-label={`Ver resultados del ${formatDate(eval_.fecha)}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white hover:text-colmayor-teal-700"
                    >
                      <Eye className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                <ClipboardList className="h-6 w-6" />
              </div>
              <p className="text-xs text-muted-foreground">Aún no tienes evaluaciones registradas.</p>
              <Link to="/evaluate" className="mt-4 inline-flex text-sm font-semibold text-colmayor-teal-700 hover:underline">
                Crear tu primera evaluación →
              </Link>
            </div>
          )}
        </section>

        {/* Action plans */}
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] lg:col-span-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold tracking-[-0.01em]">Planes de acción</h3>
            <Link to="/action-plans" className="text-xs font-semibold text-colmayor-teal-700 hover:underline">
              Ver todos →
            </Link>
          </div>
          {plans && plans.length > 0 ? (
            <div>
              {plans.slice(0, 3).map((plan: any) => {
                const meta = planStatusMeta(plan.status)
                const title = plan.element || plan.title || plan.action || 'Plan sin título'
                const due = plan.due_date ? `Vence ${formatDate(plan.due_date)}` : 'Sin fecha'
                const responsible = plan.responsible ? ` · ${plan.responsible}` : ''
                return (
                  <div
                    key={plan.id}
                    className="flex items-start gap-3 border-b border-border/70 py-4 last:border-b-0 last:pb-0"
                  >
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${meta.color}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug">{title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {due}
                        {responsible}
                      </p>
                    </div>
                    <span className={`shrink-0 text-xs font-bold uppercase tracking-[0.08em] ${meta.text}`}>
                      {meta.label}
                    </span>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin planes de acción registrados.
            </p>
          )}
        </section>

        {/* Aspect bars */}
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] lg:col-span-3">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold tracking-[-0.01em]">{breakdownTitle}</h3>
            {latestEval && (
              <Link to={`/results?id=${latestEval.id}`} className="text-xs font-semibold text-colmayor-teal-700 hover:underline">
                Detalle
              </Link>
            )}
          </div>
          {breakdownEntries.length > 0 ? (
            <div className="space-y-4">
              {breakdownEntries.map(([aspect, value], index) => {
                const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
                return (
                  <div key={aspect}>
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{aspect}</span>
                      <b className="text-foreground">{pct}%</b>
                    </div>
                    <div className="h-[7px] overflow-hidden rounded-full bg-colmayor-navy/[0.06]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, background: ASPECT_BAR_COLORS[index % ASPECT_BAR_COLORS.length] }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin desglose disponible.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
