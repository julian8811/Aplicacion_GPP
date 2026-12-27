import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useActionPlans, useCreateActionPlan, useUpdateActionPlan, useDeleteActionPlan, useRecommendations } from '@/hooks/useApi'
import {
  Trash2,
  Plus,
  X,
  Check,
  ChevronDown,
  AlertCircle,
  Wand2,
  List,
  Columns3,
  GanttChartSquare,
  Link2,
  ExternalLink,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn, formatShortDate, parseLocalDate, toLocalDateString } from '@/lib/utils'
import type { ActionPlanStatus } from '@/types'

type ActionPlan = {
  id: string
  evaluation_id: string
  element: string
  action: string
  responsible: string
  due_date: string | null
  status: 'pendiente' | 'en_progreso' | 'completada'
  priority?: string
  why?: string | null
  where?: string | null
  how?: string | null
  how_much?: string | null
  progress?: number | null
  evidence_url?: string | null
  start_date?: string | null
}

type SortKey = 'status' | 'due_date'
type ViewMode = 'tabla' | 'kanban' | 'gantt'

const STATUS_ORDER: Record<string, number> = { pendiente: 0, en_progreso: 1, completada: 2 }

const KANBAN_COLUMNS: Array<{
  status: ActionPlanStatus
  label: string
  headerClass: string
  dotClass: string
}> = [
  {
    status: 'pendiente',
    label: 'Pendiente',
    headerClass: 'border-error/20 bg-error/5',
    dotClass: 'bg-error',
  },
  {
    status: 'en_progreso',
    label: 'En progreso',
    headerClass: 'border-warning/25 bg-warning/5',
    dotClass: 'bg-warning',
  },
  {
    status: 'completada',
    label: 'Completada',
    headerClass: 'border-colmayor-teal-200 bg-colmayor-teal-50/60',
    dotClass: 'bg-colmayor-teal',
  },
]

function clampProgress(value: unknown): number {
  const numeric = Number(value)
  if (Number.isNaN(numeric)) return 0
  return Math.max(0, Math.min(100, Math.round(numeric)))
}

function parseDateMs(value?: string | null): number | null {
  if (!value) return null
  const date = parseLocalDate(value)
  const time = date.getTime()
  return Number.isNaN(time) ? null : time
}

function priorityClasses(priority?: string | null): string {
  const normalized = (priority || '').toUpperCase()
  if (normalized === 'ALTA') return 'border-error/25 bg-error/10 text-error'
  if (normalized === 'MEDIA') return 'border-warning/25 bg-warning/10 text-warning'
  if (normalized === 'BAJA') return 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800'
  return 'border-border bg-secondary text-muted-foreground'
}

function progressBarClass(progress: number): string {
  if (progress >= 100) return 'bg-colmayor-teal'
  if (progress > 0) return 'bg-colmayor-orange'
  return 'bg-colmayor-navy-300'
}

// Status dropdown for inline editing
function StatusDropdown({
  currentStatus,
  onSelect,
}: {
  currentStatus: string
  onSelect: (status: string) => void
}) {
  const [open, setOpen] = useState(false)

  const statuses = [
    { value: 'pendiente', label: 'Pendiente', className: 'bg-error/10 text-error border-error/25' },
    { value: 'en_progreso', label: 'En Progreso', className: 'bg-warning/10 text-warning border-warning/25' },
    { value: 'completada', label: 'Completada', className: 'bg-colmayor-teal-50 text-colmayor-teal-800 border-colmayor-teal-200' },
  ]

  const currentConfig = statuses.find((s) => s.value === currentStatus) || statuses[0]

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex min-h-[44px] items-center gap-1 hover:opacity-80 transition-opacity"
      >
        <span
          className={cn(
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide border',
            currentConfig.className
          )}
        >
          {currentConfig.label}
        </span>
        <ChevronDown className="w-3 h-3 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute z-10 mt-1 w-40 bg-white border border-border rounded-md shadow-lift">
          {statuses.map((status) => (
            <button
              key={status.value}
              onClick={() => {
                onSelect(status.value)
                setOpen(false)
              }}
              className={cn(
                'w-full text-left px-3 py-2 text-sm hover:bg-secondary transition-colors',
                status.value === currentStatus && 'bg-secondary'
              )}
            >
              <span
                className={cn(
                  'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide border',
                  status.className
                )}
              >
                {status.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Editable cell component
function EditableCell({
  value,
  onSave,
  type = 'text',
  placeholder = '',
}: {
  value: string
  onSave: (value: string) => void
  type?: 'text' | 'date'
  placeholder?: string
}) {
  const [editing, setEditing] = useState(false)
  const [tempValue, setTempValue] = useState(value)

  const handleSave = () => {
    onSave(tempValue)
    setEditing(false)
  }

  const handleCancel = () => {
    setTempValue(value)
    setEditing(false)
  }

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <input
          type={type}
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          className="w-full rounded border border-border bg-white px-2 py-1 text-sm text-foreground focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60"
          placeholder={placeholder}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave()
            if (e.key === 'Escape') handleCancel()
          }}
        />
        <button
          onClick={handleSave}
          className="inline-flex h-11 w-11 items-center justify-center text-success hover:bg-success/10 rounded"
          title="Guardar"
          aria-label="Guardar"
        >
          <Check className="w-4 h-4" />
        </button>
        <button
          onClick={handleCancel}
          className="inline-flex h-11 w-11 items-center justify-center text-error hover:bg-error/10 rounded"
          title="Cancelar"
          aria-label="Cancelar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    )
  }

  return (
    <div
      onClick={() => {
        setTempValue(value)
        setEditing(true)
      }}
      className="px-2 py-1 text-sm cursor-pointer hover:bg-secondary/50 rounded transition-colors min-h-[44px] flex items-center"
    >
      {value || <span className="text-muted-foreground italic">{placeholder}</span>}
    </div>
  )
}

// Inline editable progress (0-100)
function ProgressCell({ value, onSave }: { value: number; onSave: (value: number) => void }) {
  const clamped = clampProgress(value ?? 0)
  const [editing, setEditing] = useState(false)
  const [tempValue, setTempValue] = useState(String(clamped))

  const handleSave = () => {
    onSave(clampProgress(tempValue))
    setEditing(false)
  }

  const handleCancel = () => {
    setTempValue(String(clamped))
    setEditing(false)
  }

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={100}
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          className="w-16 rounded border border-border bg-white px-2 py-1 text-sm text-foreground focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60"
          aria-label="Avance (0 a 100)"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave()
            if (e.key === 'Escape') handleCancel()
          }}
        />
        <button
          onClick={handleSave}
          className="inline-flex h-11 w-11 items-center justify-center text-success hover:bg-success/10 rounded"
          title="Guardar"
          aria-label="Guardar avance"
        >
          <Check className="w-4 h-4" />
        </button>
        <button
          onClick={handleCancel}
          className="inline-flex h-11 w-11 items-center justify-center text-error hover:bg-error/10 rounded"
          title="Cancelar"
          aria-label="Cancelar avance"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => {
        setTempValue(String(clamped))
        setEditing(true)
      }}
      className="flex min-h-[44px] w-full min-w-[110px] items-center gap-2 rounded px-1 text-left transition-colors hover:bg-secondary/50"
      title="Editar avance"
      aria-label={`Editar avance (${clamped}%)`}
    >
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-colmayor-navy/[0.08]">
        <span
          className={cn('block h-full rounded-full', progressBarClass(clamped))}
          style={{ width: `${clamped}%` }}
        />
      </span>
      <span className="w-9 shrink-0 text-right text-xs font-semibold text-foreground">{clamped}%</span>
    </button>
  )
}

// Inline editable evidence URL with link icon
function EvidenceCell({
  value,
  onSave,
}: {
  value: string | null | undefined
  onSave: (value: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [tempValue, setTempValue] = useState(value || '')

  const handleSave = () => {
    const trimmed = tempValue.trim()
    onSave(trimmed || null)
    setEditing(false)
  }

  const handleCancel = () => {
    setTempValue(value || '')
    setEditing(false)
  }

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <input
          type="url"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          placeholder="https://..."
          className="w-40 rounded border border-border bg-white px-2 py-1 text-sm text-foreground focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60"
          aria-label="URL de evidencia"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave()
            if (e.key === 'Escape') handleCancel()
          }}
        />
        <button
          onClick={handleSave}
          className="inline-flex h-11 w-11 items-center justify-center text-success hover:bg-success/10 rounded"
          title="Guardar"
          aria-label="Guardar evidencia"
        >
          <Check className="w-4 h-4" />
        </button>
        <button
          onClick={handleCancel}
          className="inline-flex h-11 w-11 items-center justify-center text-error hover:bg-error/10 rounded"
          title="Cancelar"
          aria-label="Cancelar evidencia"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-[44px] items-center gap-1">
      <button
        type="button"
        onClick={() => {
          setTempValue(value || '')
          setEditing(true)
        }}
        className="inline-flex h-11 w-11 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        title={value ? 'Editar enlace de evidencia' : 'Agregar enlace de evidencia'}
        aria-label={value ? 'Editar enlace de evidencia' : 'Agregar enlace de evidencia'}
      >
        <Link2 className="h-4 w-4" />
      </button>
      {value && (
        <a
          href={value}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 w-11 items-center justify-center rounded text-colmayor-teal-700 transition-colors hover:bg-colmayor-teal-50"
          title={value}
          aria-label="Ver evidencia"
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      )}
    </div>
  )
}

// Auto-populate confirmation dialog
function AutoPopulateDialog({
  count,
  onConfirm,
  onCancel,
}: {
  count: number
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 backdrop-blur-sm">
      <Card className="w-full max-w-md mx-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wand2 className="w-5 h-5" />
            Auto-popular Plan de Acción
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            Se crearán <span className="font-bold text-foreground">{count}</span> planes de acción
            basados en las recomendaciones de prioridad ALTA. ¿Continuar?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>Cancelar</Button>
            <Button onClick={onConfirm}>Crear</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Delete confirmation modal
function DeleteConfirmation({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 backdrop-blur-sm">
      <Card className="w-full max-w-md mx-4">
        <CardHeader>
          <CardTitle className="text-error">Confirmar eliminación</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            ¿Estás seguro de que deseas eliminar esta acción? Esta acción no se puede deshacer.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>Cancelar</Button>
            <Button variant="destructive" onClick={onConfirm}>Eliminar</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// New action plan form (5W2H + progress/evidence/dates)
function NewActionPlanForm({
  evaluationId,
  onSuccess,
}: {
  evaluationId: string
  onSuccess: () => void
}) {
  const [element, setElement] = useState('')
  const [action, setAction] = useState('')
  const [responsible, setResponsible] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [startDate, setStartDate] = useState('')
  const [progress, setProgress] = useState('0')
  const [why, setWhy] = useState('')
  const [whereValue, setWhereValue] = useState('')
  const [how, setHow] = useState('')
  const [howMuch, setHowMuch] = useState('')
  const [evidenceUrl, setEvidenceUrl] = useState('')
  const [showForm, setShowForm] = useState(false)

  const createActionPlan = useCreateActionPlan()

  const resetForm = () => {
    setElement('')
    setAction('')
    setResponsible('')
    setDueDate('')
    setStartDate('')
    setProgress('0')
    setWhy('')
    setWhereValue('')
    setHow('')
    setHowMuch('')
    setEvidenceUrl('')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!element.trim() || !action.trim()) {
      toast.error('Por favor completa los campos obligatorios')
      return
    }

    createActionPlan.mutate(
      {
        evaluation_id: evaluationId,
        element: element.trim(),
        action: action.trim(),
        responsible: responsible.trim(),
        due_date: dueDate || null,
        start_date: startDate || null,
        status: 'pendiente',
        why: why.trim() || null,
        where: whereValue.trim() || null,
        how: how.trim() || null,
        how_much: howMuch.trim() || null,
        progress: clampProgress(progress),
        evidence_url: evidenceUrl.trim() || null,
      },
      {
        onSuccess: () => {
          resetForm()
          setShowForm(false)
          onSuccess()
        },
      }
    )
  }

  if (!showForm) {
    return (
      <Button onClick={() => setShowForm(true)} className="w-full md:w-auto">
        <Plus className="w-4 h-4 mr-1" />
        Nueva Acción
      </Button>
    )
  }

  const textareaClass =
    'min-h-[80px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-lg">Crear nueva acción</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="plan-element" className="block text-sm font-medium mb-1">Elemento *</label>
              <Input
                id="plan-element"
                value={element}
                onChange={(e) => setElement(e.target.value)}
                placeholder="Ej: Análisis del contexto"
                required
              />
            </div>
            <div>
              <label htmlFor="plan-responsible" className="block text-sm font-medium mb-1">Responsable</label>
              <Input
                id="plan-responsible"
                value={responsible}
                onChange={(e) => setResponsible(e.target.value)}
                placeholder="Nombre del responsable"
              />
            </div>
          </div>
          <div>
            <label htmlFor="plan-action" className="block text-sm font-medium mb-1">Acción *</label>
            <textarea
              id="plan-action"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              placeholder="Descripción de la acción a realizar..."
              className={textareaClass}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="plan-start" className="block text-sm font-medium mb-1">Fecha de inicio</label>
              <Input
                id="plan-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="plan-due" className="block text-sm font-medium mb-1">Fecha límite</label>
              <Input
                id="plan-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="plan-progress" className="block text-sm font-medium mb-1">Avance (0-100%)</label>
              <Input
                id="plan-progress"
                type="number"
                min={0}
                max={100}
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="plan-evidence" className="block text-sm font-medium mb-1">Evidencia (URL)</label>
              <Input
                id="plan-evidence"
                type="url"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-foreground">5W2H · Detalle de la acción</p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="plan-why" className="block text-sm font-medium mb-1">¿Por qué? (Why)</label>
                <textarea
                  id="plan-why"
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  placeholder="Justificación o causa de la acción"
                  className={textareaClass}
                />
              </div>
              <div>
                <label htmlFor="plan-where" className="block text-sm font-medium mb-1">¿Dónde? (Where)</label>
                <Input
                  id="plan-where"
                  value={whereValue}
                  onChange={(e) => setWhereValue(e.target.value)}
                  placeholder="Área, sede o proceso"
                />
              </div>
              <div>
                <label htmlFor="plan-how" className="block text-sm font-medium mb-1">¿Cómo? (How)</label>
                <textarea
                  id="plan-how"
                  value={how}
                  onChange={(e) => setHow(e.target.value)}
                  placeholder="Metodología o pasos para implementarla"
                  className={textareaClass}
                />
              </div>
              <div>
                <label htmlFor="plan-how-much" className="block text-sm font-medium mb-1">¿Cuánto? (How much)</label>
                <Input
                  id="plan-how-much"
                  value={howMuch}
                  onChange={(e) => setHowMuch(e.target.value)}
                  placeholder="Costo o recursos estimados"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowForm(false)
                resetForm()
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={createActionPlan.isPending}>
              {createActionPlan.isPending ? 'Creando...' : 'Crear Acción'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

// Kanban board view
function KanbanView({
  plans,
  onStatusChange,
  onDelete,
}: {
  plans: ActionPlan[]
  onStatusChange: (id: string, status: ActionPlanStatus) => void
  onDelete: (id: string) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {KANBAN_COLUMNS.map((column) => {
        const columnPlans = plans.filter((plan) => plan.status === column.status)
        return (
          <section
            key={column.status}
            className={cn('min-w-0 rounded-xl border p-3 sm:p-4', column.headerClass)}
            aria-label={`Columna ${column.label}`}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-foreground">
                <span className={cn('h-2.5 w-2.5 rounded-full', column.dotClass)} aria-hidden="true" />
                {column.label}
              </h3>
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-muted-foreground">
                {columnPlans.length}
              </span>
            </div>
            <div className="space-y-3">
              {columnPlans.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-white/60 px-3 py-6 text-center text-xs text-muted-foreground">
                  Sin acciones en {column.label.toLowerCase()}.
                </p>
              ) : (
                columnPlans.map((plan) => {
                  const progress = clampProgress(plan.progress ?? 0)
                  return (
                    <article
                      key={plan.id}
                      className="min-w-0 rounded-lg border border-colmayor-navy/[0.07] bg-white p-4 shadow-[0_10px_24px_-20px_rgba(23,33,57,0.35)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            {plan.element || 'Sin elemento'}
                          </p>
                          <h4 className="mt-1 break-words text-sm font-semibold leading-snug text-foreground">
                            {plan.action || 'Sin descripción'}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDelete(plan.id)}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded text-error transition-colors hover:bg-error/10"
                          title="Eliminar"
                          aria-label={`Eliminar ${plan.action || 'acción'}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {plan.priority && (
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                              priorityClasses(plan.priority)
                            )}
                          >
                            {plan.priority}
                          </span>
                        )}
                        {plan.responsible && (
                          <span className="min-w-0 break-words text-xs text-muted-foreground">
                            {plan.responsible}
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-xs text-muted-foreground">
                        {plan.due_date
                          ? `Vence: ${formatShortDate(plan.due_date)}`
                          : 'Sin fecha límite'}
                        {plan.start_date ? ` · Inicio: ${formatShortDate(plan.start_date)}` : ''}
                      </p>

                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                          <span>Avance</span>
                          <b className="text-foreground">{progress}%</b>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-colmayor-navy/[0.08]">
                          <div
                            className={cn('h-full rounded-full', progressBarClass(progress))}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <label className="sr-only" htmlFor={`kanban-status-${plan.id}`}>
                          Cambiar estado de {plan.action || 'acción'}
                        </label>
                        <select
                          id={`kanban-status-${plan.id}`}
                          value={plan.status}
                          onChange={(e) => onStatusChange(plan.id, e.target.value as ActionPlanStatus)}
                          className="h-11 min-w-0 flex-1 rounded-md border border-border bg-white px-2 text-xs font-medium text-foreground focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60"
                        >
                          <option value="pendiente">Pendiente</option>
                          <option value="en_progreso">En progreso</option>
                          <option value="completada">Completada</option>
                        </select>
                        {plan.evidence_url && (
                          <a
                            href={plan.evidence_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border text-colmayor-teal-700 transition-colors hover:bg-colmayor-teal-50"
                            title={plan.evidence_url}
                            aria-label="Ver evidencia"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// Simple Gantt timeline view
function GanttView({ plans }: { plans: ActionPlan[] }) {
  const DAY = 86_400_000
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayMs = today.getTime()

  const hasAnyDate = plans.some(
    (plan) => parseDateMs(plan.start_date) !== null || parseDateMs(plan.due_date) !== null
  )

  const rows = plans.map((plan) => {
    const start = parseDateMs(plan.start_date) ?? parseDateMs(plan.due_date) ?? todayMs
    const rawEnd = parseDateMs(plan.due_date) ?? parseDateMs(plan.start_date) ?? todayMs
    return { plan, startMs: start, endMs: Math.max(rawEnd, start) }
  })

  const minStart = Math.min(...rows.map((row) => row.startMs))
  const maxEndRaw = Math.max(...rows.map((row) => row.endMs))
  const maxEnd = Math.max(maxEndRaw, minStart + 30 * DAY)
  const range = maxEnd - minStart || DAY

  const monthFormatter = new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit' })
  const ticks: Array<{ label: string; left: number }> = []
  const cursor = new Date(minStart)
  cursor.setDate(1)
  cursor.setHours(0, 0, 0, 0)
  while (cursor.getTime() <= maxEnd && ticks.length < 24) {
    const left = ((cursor.getTime() - minStart) / range) * 100
    if (left >= 0 && left <= 100) {
      ticks.push({ label: monthFormatter.format(cursor).replace('.', ''), left })
    }
    cursor.setMonth(cursor.getMonth() + 1)
  }
  if (ticks.length === 0) {
    ticks.push({ label: formatShortDate(new Date(minStart)), left: 0 })
  }

  return (
    <Card className="mb-0 overflow-hidden">
      <CardContent className="p-0">
        {!hasAnyDate && (
          <p className="border-b border-border/70 px-4 py-3 text-xs text-muted-foreground">
            Sin fechas definidas en las acciones: se usa la fecha actual como referencia.
          </p>
        )}
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            {/* Timeline header */}
            <div className="flex border-b border-border/70 bg-secondary/40">
              <div className="w-[220px] shrink-0 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Acción
              </div>
              <div className="relative h-9 flex-1">
                {ticks.map((tick) => (
                  <span
                    key={`${tick.label}-${tick.left}`}
                    className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] font-medium text-muted-foreground"
                    style={{ left: `${tick.left}%` }}
                  >
                    {tick.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-border/60">
              {rows.map(({ plan, startMs, endMs }) => {
                const left = Math.max(0, Math.min(100, ((startMs - minStart) / range) * 100))
                const rawWidth = ((endMs - startMs) / range) * 100
                const width = Math.max(1.5, Math.min(100 - left, rawWidth))
                const progress = clampProgress(plan.progress ?? 0)
                const startLabel = plan.start_date || plan.due_date || toLocalDateString(new Date(startMs))
                const endLabel = plan.due_date || plan.start_date || toLocalDateString(new Date(endMs))
                const barClass =
                  plan.status === 'completada'
                    ? 'bg-colmayor-teal'
                    : plan.status === 'en_progreso'
                    ? 'bg-colmayor-orange'
                    : 'bg-colmayor-navy-400'
                return (
                  <div key={plan.id} className="flex items-stretch">
                    <div className="w-[220px] shrink-0 px-4 py-2.5">
                      <p
                        className="truncate text-xs font-semibold text-foreground"
                        title={plan.action}
                      >
                        {plan.action || 'Sin descripción'}
                      </p>
                      <p
                        className="truncate text-[11px] text-muted-foreground"
                        title={plan.element}
                      >
                        {plan.element || 'Sin elemento'}
                      </p>
                    </div>
                    <div className="relative h-14 flex-1">
                      {ticks.map((tick) => (
                        <span
                          key={`grid-${tick.label}-${tick.left}`}
                          aria-hidden="true"
                          className="absolute top-0 h-full border-l border-dashed border-border/60"
                          style={{ left: `${tick.left}%` }}
                        />
                      ))}
                      <div
                        className={cn(
                          'absolute top-1/2 flex h-7 -translate-y-1/2 items-center overflow-hidden rounded-md text-[10px] font-semibold text-white shadow-sm',
                          barClass
                        )}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        title={`${plan.element ? `${plan.element} · ` : ''}${plan.action}\nInicio: ${startLabel}\nFin: ${endLabel}\nAvance: ${progress}%${plan.responsible ? `\nResponsable: ${plan.responsible}` : ''}`}
                      >
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 bg-white/25"
                          style={{ width: `${progress}%` }}
                        />
                        <span className="relative z-10 truncate px-1.5">{progress}%</span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function ActionPlanPage() {
  const [searchParams] = useSearchParams()
  const evaluationId = searchParams.get('evaluation_id') || ''
  const queryClient = useQueryClient()

  const { data: actionPlans, isLoading } = useActionPlans(evaluationId || undefined)
  const { data: recommendations } = useRecommendations(evaluationId)
  const updateActionPlan = useUpdateActionPlan()
  const deleteActionPlan = useDeleteActionPlan()
  const createActionPlan = useCreateActionPlan()

  const [sortKey, setSortKey] = useState<SortKey>('status')
  const [sortAsc, setSortAsc] = useState(true)
  const [view, setView] = useState<ViewMode>('tabla')
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [autoPopulateCount, setAutoPopulateCount] = useState<number | null>(null)

  // Sort action plans (applies to table and gantt ordering)
  const sortedPlans = [...(actionPlans || [])].sort((a, b) => {
    if (sortKey === 'status') {
      const comparison = (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99)
      return sortAsc ? comparison : -comparison
    }

    if (sortKey === 'due_date') {
      const aTime = a.due_date ? parseLocalDate(a.due_date).getTime() : NaN
      const bTime = b.due_date ? parseLocalDate(b.due_date).getTime() : NaN
      const aMissing = Number.isNaN(aTime)
      const bMissing = Number.isNaN(bTime)
      // Missing/invalid due dates always go last regardless of sort direction.
      if (aMissing && bMissing) return 0
      if (aMissing) return 1
      if (bMissing) return -1
      const comparison = aTime - bTime
      return sortAsc ? comparison : -comparison
    }

    return 0
  })

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc)
    } else {
      setSortKey(key)
      setSortAsc(true)
    }
  }

  const handleUpdateField = (id: string, field: keyof ActionPlan, value: any) => {
    updateActionPlan.mutate({ id, [field]: value })
  }

  const handleDelete = (id: string) => {
    setDeleteId(id)
  }

  const confirmDelete = () => {
    if (deleteId) {
      deleteActionPlan.mutate(deleteId)
      setDeleteId(null)
    }
  }

  // Auto-populate from recommendations
  const altaRecommendations = recommendations?.filter((r) => r.priority === 'ALTA') || []

  const handleAutoPopulate = () => {
    if (altaRecommendations.length === 0) {
      toast.error('No hay recomendaciones de prioridad ALTA')
      return
    }
    setAutoPopulateCount(altaRecommendations.length)
  }

  const confirmAutoPopulate = () => {
    if (!autoPopulateCount || !evaluationId) return

    altaRecommendations.forEach((rec) => {
      createActionPlan.mutate({
        evaluation_id: evaluationId,
        element: rec.element,
        action: rec.recommendation,
        responsible: '',
        due_date: null,
        start_date: null,
        status: 'pendiente',
        progress: 0,
      })
    })

    setAutoPopulateCount(null)
    toast.success(`${altaRecommendations.length} acciones creadas desde recomendaciones`)
    queryClient.invalidateQueries({ queryKey: ['action-plans'] })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Cargando planes de acción...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">Plan de Acción</h1>
          <p className="text-muted-foreground">
            Gestiona las acciones derivadas de tu evaluación
          </p>
        </div>
        {evaluationId && altaRecommendations.length > 0 && (
          <Button onClick={handleAutoPopulate} variant="outline">
            <Wand2 className="w-4 h-4 mr-2" />
            Auto-popular desde Recomendaciones ({altaRecommendations.length})
          </Button>
        )}
      </div>

      {/* New action form */}
      {evaluationId && <NewActionPlanForm evaluationId={evaluationId} onSuccess={() => {}} />}

      {/* View switcher */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Vista del plan de acción">
        {([
          { value: 'tabla', label: 'Tabla', icon: List },
          { value: 'kanban', label: 'Kanban', icon: Columns3 },
          { value: 'gantt', label: 'Gantt', icon: GanttChartSquare },
        ] as const).map((option) => {
          const Icon = option.icon
          const active = view === option.value
          return (
            <Button
              key={option.value}
              size="sm"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              onClick={() => setView(option.value)}
            >
              <Icon className="mr-1.5 h-4 w-4" />
              {option.label}
            </Button>
          )
        })}
      </div>

      {/* Sort controls */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="whitespace-nowrap text-sm font-medium text-muted-foreground">Ordenar por:</span>
        <Button
          size="sm"
          className="whitespace-nowrap"
          variant={sortKey === 'status' ? 'default' : 'outline'}
          onClick={() => handleSort('status')}
        >
          Estado {sortKey === 'status' && (sortAsc ? '↑' : '↓')}
        </Button>
        <Button
          size="sm"
          className="whitespace-nowrap"
          variant={sortKey === 'due_date' ? 'default' : 'outline'}
          onClick={() => handleSort('due_date')}
        >
          Fecha Límite {sortKey === 'due_date' && (sortAsc ? '↑' : '↓')}
        </Button>
      </div>

      {/* Plans */}
      {sortedPlans.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AlertCircle className="w-12 h-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              {evaluationId
                ? 'No hay acciones creadas para esta evaluación.'
                : 'No hay acciones creadas. Selecciona una evaluación para ver sus acciones o crear nuevas.'}
            </p>
            {evaluationId && (
              <p className="text-sm text-muted-foreground mt-2">
                Usa el formulario de arriba para crear tu primera acción.
              </p>
            )}
          </CardContent>
        </Card>
      ) : view === 'kanban' ? (
        <KanbanView
          plans={sortedPlans}
          onStatusChange={(id, status) => handleUpdateField(id, 'status', status)}
          onDelete={handleDelete}
        />
      ) : view === 'gantt' ? (
        <GanttView plans={sortedPlans} />
      ) : (
        <Card>
          <p className="px-2 pb-2 text-xs text-muted-foreground md:hidden">
            Desliza horizontalmente para ver todas las columnas.
          </p>
          <div className="table-scroll-container -mx-2 px-2 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[1180px]">
              <thead>
                <tr className="border-b bg-secondary/50">
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Elemento</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Acción</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Responsable</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Inicio</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Fecha Límite</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Avance</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Evidencia</th>
                  <th className="whitespace-nowrap py-3 px-4 text-left text-sm font-medium text-muted-foreground">Estado</th>
                  <th className="whitespace-nowrap py-3 px-4 text-right text-sm font-medium text-muted-foreground">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {sortedPlans.map((plan) => (
                  <tr key={plan.id} className="border-b hover:bg-secondary/30 transition-colors">
                    <td className="py-3 px-4">
                      <EditableCell
                        value={plan.element}
                        onSave={(value) => handleUpdateField(plan.id, 'element', value)}
                        placeholder="Elemento"
                      />
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <EditableCell
                        value={plan.action}
                        onSave={(value) => handleUpdateField(plan.id, 'action', value)}
                        placeholder="Descripción de la acción"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <EditableCell
                        value={plan.responsible}
                        onSave={(value) => handleUpdateField(plan.id, 'responsible', value)}
                        placeholder="Responsable"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <EditableCell
                        value={plan.start_date || ''}
                        onSave={(value) => handleUpdateField(plan.id, 'start_date', value || null)}
                        type="date"
                        placeholder="Sin inicio"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <EditableCell
                        value={plan.due_date || ''}
                        onSave={(value) => handleUpdateField(plan.id, 'due_date', value || null)}
                        type="date"
                        placeholder="Sin fecha"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <ProgressCell
                        value={plan.progress ?? 0}
                        onSave={(value) => handleUpdateField(plan.id, 'progress', value)}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <EvidenceCell
                        value={plan.evidence_url}
                        onSave={(value) => handleUpdateField(plan.id, 'evidence_url', value)}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <StatusDropdown
                        currentStatus={plan.status}
                        onSelect={(status) => handleUpdateField(plan.id, 'status', status)}
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleDelete(plan.id)}
                        className="inline-flex h-11 w-11 items-center justify-center text-error hover:bg-error/10 rounded transition-colors"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Summary */}
      {sortedPlans.length > 0 && (
        <Card>
          <CardContent className="py-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <span className="text-muted-foreground">
                Total: <span className="font-medium text-foreground">{sortedPlans.length}</span> acciones
              </span>
              <span className="text-muted-foreground">
                Pendientes: <span className="font-medium text-error">
                  {sortedPlans.filter((p) => p.status === 'pendiente').length}
                </span>
              </span>
              <span className="text-muted-foreground">
                En Progreso: <span className="font-medium text-warning">
                  {sortedPlans.filter((p) => p.status === 'en_progreso').length}
                </span>
              </span>
              <span className="text-muted-foreground">
                Completadas: <span className="font-medium text-success">
                  {sortedPlans.filter((p) => p.status === 'completada').length}
                </span>
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Delete confirmation modal */}
      {deleteId && (
        <DeleteConfirmation
          onConfirm={confirmDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}

      {/* Auto-populate confirmation dialog */}
      {autoPopulateCount !== null && (
        <AutoPopulateDialog
          count={autoPopulateCount}
          onConfirm={confirmAutoPopulate}
          onCancel={() => setAutoPopulateCount(null)}
        />
      )}
    </div>
  )
}
