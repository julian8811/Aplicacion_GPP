import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useNonconformities,
  useCreateNonconformity,
  useUpdateNonconformity,
  useDeleteNonconformity,
} from '@/hooks/useNonconformities'
import { useProcesses } from '@/hooks/useProcesses'
import { useAudits } from '@/hooks/useAudits'
import {
  ClipboardX,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  User,
  CalendarDays,
  Network,
  Link2,
  CheckCircle2,
} from 'lucide-react'
import { cn, formatShortDate, formatDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type {
  AuditRecord,
  IshikawaCategory,
  NonconformityInput,
  NonconformityRecord,
  NonconformitySeverity,
  NonconformitySource,
  NonconformityStatus,
  ProcessRecord,
  RootCauseMethod,
} from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const SOURCE_LABELS: Record<NonconformitySource, string> = {
  auditoria: 'Auditoría',
  queja: 'Queja',
  autoevaluacion: 'Autoevaluación',
  indicador: 'Indicador',
  proveedor: 'Proveedor',
  otro: 'Otro',
}

const STATUS_META: Record<NonconformityStatus, { label: string; className: string; summaryClass: string }> = {
  abierta: { label: 'Abierta', className: 'border-error/25 bg-error/10 text-error', summaryClass: 'border-error/20 bg-[#FDF0EF] text-error' },
  en_analisis: { label: 'En análisis', className: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]', summaryClass: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]' },
  en_accion: { label: 'En acción', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]', summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  cerrada: { label: 'Cerrada', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800', summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
}

const SEVERITY_META: Record<NonconformitySeverity, { label: string; className: string; summaryClass: string }> = {
  alta: { label: 'Severidad alta', className: 'border-error/25 bg-error/10 text-error', summaryClass: 'border-error/20 bg-[#FDF0EF] text-error' },
  media: { label: 'Severidad media', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]', summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
  baja: { label: 'Severidad baja', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800', summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
}

const ROOT_CAUSE_LABELS: Record<RootCauseMethod, string> = {
  '5_porques': '5 Porqués',
  ishikawa: 'Ishikawa',
  otro: 'Otro',
}

const ISHIKAWA_LABELS: Record<IshikawaCategory, string> = {
  mano_de_obra: 'Mano de obra',
  metodo: 'Método',
  maquina: 'Máquina',
  material: 'Material',
  medicion: 'Medición',
  medio_ambiente: 'Medio ambiente',
}

interface NonconformityFormState {
  title: string
  description: string
  source: NonconformitySource
  severity: NonconformitySeverity
  status: NonconformityStatus
  process_id: string
  audit_id: string
  root_cause_method: '' | RootCauseMethod
  root_cause: string
  five_whys: string[]
  ishikawa_category: '' | IshikawaCategory
  corrective_action: string
  preventive_action: string
  responsible: string
  due_date: string
  verification_date: string
  effectiveness_check: string
}

const EMPTY_WHYS = ['', '', '', '', '']

const DEFAULT_FORM: NonconformityFormState = {
  title: '',
  description: '',
  source: 'otro',
  severity: 'media',
  status: 'abierta',
  process_id: '',
  audit_id: '',
  root_cause_method: '',
  root_cause: '',
  five_whys: EMPTY_WHYS,
  ishikawa_category: '',
  corrective_action: '',
  preventive_action: '',
  responsible: '',
  due_date: '',
  verification_date: '',
  effectiveness_check: '',
}

function toFormState(nc: NonconformityRecord): NonconformityFormState {
  const whys = [...(nc.five_whys || [])]
  while (whys.length < 5) whys.push('')
  return {
    title: nc.title || '',
    description: nc.description || '',
    source: nc.source || 'otro',
    severity: nc.severity || 'media',
    status: nc.status || 'abierta',
    process_id: nc.process_id || '',
    audit_id: nc.audit_id || '',
    root_cause_method: nc.root_cause_method || '',
    root_cause: nc.root_cause || '',
    five_whys: whys.slice(0, 5),
    ishikawa_category: nc.ishikawa_category || '',
    corrective_action: nc.corrective_action || '',
    preventive_action: nc.preventive_action || '',
    responsible: nc.responsible || '',
    due_date: nc.due_date || '',
    verification_date: nc.verification_date || '',
    effectiveness_check: nc.effectiveness_check || '',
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
            ¿Eliminar la no conformidad <span className="font-semibold text-foreground">{name}</span>? Esta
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

export function NonconformitiesPage() {
  const { data: nonconformities, isLoading } = useNonconformities()
  const { data: processes } = useProcesses()
  const { data: audits } = useAudits()
  const createNonconformity = useCreateNonconformity()
  const updateNonconformity = useUpdateNonconformity()
  const deleteNonconformity = useDeleteNonconformity()

  const [statusFilter, setStatusFilter] = useState<'all' | NonconformityStatus>('all')
  const [severityFilter, setSeverityFilter] = useState<'all' | NonconformitySeverity>('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | NonconformitySource>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<NonconformityRecord | null>(null)
  const [form, setForm] = useState<NonconformityFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<NonconformityRecord | null>(null)

  const allItems = nonconformities || []
  const processList: ProcessRecord[] = processes || []
  const auditList: AuditRecord[] = audits || []

  const processName = useMemo(() => {
    const map = new Map<string, string>()
    for (const process of processList) map.set(process.id, process.name)
    return map
  }, [processList])

  const auditTitle = useMemo(() => {
    const map = new Map<string, string>()
    for (const audit of auditList) map.set(audit.id, audit.title)
    return map
  }, [auditList])

  const filtered = useMemo(
    () =>
      allItems.filter(
        (nc) =>
          (statusFilter === 'all' || nc.status === statusFilter) &&
          (severityFilter === 'all' || nc.severity === severityFilter) &&
          (sourceFilter === 'all' || nc.source === sourceFilter)
      ),
    [allItems, statusFilter, severityFilter, sourceFilter]
  )

  const statusCounts = useMemo(() => {
    const counts: Record<NonconformityStatus, number> = { abierta: 0, en_analisis: 0, en_accion: 0, cerrada: 0 }
    for (const nc of allItems) counts[nc.status] = (counts[nc.status] || 0) + 1
    return counts
  }, [allItems])

  const severityCounts = useMemo(() => {
    const counts: Record<NonconformitySeverity, number> = { alta: 0, media: 0, baja: 0 }
    for (const nc of allItems) counts[nc.severity] = (counts[nc.severity] || 0) + 1
    return counts
  }, [allItems])

  const openCreate = () => {
    setEditing(null)
    setForm({ ...DEFAULT_FORM, five_whys: [...EMPTY_WHYS] })
    setFormOpen(true)
  }

  const openEdit = (nc: NonconformityRecord) => {
    setEditing(nc)
    setForm(toFormState(nc))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.title.trim()) {
      toast.error('Por favor completa el título de la no conformidad')
      return
    }
    const payload: NonconformityInput = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      source: form.source,
      severity: form.severity,
      status: form.status,
      process_id: form.process_id || null,
      audit_id: form.audit_id || null,
      root_cause_method: form.root_cause_method || null,
      root_cause: form.root_cause.trim() || null,
      five_whys:
        form.root_cause_method === '5_porques'
          ? form.five_whys.map((why) => why.trim())
          : [],
      ishikawa_category:
        form.root_cause_method === 'ishikawa' ? form.ishikawa_category || null : null,
      corrective_action: form.corrective_action.trim() || null,
      preventive_action: form.preventive_action.trim() || null,
      responsible: form.responsible.trim() || null,
      due_date: form.due_date || null,
      verification_date: form.verification_date || null,
      effectiveness_check: form.effectiveness_check.trim() || null,
    }
    try {
      if (editing) {
        await updateNonconformity.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createNonconformity.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar la no conformidad')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteNonconformity.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const updateWhy = (index: number, value: string) => {
    setForm((current) => {
      const next = [...current.five_whys]
      next[index] = value
      return { ...current, five_whys: next }
    })
  }

  const isSaving = createNonconformity.isPending || updateNonconformity.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando no conformidades...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            No Conformidades
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Registra y gestiona las no conformidades y acciones correctivas (CAPA) del sistema de gestión.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nueva no conformidad
        </Button>
      </div>

      {/* Summary */}
      <div className="space-y-4">
        <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Por estado</h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {(Object.keys(STATUS_META) as NonconformityStatus[]).map((status) => (
              <div key={status} className={cn('rounded-[18px] border p-5', STATUS_META[status].summaryClass)}>
                <p className="text-xs font-bold uppercase tracking-[0.1em]">{STATUS_META[status].label}</p>
                <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{statusCounts[status]}</p>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Por severidad</h2>
          <div className="grid grid-cols-3 gap-4">
            {(Object.keys(SEVERITY_META) as NonconformitySeverity[]).map((severity) => (
              <div key={severity} className={cn('rounded-[18px] border p-4', SEVERITY_META[severity].summaryClass)}>
                <p className="text-[11px] font-bold uppercase tracking-[0.08em]">{SEVERITY_META[severity].label}</p>
                <p className="mt-1 text-3xl font-bold leading-none tracking-[-0.04em]">{severityCounts[severity]}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[180px] flex-1">
          <label htmlFor="nc-status-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Estado
          </label>
          <select
            id="nc-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | NonconformityStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los estados</option>
            {(Object.keys(STATUS_META) as NonconformityStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px] flex-1">
          <label htmlFor="nc-severity-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Severidad
          </label>
          <select
            id="nc-severity-filter"
            value={severityFilter}
            onChange={(event) => setSeverityFilter(event.target.value as 'all' | NonconformitySeverity)}
            className={SELECT_CLASS}
          >
            <option value="all">Todas las severidades</option>
            {(Object.keys(SEVERITY_META) as NonconformitySeverity[]).map((severity) => (
              <option key={severity} value={severity}>
                {severity.charAt(0).toUpperCase() + severity.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px] flex-1">
          <label htmlFor="nc-source-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Origen
          </label>
          <select
            id="nc-source-filter"
            value={sourceFilter}
            onChange={(event) => setSourceFilter(event.target.value as 'all' | NonconformitySource)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los orígenes</option>
            {(Object.keys(SOURCE_LABELS) as NonconformitySource[]).map((source) => (
              <option key={source} value={source}>
                {SOURCE_LABELS[source]}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'no conformidad' : 'no conformidades'}
        </div>
      </div>

      {/* List */}
      {allItems.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <ClipboardX className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado no conformidades. Registra la primera para iniciar el análisis de causas.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primera no conformidad
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay no conformidades que coincidan con los filtros.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filtered.map((nc) => {
            const statusMeta = STATUS_META[nc.status] || STATUS_META.abierta
            const severityMeta = SEVERITY_META[nc.severity] || SEVERITY_META.media
            const linkedProcess = nc.process_id ? processName.get(nc.process_id) : undefined
            const linkedAudit = nc.audit_id ? auditTitle.get(nc.audit_id) : undefined
            return (
              <Card key={nc.id} className="mb-0 flex min-w-0 flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', severityMeta.className)}>
                        {severityMeta.label}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        {SOURCE_LABELS[nc.source] || nc.source}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {nc.title}
                    </h3>
                  </div>
                </div>

                {nc.description && (
                  <p className="mt-3 break-words text-sm leading-relaxed text-foreground/85">{nc.description}</p>
                )}

                <div className="mt-4 space-y-1.5 text-sm text-muted-foreground">
                  {linkedProcess && (
                    <p className="flex items-start gap-1.5">
                      <Network className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{linkedProcess}</span>
                    </p>
                  )}
                  {nc.audit_id && (
                    <p className="flex items-start gap-1.5">
                      <Link2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <Link
                        to={`/audits?audit=${nc.audit_id}`}
                        className="break-words font-semibold text-colmayor-teal-700 hover:underline"
                      >
                        {linkedAudit || 'Ver auditoría'}
                      </Link>
                    </p>
                  )}
                  {nc.responsible && (
                    <p className="flex items-start gap-1.5">
                      <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{nc.responsible}</span>
                    </p>
                  )}
                  {nc.due_date && (
                    <p className="flex items-start gap-1.5">
                      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Vence {formatShortDate(nc.due_date)}</span>
                    </p>
                  )}
                  {nc.closed_at && (
                    <p className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-colmayor-teal-700" aria-hidden="true" />
                      <span>Cerrada el {formatDate(nc.closed_at)}</span>
                    </p>
                  )}
                </div>

                {(nc.root_cause_method || nc.root_cause || nc.five_whys.length > 0 || nc.ishikawa_category) && (
                  <div className="mt-4 rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      Análisis de causa
                      {nc.root_cause_method ? ` · ${ROOT_CAUSE_LABELS[nc.root_cause_method]}` : ''}
                    </p>
                    {nc.root_cause && (
                      <p className="mt-1.5 break-words text-sm text-foreground/85">{nc.root_cause}</p>
                    )}
                    {nc.ishikawa_category && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Categoría Ishikawa: <span className="font-semibold text-foreground/80">{ISHIKAWA_LABELS[nc.ishikawa_category]}</span>
                      </p>
                    )}
                    {nc.five_whys.length > 0 && (
                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-foreground/80">
                        {nc.five_whys.map((why, index) => (
                          <li key={index} className="break-words">{why || '—'}</li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}

                {(nc.corrective_action || nc.preventive_action || nc.effectiveness_check) && (
                  <div className="mt-3 space-y-2 text-sm">
                    {nc.corrective_action && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Acción correctiva</p>
                        <p className="break-words text-foreground/85">{nc.corrective_action}</p>
                      </div>
                    )}
                    {nc.preventive_action && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Acción preventiva</p>
                        <p className="break-words text-foreground/85">{nc.preventive_action}</p>
                      </div>
                    )}
                    {nc.verification_date && (
                      <p className="text-xs text-muted-foreground">
                        Verificación: {formatShortDate(nc.verification_date)}
                      </p>
                    )}
                    {nc.effectiveness_check && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Verificación de eficacia</p>
                        <p className="break-words text-foreground/85">{nc.effectiveness_check}</p>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-5 flex items-center justify-end gap-2 border-t border-border/70 pt-3">
                  <Button size="sm" variant="outline" onClick={() => openEdit(nc)}>
                    <Pencil className="mr-1 h-4 w-4" />
                    Editar
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(nc)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                    title="Eliminar"
                    aria-label={`Eliminar ${nc.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar no conformidad' : 'Nueva no conformidad'}</CardTitle>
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
                <label htmlFor="nc-title" className="mb-1 block text-sm font-medium">
                  Título *
                </label>
                <Input
                  id="nc-title"
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Ej: Falta de registro de temperaturas en producción"
                  required
                />
              </div>

              <div>
                <label htmlFor="nc-description" className="mb-1 block text-sm font-medium">
                  Descripción
                </label>
                <textarea
                  id="nc-description"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Describe la situación encontrada..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="nc-source" className="mb-1 block text-sm font-medium">
                    Origen
                  </label>
                  <select
                    id="nc-source"
                    value={form.source}
                    onChange={(event) => setForm((current) => ({ ...current, source: event.target.value as NonconformitySource }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(SOURCE_LABELS) as NonconformitySource[]).map((source) => (
                      <option key={source} value={source}>
                        {SOURCE_LABELS[source]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="nc-severity" className="mb-1 block text-sm font-medium">
                    Severidad
                  </label>
                  <select
                    id="nc-severity"
                    value={form.severity}
                    onChange={(event) => setForm((current) => ({ ...current, severity: event.target.value as NonconformitySeverity }))}
                    className={SELECT_CLASS}
                  >
                    <option value="alta">Alta</option>
                    <option value="media">Media</option>
                    <option value="baja">Baja</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="nc-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="nc-status"
                    value={form.status}
                    onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as NonconformityStatus }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(STATUS_META) as NonconformityStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="nc-process" className="mb-1 block text-sm font-medium">
                    Proceso asociado
                  </label>
                  <select
                    id="nc-process"
                    value={form.process_id}
                    onChange={(event) => setForm((current) => ({ ...current, process_id: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin proceso</option>
                    {processList.map((process) => (
                      <option key={process.id} value={process.id}>
                        {process.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="nc-audit" className="mb-1 block text-sm font-medium">
                    Auditoría de origen
                  </label>
                  <select
                    id="nc-audit"
                    value={form.audit_id}
                    onChange={(event) => setForm((current) => ({ ...current, audit_id: event.target.value }))}
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin auditoría</option>
                    {auditList.map((audit) => (
                      <option key={audit.id} value={audit.id}>
                        {audit.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="nc-root-method" className="mb-1 block text-sm font-medium">
                    Método de análisis de causa
                  </label>
                  <select
                    id="nc-root-method"
                    value={form.root_cause_method}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        root_cause_method: event.target.value as '' | RootCauseMethod,
                      }))
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="">Sin método</option>
                    <option value="5_porques">5 Porqués</option>
                    <option value="ishikawa">Ishikawa</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>
                {form.root_cause_method === 'ishikawa' && (
                  <div>
                    <label htmlFor="nc-ishikawa" className="mb-1 block text-sm font-medium">
                      Categoría Ishikawa
                    </label>
                    <select
                      id="nc-ishikawa"
                      value={form.ishikawa_category}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          ishikawa_category: event.target.value as '' | IshikawaCategory,
                        }))
                      }
                      className={SELECT_CLASS}
                    >
                      <option value="">Sin categoría</option>
                      {(Object.keys(ISHIKAWA_LABELS) as IshikawaCategory[]).map((category) => (
                        <option key={category} value={category}>
                          {ISHIKAWA_LABELS[category]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {form.root_cause_method === '5_porques' && (
                <fieldset className="rounded-xl border border-colmayor-navy/[0.08] bg-[#F8FAF9] p-4">
                  <legend className="px-1 text-sm font-semibold">5 Porqués</legend>
                  <div className="mt-2 space-y-3">
                    {form.five_whys.map((why, index) => (
                      <div key={index}>
                        <label htmlFor={`nc-why-${index}`} className="mb-1 block text-xs font-medium text-muted-foreground">
                          ¿Por qué? ({index + 1})
                        </label>
                        <Input
                          id={`nc-why-${index}`}
                          value={why}
                          onChange={(event) => updateWhy(index, event.target.value)}
                          placeholder={`Por qué ${index + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}

              <div>
                <label htmlFor="nc-root-cause" className="mb-1 block text-sm font-medium">
                  Causa raíz
                </label>
                <textarea
                  id="nc-root-cause"
                  value={form.root_cause}
                  onChange={(event) => setForm((current) => ({ ...current, root_cause: event.target.value }))}
                  placeholder="Causa raíz identificada..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="nc-corrective" className="mb-1 block text-sm font-medium">
                    Acción correctiva
                  </label>
                  <textarea
                    id="nc-corrective"
                    value={form.corrective_action}
                    onChange={(event) => setForm((current) => ({ ...current, corrective_action: event.target.value }))}
                    placeholder="Acción para eliminar la causa..."
                    className={TEXTAREA_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="nc-preventive" className="mb-1 block text-sm font-medium">
                    Acción preventiva
                  </label>
                  <textarea
                    id="nc-preventive"
                    value={form.preventive_action}
                    onChange={(event) => setForm((current) => ({ ...current, preventive_action: event.target.value }))}
                    placeholder="Acción para evitar que ocurra..."
                    className={TEXTAREA_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="nc-responsible" className="mb-1 block text-sm font-medium">
                    Responsable
                  </label>
                  <Input
                    id="nc-responsible"
                    value={form.responsible}
                    onChange={(event) => setForm((current) => ({ ...current, responsible: event.target.value }))}
                    placeholder="Área o cargo"
                  />
                </div>
                <div>
                  <label htmlFor="nc-due-date" className="mb-1 block text-sm font-medium">
                    Fecha límite
                  </label>
                  <Input
                    id="nc-due-date"
                    type="date"
                    value={form.due_date}
                    onChange={(event) => setForm((current) => ({ ...current, due_date: event.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="nc-verification-date" className="mb-1 block text-sm font-medium">
                    Fecha de verificación
                  </label>
                  <Input
                    id="nc-verification-date"
                    type="date"
                    value={form.verification_date}
                    onChange={(event) => setForm((current) => ({ ...current, verification_date: event.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="nc-effectiveness" className="mb-1 block text-sm font-medium">
                  Verificación de eficacia
                </label>
                <textarea
                  id="nc-effectiveness"
                  value={form.effectiveness_check}
                  onChange={(event) => setForm((current) => ({ ...current, effectiveness_check: event.target.value }))}
                  placeholder="Cómo se verificará que la acción fue eficaz..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              {form.status === 'cerrada' && (
                <p className="rounded-lg border border-colmayor-teal-200 bg-colmayor-teal-50 px-3 py-2 text-xs text-colmayor-teal-800">
                  Al guardar con estado «Cerrada» se registra automáticamente la fecha de cierre.
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear no conformidad'}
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
