import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/hooks/useAuth'
import api from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { useActionPlans } from '@/hooks/useApi'
import { useActionPlanStats } from '@/hooks/useActionPlanStats'
import { useProcesses } from '@/hooks/useProcesses'
import { useNonconformities } from '@/hooks/useNonconformities'
import { useRisks } from '@/hooks/useRisks'
import { useAudits } from '@/hooks/useAudits'
import { useDocuments } from '@/hooks/useDocuments'
import { useSuppliers } from '@/hooks/useSuppliers'
import {
  ClipboardList,
  Eye,
  PlusCircle,
  ClipboardX,
  ShieldAlert,
  ClipboardCheck,
  FileText,
  Truck,
} from 'lucide-react'
import { formatDate, formatShortDate, parseLocalDate } from '@/lib/utils'
import { Skeleton } from '@/components/shared/Skeleton'
import { BRAND } from '@/lib/brand'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts'

const ASPECT_BAR_COLORS = [BRAND.navy, BRAND.teal, BRAND.cyan, BRAND.lime, BRAND.yellow, BRAND.orange]

const SHORT_ASPECT_LABELS: Record<string, string> = {
  'PLANEACIÓN': 'Planeación',
  'ORGANIZACIÓN': 'Organización',
  'DIRECCIÓN': 'Dirección',
  'CONTROL': 'Control',
  'LOGÍSTICA DE COMPRAS': 'Compras',
  'GESTIÓN DE PRODUCCIÓN': 'Producción',
  'LOGÍSTICA EXTERNA': 'Logística ext.',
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
  const { data: processes } = useProcesses()
  const { data: nonconformities, isLoading: ncLoading } = useNonconformities()
  const { data: risks, isLoading: risksLoading } = useRisks()
  const { data: audits, isLoading: auditsLoading } = useAudits()
  const { data: documents, isLoading: documentsLoading } = useDocuments()
  const { data: suppliers, isLoading: suppliersLoading } = useSuppliers()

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

  // Analytics (S4): trend across evaluations sorted by date + radar of latest aspects
  const trendData = [...(evaluations || [])]
    .sort(
      (a: any, b: any) =>
        parseLocalDate(a.fecha).getTime() - parseLocalDate(b.fecha).getTime()
    )
    .map((evaluation: any) => ({
      fecha: formatShortDate(evaluation.fecha),
      general: Math.round(Number(evaluation.general_pct ?? 0)),
      pa: Math.round(Number(evaluation.pa_pct ?? 0)),
      po: Math.round(Number(evaluation.po_pct ?? 0)),
    }))

  const radarData: Array<{ aspect: string; value: number }> = (() => {
    const paEntries = Object.entries(latestDetail?.pa_breakdown || {})
    const poEntries = Object.entries(latestDetail?.po_breakdown || {})
    const entries = [...paEntries, ...poEntries] as Array<[string, unknown]>
    if (entries.length === 0) return []
    return entries.map(([aspect, value]) => ({
      aspect: SHORT_ASPECT_LABELS[aspect] || aspect,
      value: Math.max(0, Math.min(100, Math.round(Number(value) || 0))),
    }))
  })()

  const managementMetrics = [
    {
      to: '/nonconformities',
      label: 'No conformidades abiertas',
      value: (nonconformities || []).filter((nc) => nc.status !== 'cerrada').length,
      icon: ClipboardX,
      tone: 'bg-[#FDF0EF] text-error',
    },
    {
      to: '/risks',
      label: 'Riesgos altos o críticos abiertos',
      value: (risks || []).filter(
        (risk) =>
          (risk.risk_level === 'critico' || risk.risk_level === 'alto') &&
          risk.status !== 'cerrado' &&
          risk.status !== 'mitigado'
      ).length,
      icon: ShieldAlert,
      tone: 'bg-colmayor-orange-50 text-[#9A540E]',
    },
    {
      to: '/audits',
      label: 'Auditorías activas',
      value: (audits || []).filter((audit) => audit.status !== 'completada').length,
      icon: ClipboardCheck,
      tone: 'bg-colmayor-navy-50 text-colmayor-navy-700',
    },
    {
      to: '/documents',
      label: 'Documentos vigentes',
      value: (documents || []).filter((doc) => doc.status === 'vigente').length,
      icon: FileText,
      tone: 'bg-colmayor-teal-50 text-colmayor-teal-800',
    },
    {
      to: '/suppliers',
      label: 'Proveedores homologados',
      value: (suppliers || []).filter((supplier) => supplier.status === 'homologado').length,
      icon: Truck,
      tone: 'bg-colmayor-yellow-50 text-[#8A5A06]',
    },
  ]
  const managementLoading =
    ncLoading || risksLoading || auditsLoading || documentsLoading || suppliersLoading

  const processList = processes || []
  const processCriticality = {
    alta: processList.filter((item) => item.criticality === 'alta').length,
    media: processList.filter((item) => item.criticality === 'media').length,
    baja: processList.filter((item) => item.criticality === 'baja').length,
  }

  const displayName = isGuest ? 'Invitado' : user?.email?.split('@')[0] || 'Usuario'

  return (
    <div className="space-y-7">
      {/* Page head */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-bold leading-tight tracking-[-0.03em] text-foreground md:text-[44px]">
            Hola, {displayName}
          </h1>
          <p className="mt-2 max-w-2xl text-base text-muted-foreground">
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
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Hero card */}
        <section className="relative col-span-1 overflow-hidden rounded-[20px] p-7 text-white shadow-[0_18px_40px_-28px_rgba(23,33,57,0.55)] sm:p-8 xl:col-span-7 2xl:col-span-8">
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
              <h2 className="mt-4 max-w-[560px] text-[30px] font-bold leading-[1.12] tracking-[-0.03em] text-white sm:text-[34px] 2xl:text-[40px]">
                {latestEval ? 'Tu gestión avanza con paso firme.' : 'Comienza tu primera evaluación.'}
              </h2>
              <p className="mt-4 max-w-[560px] text-base leading-relaxed text-white/85">
                {latestEval
                  ? `Índice de salud general de ${healthPct.toFixed(0)}%. Revisa los resultados por aspecto y convierte las brechas en planes de acción.`
                  : 'Evalúa los procesos administrativos y operativos para obtener tu índice de salud y priorizar oportunidades de mejora.'}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                {latestEval ? (
                  <Link
                    to={`/results?id=${latestEval.id}`}
                    className="inline-flex h-12 items-center justify-center rounded-md bg-white px-6 text-base font-semibold text-colmayor-navy transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                  >
                    Ver resultados
                  </Link>
                ) : (
                  <Link
                    to="/evaluate"
                    className="inline-flex h-12 items-center justify-center rounded-md bg-white px-6 text-base font-semibold text-colmayor-navy transition-colors hover:bg-white/90"
                  >
                    Nueva evaluación
                  </Link>
                )}
                <Link
                  to="/action-plans"
                  className="inline-flex h-12 items-center justify-center rounded-md border border-white/25 bg-white/10 px-6 text-base font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                >
                  Plan de acción
                </Link>
              </div>
            </div>

            <div
              className="grid h-48 w-48 shrink-0 place-items-center rounded-full p-4 2xl:h-56 2xl:w-56"
              style={{ background: gaugeRing }}
              role="img"
              aria-label={latestEval ? `Índice de salud ${healthPct.toFixed(0)}%` : 'Sin evaluación'}
            >
              <div className="grid h-full w-full place-items-center rounded-full bg-[#1c5560] text-center">
                <div>
                  <strong className="block text-[38px] font-bold leading-none tracking-[-0.04em] text-white 2xl:text-[46px]">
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
        <div className="col-span-1 grid grid-cols-2 gap-5 xl:col-span-5 2xl:col-span-4">
          <div className="flex min-h-[150px] flex-col justify-between rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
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

          <div className="flex min-h-[150px] flex-col justify-between rounded-[18px] border border-[#E4EBB9] bg-colmayor-lime-50 p-6">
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

          <div className="flex min-h-[150px] flex-col justify-between rounded-[18px] border border-[#BDEBEA] bg-colmayor-cyan-50 p-6">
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

          <div className="flex min-h-[150px] flex-col justify-between rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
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

        {/* Management system summary */}
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-12">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold tracking-[-0.01em]">Sistema de gestión</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Resumen del estado de riesgos, no conformidades, auditorías, documentos y proveedores.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {managementMetrics.map((metric) => {
              const Icon = metric.icon
              return (
                <Link
                  key={metric.to}
                  to={metric.to}
                  className="group flex items-center gap-4 rounded-[16px] border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-4 transition-colors hover:border-colmayor-teal-200 hover:bg-colmayor-teal-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal"
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${metric.tone}`}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <Skeleton isLoading={managementLoading} className="h-7 w-10">
                      <p className="text-2xl font-bold leading-none tracking-[-0.03em]">{metric.value}</p>
                    </Skeleton>
                    <p className="mt-1 text-xs leading-snug text-muted-foreground">{metric.label}</p>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>

        {/* Recent evaluations */}
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-4">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tracking-[-0.01em]">Evaluaciones recientes</h3>
            <Link to="/history" className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline">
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
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tracking-[-0.01em]">Planes de acción</h3>
            <Link to="/action-plans" className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline">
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
        <section className="col-span-1 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-4">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tracking-[-0.01em]">{breakdownTitle}</h3>
            {latestEval && (
              <Link to={`/results?id=${latestEval.id}`} className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline">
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

        {/* Trend chart */}
        <section className="col-span-1 overflow-hidden rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-8">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold tracking-[-0.01em]">Tendencia de cumplimiento</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Evolución general, PA y PO en tus evaluaciones
              </p>
            </div>
            <Link
              to="/history"
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline"
            >
              Ver historial →
            </Link>
          </div>
          {trendData.length > 0 ? (
            <div className="h-[280px] w-full overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6ECEC" />
                  <XAxis
                    dataKey="fecha"
                    tick={{ fontSize: 11, fill: BRAND.mutedText }}
                    tickMargin={8}
                    minTickGap={16}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(value) => `${value}%`}
                    tick={{ fontSize: 11, fill: BRAND.mutedText }}
                    width={44}
                  />
                  <Tooltip
                    formatter={(value: number) => `${value}%`}
                    labelFormatter={(label) => `Evaluación: ${label}`}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="general"
                    name="General"
                    stroke={BRAND.teal}
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="pa"
                    name="PA"
                    stroke={BRAND.navy}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="po"
                    name="PO"
                    stroke={BRAND.orange}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Sin evaluaciones para mostrar tendencia.
            </p>
          )}
        </section>

        {/* Radar chart + process criticality summary */}
        <section className="col-span-1 overflow-hidden rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-7 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tracking-[-0.01em]">Aspectos última evaluación</h3>
            {latestEval && (
              <Link
                to={`/results?id=${latestEval.id}`}
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline"
              >
                Detalle
              </Link>
            )}
          </div>
          {radarData.length > 0 ? (
            <div className="w-full overflow-hidden">
              <ResponsiveContainer width="100%" height={250}>
                <RadarChart data={radarData} outerRadius="66%">
                  <PolarGrid stroke="#D9E1E1" />
                  <PolarAngleAxis
                    dataKey="aspect"
                    tick={{ fontSize: 10, fill: BRAND.mutedText }}
                  />
                  <PolarRadiusAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 9, fill: BRAND.mutedText }}
                    tickCount={4}
                  />
                  <Radar
                    name="Cumplimiento"
                    dataKey="value"
                    stroke={BRAND.teal}
                    fill={BRAND.teal}
                    fillOpacity={0.28}
                  />
                  <Tooltip formatter={(value: number) => `${value}%`} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin desglose disponible.
            </p>
          )}

          {processList.length > 0 && (
            <div className="mt-4 border-t border-border/70 pt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  Procesos
                </p>
                <Link
                  to="/processes"
                  className="shrink-0 whitespace-nowrap text-xs font-semibold text-colmayor-teal-700 hover:underline"
                >
                  Ver mapa →
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-error/20 bg-error/5 px-2 py-2">
                  <p className="text-lg font-bold leading-none text-error">{processCriticality.alta}</p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Alta
                  </p>
                </div>
                <div className="rounded-lg border border-warning/20 bg-warning/5 px-2 py-2">
                  <p className="text-lg font-bold leading-none text-warning">{processCriticality.media}</p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Media
                  </p>
                </div>
                <div className="rounded-lg border border-colmayor-teal-200 bg-colmayor-teal-50 px-2 py-2">
                  <p className="text-lg font-bold leading-none text-colmayor-teal-800">
                    {processCriticality.baja}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Baja
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
