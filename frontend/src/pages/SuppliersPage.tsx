import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useSuppliers,
  useCreateSupplier,
  useUpdateSupplier,
  useDeleteSupplier,
} from '@/hooks/useSuppliers'
import {
  Truck,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  CalendarDays,
  User,
  Star,
  Trophy,
} from 'lucide-react'
import { cn, formatShortDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { SupplierInput, SupplierRecord, SupplierStatus } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const STATUS_META: Record<SupplierStatus, { label: string; className: string; summaryClass: string }> = {
  homologado: { label: 'Homologado', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800', summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
  en_evaluacion: { label: 'En evaluación', className: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]', summaryClass: 'border-colmayor-yellow-200 bg-colmayor-yellow-50 text-[#8A5A06]' },
  rechazado: { label: 'Rechazado', className: 'border-error/25 bg-error/10 text-error', summaryClass: 'border-error/20 bg-[#FDF0EF] text-error' },
  suspendido: { label: 'Suspendido', className: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]', summaryClass: 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]' },
}

const SCORE_FIELDS: Array<{ key: 'quality_score' | 'delivery_score' | 'price_score' | 'compliance_score'; label: string }> = [
  { key: 'quality_score', label: 'Calidad' },
  { key: 'delivery_score', label: 'Entrega' },
  { key: 'price_score', label: 'Precio' },
  { key: 'compliance_score', label: 'Cumplimiento' },
]

// Supplier averages use ROUND_HALF_UP to 1 decimal, mirroring the backend.
function roundHalfUp1(value: number): number {
  if (!Number.isFinite(value)) return value
  return Math.floor(value * 10 + 0.5) / 10
}

interface SupplierFormState {
  name: string
  category: string
  contact: string
  quality_score: string
  delivery_score: string
  price_score: string
  compliance_score: string
  status: SupplierStatus
  evaluation_date: string
  next_evaluation_date: string
  observations: string
}

const DEFAULT_FORM: SupplierFormState = {
  name: '',
  category: '',
  contact: '',
  quality_score: '3',
  delivery_score: '3',
  price_score: '3',
  compliance_score: '3',
  status: 'en_evaluacion',
  evaluation_date: '',
  next_evaluation_date: '',
  observations: '',
}

function toFormState(supplier: SupplierRecord): SupplierFormState {
  return {
    name: supplier.name || '',
    category: supplier.category || '',
    contact: supplier.contact || '',
    quality_score: String(supplier.quality_score ?? 3),
    delivery_score: String(supplier.delivery_score ?? 3),
    price_score: String(supplier.price_score ?? 3),
    compliance_score: String(supplier.compliance_score ?? 3),
    status: supplier.status || 'en_evaluacion',
    evaluation_date: supplier.evaluation_date || '',
    next_evaluation_date: supplier.next_evaluation_date || '',
    observations: supplier.observations || '',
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
            ¿Eliminar el proveedor <span className="font-semibold text-foreground">{name}</span>? Esta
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

export function SuppliersPage() {
  const { data: suppliers, isLoading } = useSuppliers()
  const createSupplier = useCreateSupplier()
  const updateSupplier = useUpdateSupplier()
  const deleteSupplier = useDeleteSupplier()

  const [statusFilter, setStatusFilter] = useState<'all' | SupplierStatus>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<SupplierRecord | null>(null)
  const [form, setForm] = useState<SupplierFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<SupplierRecord | null>(null)

  const allSuppliers = suppliers || []

  const filtered = useMemo(
    () => allSuppliers.filter((supplier) => statusFilter === 'all' || supplier.status === statusFilter),
    [allSuppliers, statusFilter]
  )

  const ranked = useMemo(
    () =>
      [...filtered].sort(
        (a, b) =>
          Number(b.performance_pct || 0) - Number(a.performance_pct || 0) ||
          a.name.localeCompare(b.name)
      ),
    [filtered]
  )

  const statusCounts = useMemo(() => {
    const counts: Record<SupplierStatus, number> = {
      homologado: 0,
      en_evaluacion: 0,
      rechazado: 0,
      suspendido: 0,
    }
    for (const supplier of allSuppliers) counts[supplier.status] = (counts[supplier.status] || 0) + 1
    return counts
  }, [allSuppliers])

  const previewOverall = roundHalfUp1(
    (Number(form.quality_score) +
      Number(form.delivery_score) +
      Number(form.price_score) +
      Number(form.compliance_score)) /
      4
  )
  const previewPerformance = roundHalfUp1(previewOverall * 20)

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (supplier: SupplierRecord) => {
    setEditing(supplier)
    setForm(toFormState(supplier))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.name.trim()) {
      toast.error('Por favor completa el nombre del proveedor')
      return
    }
    const payload: SupplierInput = {
      name: form.name.trim(),
      category: form.category.trim() || null,
      contact: form.contact.trim() || null,
      quality_score: Number(form.quality_score),
      delivery_score: Number(form.delivery_score),
      price_score: Number(form.price_score),
      compliance_score: Number(form.compliance_score),
      status: form.status,
      evaluation_date: form.evaluation_date || null,
      next_evaluation_date: form.next_evaluation_date || null,
      observations: form.observations.trim() || null,
    }
    try {
      if (editing) {
        await updateSupplier.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createSupplier.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el proveedor')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteSupplier.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createSupplier.isPending || updateSupplier.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando proveedores...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Proveedores
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Evalúa y homologa los proveedores del establecimiento con criterios de calidad, entrega, precio y cumplimiento.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo proveedor
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{allSuppliers.length}</p>
        </div>
        {(Object.keys(STATUS_META) as SupplierStatus[]).map((status) => (
          <div key={status} className={cn('rounded-[18px] border p-5', STATUS_META[status].summaryClass)}>
            <p className="text-xs font-bold uppercase tracking-[0.1em]">{STATUS_META[status].label}</p>
            <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{statusCounts[status]}</p>
          </div>
        ))}
      </div>

      {/* Filter */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="supplier-status-filter" className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Estado
          </label>
          <select
            id="supplier-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | SupplierStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los estados</option>
            {(Object.keys(STATUS_META) as SupplierStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {ranked.length} {ranked.length === 1 ? 'proveedor' : 'proveedores'} · ordenados por desempeño
        </div>
      </div>

      {/* List */}
      {allSuppliers.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Truck className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado proveedores. Crea el primero para iniciar su evaluación.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer proveedor
            </Button>
          </CardContent>
        </Card>
      ) : ranked.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay proveedores con el estado seleccionado.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {ranked.map((supplier, index) => {
            const statusMeta = STATUS_META[supplier.status] || STATUS_META.en_evaluacion
            const pct = Math.max(0, Math.min(100, Math.round(Number(supplier.performance_pct || 0))))
            return (
              <Card key={supplier.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-full bg-colmayor-navy px-2.5 text-sm font-bold text-white">
                        {index === 0 && ranked.length > 1 ? (
                          <Trophy className="h-4 w-4 text-colmayor-yellow-300" aria-hidden="true" />
                        ) : null}
                        #{index + 1}
                      </span>
                      <div className="min-w-0">
                        <h3 className="break-words text-base font-semibold leading-snug text-foreground">
                          {supplier.name}
                        </h3>
                        {supplier.category && (
                          <p className="text-xs text-muted-foreground">{supplier.category}</p>
                        )}
                      </div>
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                    </div>

                    {supplier.contact && (
                      <p className="mt-3 flex items-start gap-1.5 text-sm text-muted-foreground">
                        <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="break-words">{supplier.contact}</span>
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {SCORE_FIELDS.map((field) => (
                        <div
                          key={field.key}
                          className="rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] px-3 py-2"
                        >
                          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                            {field.label}
                          </p>
                          <p className="mt-1 flex items-center gap-1 text-lg font-bold leading-none">
                            {supplier[field.key]}
                            <span className="text-xs font-medium text-muted-foreground">/5</span>
                            <Star className="h-3.5 w-3.5 text-colmayor-yellow-500" aria-hidden="true" />
                          </p>
                        </div>
                      ))}
                    </div>

                    {supplier.observations && (
                      <p className="mt-3 break-words text-sm leading-relaxed text-foreground/85">
                        {supplier.observations}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-muted-foreground">
                      <p className="flex items-center gap-1.5">
                        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Evaluación: {supplier.evaluation_date ? formatShortDate(supplier.evaluation_date) : '—'}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Próxima: {supplier.next_evaluation_date ? formatShortDate(supplier.next_evaluation_date) : '—'}
                      </p>
                    </div>
                  </div>

                  <div className="flex w-full flex-col gap-3 lg:w-[260px] lg:shrink-0">
                    <div className="rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                          Puntuación general
                        </span>
                        <span className="text-lg font-bold leading-none">
                          {Number(supplier.overall_score).toFixed(1)}
                        </span>
                      </div>
                      <div className="mt-3 flex items-baseline justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                          Desempeño
                        </span>
                        <span className="text-sm font-bold leading-none text-colmayor-teal-700">
                          {Number(supplier.performance_pct).toFixed(1)}%
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-colmayor-navy/[0.08]">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            pct >= 75
                              ? 'bg-colmayor-teal'
                              : pct >= 50
                                ? 'bg-colmayor-orange'
                                : 'bg-error'
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => openEdit(supplier)} className="flex-1">
                        <Pencil className="mr-1 h-4 w-4" />
                        Editar
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(supplier)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                        title="Eliminar"
                        aria-label={`Eliminar ${supplier.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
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
              <CardTitle>{editing ? 'Editar proveedor' : 'Nuevo proveedor'}</CardTitle>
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
                <label htmlFor="supplier-name" className="mb-1 block text-sm font-medium">
                  Nombre *
                </label>
                <Input
                  id="supplier-name"
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Ej: Distribuidora La Cosecha S.A.S."
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="supplier-category" className="mb-1 block text-sm font-medium">
                    Categoría
                  </label>
                  <Input
                    id="supplier-category"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                    placeholder="Ej: Materias primas"
                  />
                </div>
                <div>
                  <label htmlFor="supplier-contact" className="mb-1 block text-sm font-medium">
                    Contacto
                  </label>
                  <Input
                    id="supplier-contact"
                    value={form.contact}
                    onChange={(event) => setForm((current) => ({ ...current, contact: event.target.value }))}
                    placeholder="Correo o teléfono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {SCORE_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={`supplier-${field.key}`} className="mb-1 block text-sm font-medium">
                      {field.label} *
                    </label>
                    <select
                      id={`supplier-${field.key}`}
                      value={form[field.key]}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, [field.key]: event.target.value }))
                      }
                      className={SELECT_CLASS}
                    >
                      {[1, 2, 3, 4, 5].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-colmayor-navy/[0.06] bg-[#F8FAF9] px-4 py-3 text-sm">
                <span className="font-semibold">Vista previa:</span> puntuación general{' '}
                <span className="font-bold">{previewOverall.toFixed(1)}</span> · desempeño{' '}
                <span className="font-bold">{previewPerformance.toFixed(1)}%</span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="supplier-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="supplier-status"
                    value={form.status}
                    onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as SupplierStatus }))}
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(STATUS_META) as SupplierStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="supplier-evaluation-date" className="mb-1 block text-sm font-medium">
                    Fecha de evaluación
                  </label>
                  <Input
                    id="supplier-evaluation-date"
                    type="date"
                    value={form.evaluation_date}
                    onChange={(event) => setForm((current) => ({ ...current, evaluation_date: event.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="supplier-next-date" className="mb-1 block text-sm font-medium">
                    Próxima evaluación
                  </label>
                  <Input
                    id="supplier-next-date"
                    type="date"
                    value={form.next_evaluation_date}
                    onChange={(event) => setForm((current) => ({ ...current, next_evaluation_date: event.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="supplier-observations" className="mb-1 block text-sm font-medium">
                  Observaciones
                </label>
                <textarea
                  id="supplier-observations"
                  value={form.observations}
                  onChange={(event) => setForm((current) => ({ ...current, observations: event.target.value }))}
                  placeholder="Notas sobre el desempeño del proveedor..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear proveedor'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          name={deleteTarget.name}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
