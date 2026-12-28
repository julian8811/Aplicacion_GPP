import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useTraining,
  useCreateTraining,
  useUpdateTraining,
  useDeleteTraining,
} from '@/hooks/useTraining'
import {
  GraduationCap,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  CalendarDays,
  Clock,
  User,
  Award,
  Building2,
  Tag,
  ExternalLink,
} from 'lucide-react'
import { cn, formatShortDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { TrainingInput, TrainingModality, TrainingRecord, TrainingStatus } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const STATUS_META: Record<TrainingStatus, { label: string; className: string; summaryClass: string }> = {
  planificado: {
    label: 'Planificado',
    className: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]',
    summaryClass: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]',
  },
  en_curso: {
    label: 'En curso',
    className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]',
    summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]',
  },
  completado: {
    label: 'Completado',
    className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
    summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
  },
  cancelado: {
    label: 'Cancelado',
    className: 'border-border bg-secondary text-muted-foreground',
    summaryClass: 'border-border bg-secondary text-foreground',
  },
}

const MODALITY_LABELS: Record<TrainingModality, string> = {
  presencial: 'Presencial',
  virtual: 'Virtual',
  mixta: 'Mixta',
}

interface TrainingFormState {
  course_name: string
  participant_name: string
  role: string
  category: string
  modality: TrainingModality
  provider: string
  planned_date: string
  completion_date: string
  hours: string
  status: TrainingStatus
  score: string
  certificate_url: string
  observations: string
}

const DEFAULT_FORM: TrainingFormState = {
  course_name: '',
  participant_name: '',
  role: '',
  category: '',
  modality: 'presencial',
  provider: '',
  planned_date: '',
  completion_date: '',
  hours: '0',
  status: 'planificado',
  score: '',
  certificate_url: '',
  observations: '',
}

function toFormState(record: TrainingRecord): TrainingFormState {
  return {
    course_name: record.course_name || '',
    participant_name: record.participant_name || '',
    role: record.role || '',
    category: record.category || '',
    modality: record.modality || 'presencial',
    provider: record.provider || '',
    planned_date: record.planned_date || '',
    completion_date: record.completion_date || '',
    hours: String(record.hours ?? 0),
    status: record.status || 'planificado',
    score: record.score === null || record.score === undefined ? '' : String(record.score),
    certificate_url: record.certificate_url || '',
    observations: record.observations || '',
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
            ¿Eliminar el registro de formación{' '}
            <span className="font-semibold text-foreground">{name}</span>? Esta acción no se puede
            deshacer.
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

export function TrainingPage() {
  const { data: records, isLoading } = useTraining()
  const createTraining = useCreateTraining()
  const updateTraining = useUpdateTraining()
  const deleteTraining = useDeleteTraining()

  const [statusFilter, setStatusFilter] = useState<'all' | TrainingStatus>('all')
  const [modalityFilter, setModalityFilter] = useState<'all' | TrainingModality>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<TrainingRecord | null>(null)
  const [form, setForm] = useState<TrainingFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<TrainingRecord | null>(null)

  const allRecords = records || []

  const filtered = useMemo(
    () =>
      allRecords.filter(
        (record) =>
          (statusFilter === 'all' || record.status === statusFilter) &&
          (modalityFilter === 'all' || record.modality === modalityFilter)
      ),
    [allRecords, statusFilter, modalityFilter]
  )

  const statusCounts = useMemo(() => {
    const counts: Record<TrainingStatus, number> = {
      planificado: 0,
      en_curso: 0,
      completado: 0,
      cancelado: 0,
    }
    for (const record of allRecords) counts[record.status] = (counts[record.status] || 0) + 1
    return counts
  }, [allRecords])

  const totalHours = useMemo(
    () => allRecords.reduce((sum, record) => sum + Number(record.hours || 0), 0),
    [allRecords]
  )

  const averageScore = useMemo(() => {
    const scores = allRecords
      .filter((record) => record.status === 'completado' && record.score !== null && record.score !== undefined)
      .map((record) => Number(record.score))
    if (scores.length === 0) return null
    return scores.reduce((sum, score) => sum + score, 0) / scores.length
  }, [allRecords])

  const averageScoreLabel =
    averageScore === null
      ? '—'
      : Number.isInteger(averageScore)
        ? String(averageScore)
        : averageScore.toFixed(1)

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (record: TrainingRecord) => {
    setEditing(record)
    setForm(toFormState(record))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.course_name.trim() || !form.participant_name.trim()) {
      toast.error('Por favor completa el nombre del curso y del participante')
      return
    }
    const hoursRaw = form.hours.trim()
    const hoursNumber = hoursRaw === '' ? 0 : Number(hoursRaw)
    if (!Number.isInteger(hoursNumber) || hoursNumber < 0) {
      toast.error('Las horas deben ser un número entero mayor o igual a 0')
      return
    }
    let score: number | null = null
    const scoreRaw = form.score.trim()
    if (scoreRaw !== '') {
      const scoreNumber = Number(scoreRaw)
      if (!Number.isInteger(scoreNumber) || scoreNumber < 0 || scoreNumber > 100) {
        toast.error('La calificación debe ser un entero entre 0 y 100')
        return
      }
      score = scoreNumber
    }

    const payload: TrainingInput = {
      course_name: form.course_name.trim(),
      participant_name: form.participant_name.trim(),
      role: form.role.trim() || null,
      category: form.category.trim() || null,
      modality: form.modality,
      provider: form.provider.trim() || null,
      planned_date: form.planned_date || null,
      completion_date: form.completion_date || null,
      hours: hoursNumber,
      status: form.status,
      score,
      certificate_url: form.certificate_url.trim() || null,
      observations: form.observations.trim() || null,
    }

    try {
      if (editing) {
        await updateTraining.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createTraining.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el registro de formación')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteTraining.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createTraining.isPending || updateTraining.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando registros de formación...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Formación y Competencias
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Gestiona las capacitaciones, competencias y certificados del personal para demostrar la
            competencia requerida por el sistema de gestión.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo registro
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        {(Object.keys(STATUS_META) as TrainingStatus[]).map((status) => (
          <div key={status} className={cn('rounded-[18px] border p-5', STATUS_META[status].summaryClass)}>
            <p className="text-xs font-bold uppercase tracking-[0.1em]">{STATUS_META[status].label}</p>
            <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
              {statusCounts[status]}
            </p>
          </div>
        ))}
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Horas totales
          </p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{totalHours}</p>
        </div>
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Promedio completados
          </p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
            {averageScoreLabel}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[180px] flex-1">
          <label
            htmlFor="training-status-filter"
            className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground"
          >
            Estado
          </label>
          <select
            id="training-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | TrainingStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los estados</option>
            {(Object.keys(STATUS_META) as TrainingStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px] flex-1">
          <label
            htmlFor="training-modality-filter"
            className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground"
          >
            Modalidad
          </label>
          <select
            id="training-modality-filter"
            value={modalityFilter}
            onChange={(event) => setModalityFilter(event.target.value as 'all' | TrainingModality)}
            className={SELECT_CLASS}
          >
            <option value="all">Todas las modalidades</option>
            {(Object.keys(MODALITY_LABELS) as TrainingModality[]).map((modality) => (
              <option key={modality} value={modality}>
                {MODALITY_LABELS[modality]}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}
        </div>
      </div>

      {/* List */}
      {allRecords.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <GraduationCap className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado formaciones. Crea el primer registro para iniciar el control de
              competencias del personal.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer registro
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay registros que coincidan con los filtros.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((record) => {
            const statusMeta = STATUS_META[record.status] || STATUS_META.planificado
            return (
              <Card key={record.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          statusMeta.className
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        {MODALITY_LABELS[record.modality] || record.modality}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-1 text-xs font-bold text-foreground">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {record.hours} h
                      </span>
                      {record.score !== null && record.score !== undefined && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-colmayor-teal-200 bg-colmayor-teal-50 px-2 py-1 text-xs font-bold text-colmayor-teal-800">
                          <Award className="h-3.5 w-3.5" aria-hidden="true" />
                          {record.score}/100
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {record.course_name}
                    </h3>
                    <p className="mt-1 flex items-start gap-1.5 text-sm text-foreground/85">
                      <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{record.participant_name}</span>
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2 xl:grid-cols-3">
                      <p className="break-words">
                        <span className="font-semibold text-foreground/80">Rol:</span>{' '}
                        {record.role || '—'}
                      </p>
                      <p className="flex items-start gap-1.5 break-words">
                        <Tag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{record.category || 'Sin categoría'}</span>
                      </p>
                      <p className="flex items-start gap-1.5 break-words">
                        <Building2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{record.provider || 'Sin proveedor'}</span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Planificada:{' '}
                          {record.planned_date ? formatShortDate(record.planned_date) : 'Sin fecha'}
                        </span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Finalización:{' '}
                          {record.completion_date ? formatShortDate(record.completion_date) : 'Sin fecha'}
                        </span>
                      </p>
                      {record.certificate_url && (
                        <p className="flex items-start gap-1.5">
                          <ExternalLink className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <a
                            href={record.certificate_url}
                            target="_blank"
                            rel="noreferrer"
                            className="break-all font-semibold text-colmayor-teal-700 hover:underline"
                          >
                            Ver certificado
                          </a>
                        </p>
                      )}
                    </div>
                    {record.observations && (
                      <p className="mt-3 break-words text-sm leading-relaxed text-foreground/85">
                        {record.observations}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 lg:w-[180px] lg:shrink-0 lg:flex-col lg:items-stretch">
                    <Button size="sm" variant="outline" onClick={() => openEdit(record)} className="flex-1">
                      <Pencil className="mr-1 h-4 w-4" />
                      Editar
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(record)}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                      title="Eliminar"
                      aria-label={`Eliminar ${record.course_name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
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
              <CardTitle>{editing ? 'Editar registro de formación' : 'Nuevo registro de formación'}</CardTitle>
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
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="training-course-name" className="mb-1 block text-sm font-medium">
                    Curso o capacitación *
                  </label>
                  <Input
                    id="training-course-name"
                    value={form.course_name}
                    onChange={(event) => setForm((current) => ({ ...current, course_name: event.target.value }))}
                    placeholder="Ej: Inducción en inocuidad alimentaria"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="training-participant-name" className="mb-1 block text-sm font-medium">
                    Participante *
                  </label>
                  <Input
                    id="training-participant-name"
                    value={form.participant_name}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, participant_name: event.target.value }))
                    }
                    placeholder="Nombre del colaborador"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="training-role" className="mb-1 block text-sm font-medium">
                    Rol o cargo
                  </label>
                  <Input
                    id="training-role"
                    value={form.role}
                    onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}
                    placeholder="Ej: Jefe de producción"
                  />
                </div>
                <div>
                  <label htmlFor="training-category" className="mb-1 block text-sm font-medium">
                    Categoría
                  </label>
                  <Input
                    id="training-category"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                    placeholder="Ej: Inocuidad"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="training-modality" className="mb-1 block text-sm font-medium">
                    Modalidad
                  </label>
                  <select
                    id="training-modality"
                    value={form.modality}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, modality: event.target.value as TrainingModality }))
                    }
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(MODALITY_LABELS) as TrainingModality[]).map((modality) => (
                      <option key={modality} value={modality}>
                        {MODALITY_LABELS[modality]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="training-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="training-status"
                    value={form.status}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, status: event.target.value as TrainingStatus }))
                    }
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(STATUS_META) as TrainingStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="training-hours" className="mb-1 block text-sm font-medium">
                    Horas
                  </label>
                  <Input
                    id="training-hours"
                    type="number"
                    min={0}
                    step={1}
                    value={form.hours}
                    onChange={(event) => setForm((current) => ({ ...current, hours: event.target.value }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="training-provider" className="mb-1 block text-sm font-medium">
                    Proveedor o entidad
                  </label>
                  <Input
                    id="training-provider"
                    value={form.provider}
                    onChange={(event) => setForm((current) => ({ ...current, provider: event.target.value }))}
                    placeholder="Ej: SENA"
                  />
                </div>
                <div>
                  <label htmlFor="training-score" className="mb-1 block text-sm font-medium">
                    Calificación (0 a 100)
                  </label>
                  <Input
                    id="training-score"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={form.score}
                    onChange={(event) => setForm((current) => ({ ...current, score: event.target.value }))}
                    placeholder="Opcional"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="training-planned-date" className="mb-1 block text-sm font-medium">
                    Fecha planificada
                  </label>
                  <Input
                    id="training-planned-date"
                    type="date"
                    value={form.planned_date}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, planned_date: event.target.value }))
                    }
                  />
                </div>
                <div>
                  <label htmlFor="training-completion-date" className="mb-1 block text-sm font-medium">
                    Fecha de finalización
                  </label>
                  <Input
                    id="training-completion-date"
                    type="date"
                    value={form.completion_date}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, completion_date: event.target.value }))
                    }
                  />
                </div>
              </div>

              <div>
                <label htmlFor="training-certificate-url" className="mb-1 block text-sm font-medium">
                  Enlace al certificado
                </label>
                <Input
                  id="training-certificate-url"
                  value={form.certificate_url}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, certificate_url: event.target.value }))
                  }
                  placeholder="https://..."
                />
              </div>

              <div>
                <label htmlFor="training-observations" className="mb-1 block text-sm font-medium">
                  Observaciones
                </label>
                <textarea
                  id="training-observations"
                  value={form.observations}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, observations: event.target.value }))
                  }
                  placeholder="Notas sobre la capacitación o el desempeño del participante..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear registro'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          name={`${deleteTarget.course_name} · ${deleteTarget.participant_name}`}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
