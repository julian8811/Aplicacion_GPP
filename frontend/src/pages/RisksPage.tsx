import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useRisks, useCreateRisk, useUpdateRisk, useDeleteRisk } from '@/hooks/useRisks'
import { useProcesses } from '@/hooks/useProcesses'
import {
  ShieldAlert,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  User,
  CalendarDays,
  Network,
} from 'lucide-react'
import { cn, formatShortDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { ProcessRecord, RiskInput, RiskLevel, RiskRecord, RiskStatus, RiskType } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const LEVEL_META: Record<RiskLevel, { label: string; badge: string; cell: string }> = {
  critico: {
    label: 'Crítico',
    badge: 'border-error/25 bg-error/10 text-error',
    cell: 'bg-error/15 text-error border-error/25',
  },
  alto: {
    label: 'Alto',
    badge: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]',
    cell: 'bg-colmayor-orange-100 text-[#9A540E] border-colmayor-orange-200',
  },
  medio: {
    label: 'Medio',
    badge: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]',
    cell: 'bg-colmayor-yellow-100 text-[#8A5A06] border-colmayor-yellow-200',
  },
  bajo: {
    label: 'Bajo',
    badge: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
    cell: 'bg-colmayor-teal-50 text-colmayor-teal-800 border-colmayor-teal-200',
  },
}

const STATUS_META: Record<RiskStatus, { label: string; className: string }> = {
  abierto: { label: 'Abierto', className: 'border-error/25 bg-error/10 text-error' },
  en_tratamiento: { label: 'En tratamiento', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  mitigado: { label: 'Mitigado', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
  cerrado: { label: 'Cerrado', className: 'border-border bg-secondary text-muted-foreground' },
}

const RISK_TYPE_LABEL: Record<RiskType, string> = { riesgo: 'Riesgo', oportunidad: 'Oportunidad' }

function riskLevelForScore(score: number): RiskLevel {
  if (score >= 16) return 'critico'
  if (score >= 9) return 'alto'
  if (score >= 5) return 'medio'
  return 'bajo'
}

interface RiskFormState {
  title: string
  description: string
  type: RiskType
  category: string
  process_id: string
  probability: string
  impact: string
  mitigation: string
  residual_probability: string
  residual_impact: string
  responsible: string
  due_date: string
  status: RiskStatus
}

const DEFAULT_FORM: RiskFormState = {
  title: '',
  description: '',
  type: 'riesgo',
  category: '',
  process_id: '',
  probability: '3',
  impact: '3',
  mitigation: '',
  residual_probability: '',
  residual_impact: '',
  responsible: '',
  due_date: '',
  status: 'abierto',
}

function toFormState(risk: RiskRecord): RiskFormState {
  return {
    title: risk.title || '',
    description: risk.description || '',
    type: risk.type || 'riesgo',
    category: risk.category || '',
    process_id: risk.process_id || '',
    probability: String(risk.probability ?? 3),
    impact: String(risk.impact ?? 3),
    mitigation: risk.mitigation || '',
    residual_probability: risk.residual_probability != null ? String(risk.residual_probability) : '',
    residual_impact: risk.residual_impact != null ? String(risk.residual_impact) : '',
    responsible: risk.responsible || '',
    due_date: risk.due_date || '',
    status: risk.status || 'abierto',
  }
}

function DeleteConfirmation({
  name,
  onConfirm,
  onCancel,
}: {
  name: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-error">Confirmar eliminación</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 break-words text-sm text-muted-foreground">
            ¿Eliminar el riesgo <span className="font-semibold text-foreground">{name}</span>? Esta
            acción no se puede deshacer.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={onConfirm}>
              Eliminar
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export function RisksPage() {
  const { data: risks, isLoading } = useRisks()
  const { data: processes } = useProcesses()
  const createRisk = useCreateRisk()
  const updateRisk = useUpdateRisk()
  const deleteRisk = useDeleteRisk()

  const [typeFilter, setTypeFilter] = useState<'all' | RiskType>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | RiskStatus>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<RiskRecord | null>(null)
  const [form, setForm] = useState<RiskFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<RiskRecord | null>(null)

  const allRisks = risks || []
  const processList: ProcessRecord[] = processes || []
  const processName = useMemo(() => {
    const map = new Map<string, string>()
    for (const process of processList) map.set(process.id, process.name)
    return map
  }, [processList])

  const filteredRisks = useMemo(
    () =>
      allRisks.filter(
        (risk) =>
          (typeFilter === 'all' || risk.type === typeFilter) &&
          (statusFilter === 'all' || risk.status === statusFilter)
      ),
    [allRisks, typeFilter, statusFilter]
  )

  const summary = useMemo(
    () => ({
      total: allRisks.length,
      riesgos: allRisks.filter((risk) => risk.type === 'riesgo').length,
      oportunidades: allRisks.filter((risk) => risk.type === 'oportunidad').length,
      altos: allRisks.filter(
        (risk) =>
          (risk.risk_level === 'critico' || risk.risk_level === 'alto') &&
          risk.status !== 'cerrado' &&
          risk.status !== 'mitigado'
      ).length,
    }),
    [allRisks]
  )

  const matrixCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const risk of filteredRisks) {
      const key = `${risk.probability}-${risk.impact}`
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    return counts
  }, [filteredRisks])

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (risk: RiskRecord) => {
    setEditing(risk)
    setForm(toFormState(risk))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.title.trim()) {
      toast.error('Por favor completa el título del riesgo')
      return
    }
    const payload: RiskInput = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      type: form.type,
      category: form.category.trim() || null,
      process_id: form.process_id || null,
      probability: Number(form.probability),
      impact: Number(form.impact),
      mitigation: form.mitigation.trim() || null,
      residual_probability: form.residual_probability ? Number(form.residual_probability) : null,
      residual_impact: form.residual_impact ? Number(form.residual_impact) : null,
      responsible: form.responsible.trim() || null,
      due_date: form.due_date || null,
      status: form.status,
    }
    try {
      if (editing) {
        await updateRisk.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createRisk.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el riesgo')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteRisk.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createRisk.isPending || updateRisk.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando riesgos...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Riesgos y Oportunidades
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Identifica, evalúa y da seguimiento a los riesgos y oportunidades del sistema de gestión (ISO 9001 6.1).
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo riesgo
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.total}</p>
        </div>
        <div className="rounded-[18px] border border-colmayor-orange-200/70 bg-colmayor-orange-50 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#9A540E]">Riesgos</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em] text-[#9A540E]">{summary.riesgos}</p>
        </div>
        <div className="rounded-[18px] border border-colmayor-teal-200 bg-colmayor-teal-50 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-colmayor-teal-800">Oportunidades</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em] text-colmayor-teal-800">{summary.oportunidades}</p>
        </div>
        <div className="rounded-[18px] border border-error/20 bg-[#FDF0EF] p-5">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-error">Altos / críticos abiertos</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em] text-error">{summary.altos}</p>
        </div>
      </div>

      {/* Filters + matrix */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-5">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Matriz de riesgo 5×5</h2>
          <p className="mt-1 text-xs text-muted-foreground">Cantidad de riesgos por probabilidad × impacto</p>
          <div className="mt-4 overflow-x-auto">
            <div className="inline-block min-w-[280px]">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                <span className="w-8" />
                <span className="flex-1 text-center">Impacto →</span>
              </div>
              <div className="flex gap-1">
                <div className="flex flex-col justify-between pr-1 text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  <span className="flex h-11 items-center">P5</span>
                  <span className="flex h-11 items-center">P4</span>
                  <span className="flex h-11 items-center">P3</span>
                  <span className="flex h-11 items-center">P2</span>
                  <span className="flex h-11 items-center">P1</span>
                </div>
                <div className="flex-1">
                  <div className="mb-1 grid grid-cols-5 gap-1 text-center text-[10px] font-bold text-muted-foreground">
                    {[1, 2, 3, 4, 5].map((impact) => (
                      <span key={impact}>I{impact}</span>
                    ))}
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[5, 4, 3, 2, 1].map((probability) =>
                      [1, 2, 3, 4, 5].map((impact) => {
                        const score = probability * impact
                        const level = riskLevelForScore(score)
                        const count = matrixCounts.get(`${probability}-${impact}`) || 0
                        return (
                          <div
                            key={`${probability}-${impact}`}
                            title={`Probabilidad ${probability} × Impacto ${impact}: ${count} ${count === 1 ? 'riesgo' : 'riesgos'} (${LEVEL_META[level].label})`}
                            aria-label={`Probabilidad ${probability}, impacto ${impact}: ${count} elementos, nivel ${LEVEL_META[level].label}`}
                            className={cn(
                              'flex h-11 flex-col items-center justify-center rounded-lg border text-sm font-bold',
                              LEVEL_META[level].cell,
                              count === 0 && 'opacity-45'
                            )}
                          >
                            <span>{count}</span>
                            <span className="text-[9px] font-semibold uppercase leading-none opacity-80">P{probability}·I{impact}</span>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-6 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)] xl:col-span-7">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Filtros</h2>
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <div>
              <span className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Tipo</span>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por tipo">
                {([
                  { value: 'all', label: 'Todos' },
                  { value: 'riesgo', label: 'Riesgos' },
                  { value: 'oportunidad', label: 'Oportunidades' },
                ] as const).map((option) => (
                  <Button
                    key={option.value}
                    size="sm"
                    variant={typeFilter === option.value ? 'default' : 'outline'}
                    aria-pressed={typeFilter === option.value}
                    onClick={() => setTypeFilter(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="min-w-[200px] flex-1">
              <label htmlFor="risk-status-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                Estado
              </label>
              <select
                id="risk-status-filter"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as 'all' | RiskStatus)}
                className={SELECT_CLASS}
              >
                <option value="all">Todos los estados</option>
                {Object.entries(STATUS_META).map(([value, meta]) => (
                  <option key={value} value={value}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            {filteredRisks.length} {filteredRisks.length === 1 ? 'elemento' : 'elementos'}
          </p>
        </section>
      </div>

      {/* List */}
      {allRisks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <ShieldAlert className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado riesgos u oportunidades. Empieza identificando los riesgos clave de tus procesos.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer riesgo
            </Button>
          </CardContent>
        </Card>
      ) : filteredRisks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay riesgos que coincidan con los filtros seleccionados.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredRisks.map((risk) => {
            const levelMeta = LEVEL_META[risk.risk_level] || LEVEL_META.medio
            const statusMeta = STATUS_META[risk.status] || STATUS_META.abierto
            const residualMeta = risk.residual_level ? LEVEL_META[risk.residual_level] : null
            const linkedProcess = risk.process_id ? processName.get(risk.process_id) : undefined
            return (
              <Card key={risk.id} className="mb-0 flex min-w-0 flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          risk.type === 'oportunidad'
                            ? 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800'
                            : 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]'
                        )}
                      >
                        {RISK_TYPE_LABEL[risk.type] || risk.type}
                      </span>
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {risk.title}
                    </h3>
                  </div>
                  <span className={cn('shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', levelMeta.badge)}>
                    {levelMeta.label}
                  </span>
                </div>

                {risk.description && (
                  <p className="mt-3 break-words text-sm leading-relaxed text-foreground/85">{risk.description}</p>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Inherente</p>
                    <p className="mt-1 text-2xl font-bold leading-none tracking-[-0.03em]">{risk.inherent_score}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      P{risk.probability} × I{risk.impact} · {levelMeta.label}
                    </p>
                  </div>
                  <div className="rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Residual</p>
                    {risk.residual_score != null ? (
                      <>
                        <p className="mt-1 text-2xl font-bold leading-none tracking-[-0.03em]">{risk.residual_score}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          P{risk.residual_probability} × I{risk.residual_impact}
                          {residualMeta ? ` · ${residualMeta.label}` : ''}
                        </p>
                      </>
                    ) : (
                      <p className="mt-2 text-xs text-muted-foreground">Sin evaluación residual</p>
                    )}
                  </div>
                </div>

                {risk.mitigation && (
                  <div className="mt-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Mitigación</p>
                    <p className="mt-1 break-words whitespace-pre-line text-sm leading-relaxed text-foreground/85">{risk.mitigation}</p>
                  </div>
                )}

                <div className="mt-4 space-y-1.5 text-sm text-muted-foreground">
                  {linkedProcess && (
                    <p className="flex items-start gap-1.5">
                      <Network className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{linkedProcess}</span>
                    </p>
                  )}
                  {risk.category && (
                    <p className="break-words">
                      <span className="font-semibold text-foreground/80">Categoría:</span> {risk.category}
                    </p>
                  )}
                  {risk.responsible && (
                    <p className="flex items-start gap-1.5">
                      <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{risk.responsible}</span>
                    </p>
                  )}
                  {risk.due_date && (
                    <p className="flex items-start gap-1.5">
                      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Vence {formatShortDate(risk.due_date)}</span>
                    </p>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-end gap-2 border-t border-border/70 pt-3">
                  <Button size="sm" variant="outline" onClick={() => openEdit(risk)}>
                    <Pencil className="mr-1 h-4 w-4" />
                    Editar
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(risk)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                    title="Eliminar"
                    aria-label={`Eliminar ${risk.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Los riesgos alimentan el análisis de contexto del sistema de gestión.{' '}
        <Link to="/processes" className="font-semibold text-colmayor-teal-700 hover:underline">
          Ver procesos →
        </Link>
      </p>

      {/* Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar riesgo' : 'Nuevo riesgo'}</CardTitle>
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
              <div>
                <label htmlFor="risk-title" className="mb-1 block text-sm font-medium">
                  Título *
                </label>
                <Input
                  id="risk-title"
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Ej: Falla de cadena de frío en almacenamiento"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="risk-type" className="mb-1 block text-sm font-medium">
                    Tipo *
                  </label>
                  <select
                    id="risk-type"
                    value={form.type}
                    onChange={(event) => setForm((current) => ({ ...current, type: event.target.value as RiskType }))}
                    className={SELECT_CLASS}
                  >
                    <option value="riesgo">Riesgo</option>
                    <option value="oportunidad">Oportunidad</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="risk-category" className="mb-1 block text-sm font-medium">
                    Categoría
                  </label>
                  <Input
                    id="risk-category"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                    placeholder="Ej: Operación, Cumplimiento"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="risk-description" className="mb-1 block text-sm font-medium">
                  Descripción
                </label>
                <textarea
                  id="risk-description"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Describe el riesgo u oportunidad identificado..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div>
                <label htmlFor="risk-process" className="mb-1 block text-sm font-medium">
                  Proceso asociado
                </label>
                <select
                  id="risk-process"
                  value={form.process_id}
                  onChange={(event) => setForm((current) => ({ ...current, process_id: event.target.value }))}
                  className={SELECT_CLASS}
                >
                  <option value="">Sin proceso</option>
                  {processList.map((process) => (
                    <option key={process.id} value={process.id}>
                      {process.name} ({process.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="risk-probability" className="mb-1 block text-sm font-medium">
                    Probabilidad (1-5) *
                  </label>
                  <select
                    id="risk-probability"
                    value={form.probability}
                    onChange={(event) => setForm((current) => ({ ...current, probability: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    {[1, 2, 3, 4, 5].map((value) => (
                      <option key={value} value={value}>
                        {value} · {value === 1 ? 'Muy baja' : value === 2 ? 'Baja' : value === 3 ? 'Media' : value === 4 ? 'Alta' : 'Muy alta'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="risk-impact" className="mb-1 block text-sm font-medium">
                    Impacto (1-5) *
                  </label>
                  <select
                    id="risk-impact"
                    value={form.impact}
                    onChange={(event) => setForm((current) => ({ ...current, impact: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    {[1, 2, 3, 4, 5].map((value) => (
                      <option key={value} value={value}>
                        {value} · {value === 1 ? 'Muy bajo' : value === 2 ? 'Bajo' : value === 3 ? 'Medio' : value === 4 ? 'Alto' : 'Muy alto'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="risk-residual-probability" className="mb-1 block text-sm font-medium">
                    Probabilidad residual
                  </label>
                  <select
                    id="risk-residual-probability"
                    value={form.residual_probability}
                    onChange={(event) => setForm((current) => ({ ...current, residual_probability: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin definir</option>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="risk-residual-impact" className="mb-1 block text-sm font-medium">
                    Impacto residual
                  </label>
                  <select
                    id="risk-residual-impact"
                    value={form.residual_impact}
                    onChange={(event) => setForm((current) => ({ ...current, residual_impact: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin definir</option>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="risk-mitigation" className="mb-1 block text-sm font-medium">
                  Mitigación / tratamiento
                </label>
                <textarea
                  id="risk-mitigation"
                  value={form.mitigation}
                  onChange={(event) => setForm((current) => ({ ...current, mitigation: event.target.value }))}
                  placeholder="Acciones para mitigar el riesgo o aprovechar la oportunidad..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="risk-responsible" className="mb-1 block text-sm font-medium">
                    Responsable
                  </label>
                  <Input
                    id="risk-responsible"
                    value={form.responsible}
                    onChange={(event) => setForm((current) => ({ ...current, responsible: event.target.value }))}
                    placeholder="Área o cargo"
                  />
                </div>
                <div>
                  <label htmlFor="risk-due-date" className="mb-1 block text-sm font-medium">
                    Fecha límite
                  </label>
                  <Input
                    id="risk-due-date"
                    type="date"
                    value={form.due_date}
                    onChange={(event) => setForm((current) => ({ ...current, due_date: event.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="risk-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="risk-status"
                    value={form.status}
                    onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as RiskStatus }))}
                    className={SELECT_CLASS}
                  >
                    {Object.entries(STATUS_META).map(([value, meta]) => (
                      <option key={value} value={value}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear riesgo'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          name={deleteTarget.title}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
