import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useProcesses, useCreateProcess, useUpdateProcess, useDeleteProcess } from '@/hooks/useProcesses'
import { useMatrices } from '@/hooks/useApi'
import { Network, Plus, Pencil, Trash2, X, AlertCircle, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { ProcessCategory, ProcessCriticality, ProcessInput, ProcessRecord } from '@/types'

const FALLBACK_PA_ASPECTS = ['PLANEACIÓN', 'ORGANIZACIÓN', 'DIRECCIÓN', 'CONTROL']
const FALLBACK_PO_ASPECTS = ['LOGÍSTICA DE COMPRAS', 'GESTIÓN DE PRODUCCIÓN', 'LOGÍSTICA EXTERNA']

const CRITICALITY_ORDER: Record<ProcessCriticality, number> = { alta: 0, media: 1, baja: 2 }

const CRITICALITY_META: Record<ProcessCriticality, { label: string; className: string }> = {
  alta: { label: 'Criticidad alta', className: 'border-error/25 bg-error/10 text-error' },
  media: { label: 'Criticidad media', className: 'border-warning/25 bg-warning/10 text-warning' },
  baja: { label: 'Criticidad baja', className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800' },
}

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const TEXTAREA_CLASS =
  'min-h-[88px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

function criticalityMeta(value: ProcessCriticality) {
  return CRITICALITY_META[value] || CRITICALITY_META.media
}

interface ProcessFormState {
  name: string
  description: string
  category: ProcessCategory
  aspect: string
  responsible: string
  inputs: string
  outputs: string
  interactions: string
  criticality: ProcessCriticality
}

function toFormState(process: ProcessRecord | null, defaultAspect: string): ProcessFormState {
  if (!process) {
    return {
      name: '',
      description: '',
      category: 'PA',
      aspect: defaultAspect,
      responsible: '',
      inputs: '',
      outputs: '',
      interactions: '',
      criticality: 'media',
    }
  }
  return {
    name: process.name || '',
    description: process.description || '',
    category: process.category || 'PA',
    aspect: process.aspect || defaultAspect,
    responsible: process.responsible || '',
    inputs: process.inputs || '',
    outputs: process.outputs || '',
    interactions: process.interactions || '',
    criticality: process.criticality || 'media',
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 backdrop-blur-sm">
      <Card className="mx-4 w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-error">Confirmar eliminación</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 break-words text-sm text-muted-foreground">
            ¿Eliminar el proceso <span className="font-semibold text-foreground">{name}</span>? Esta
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

export function ProcessesPage() {
  const { data: processes, isLoading } = useProcesses()
  const { data: matrices } = useMatrices()
  const createProcess = useCreateProcess()
  const updateProcess = useUpdateProcess()
  const deleteProcess = useDeleteProcess()

  const paAspects: string[] =
    matrices?.PA && Object.keys(matrices.PA).length > 0 ? Object.keys(matrices.PA) : FALLBACK_PA_ASPECTS
  const poAspects: string[] =
    matrices?.PO && Object.keys(matrices.PO).length > 0 ? Object.keys(matrices.PO) : FALLBACK_PO_ASPECTS

  const [filter, setFilter] = useState<'all' | ProcessCategory>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ProcessRecord | null>(null)
  const [form, setForm] = useState<ProcessFormState>(() => toFormState(null, FALLBACK_PA_ASPECTS[0]))
  const [deleteTarget, setDeleteTarget] = useState<ProcessRecord | null>(null)

  const aspectOptions = form.category === 'PA' ? paAspects : poAspects

  const allProcesses = processes || []

  const filteredProcesses = useMemo(
    () => allProcesses.filter((process) => filter === 'all' || process.category === filter),
    [allProcesses, filter]
  )

  const grouped = useMemo(() => {
    const map = new Map<string, { category: ProcessCategory; aspect: string | null; items: ProcessRecord[] }>()
    for (const process of filteredProcesses) {
      const key = `${process.category}::${process.aspect ?? ''}`
      if (!map.has(key)) map.set(key, { category: process.category, aspect: process.aspect, items: [] })
      map.get(key)!.items.push(process)
    }
    const indexOf = (category: ProcessCategory, aspect: string | null) => {
      const list = category === 'PA' ? paAspects : poAspects
      const index = list.indexOf(aspect ?? '')
      return index === -1 ? 999 : index
    }
    return Array.from(map.values())
      .map((group) => ({
        ...group,
        items: [...group.items].sort(
          (a, b) =>
            (CRITICALITY_ORDER[a.criticality] ?? 9) - (CRITICALITY_ORDER[b.criticality] ?? 9) ||
            a.name.localeCompare(b.name)
        ),
      }))
      .sort(
        (a, b) =>
          (a.category === b.category ? 0 : a.category === 'PA' ? -1 : 1) ||
          indexOf(a.category, a.aspect) - indexOf(b.category, b.aspect) ||
          (a.aspect || '').localeCompare(b.aspect || '')
      )
  }, [filteredProcesses, paAspects, poAspects])

  const openCreate = () => {
    setEditing(null)
    setForm(toFormState(null, paAspects[0] || FALLBACK_PA_ASPECTS[0]))
    setFormOpen(true)
  }

  const openEdit = (process: ProcessRecord) => {
    setEditing(process)
    const defaults = process.category === 'PA' ? paAspects[0] : poAspects[0]
    setForm(toFormState(process, defaults || FALLBACK_PA_ASPECTS[0]))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleCategoryChange = (category: ProcessCategory) => {
    const options = category === 'PA' ? paAspects : poAspects
    setForm((current) => ({
      ...current,
      category,
      aspect: options.includes(current.aspect) ? current.aspect : options[0] || '',
    }))
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.name.trim() || !form.aspect) {
      toast.error('Por favor completa el nombre y el aspecto del proceso')
      return
    }
    const payload: ProcessInput = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      category: form.category,
      aspect: form.aspect,
      responsible: form.responsible.trim() || null,
      inputs: form.inputs.trim() || null,
      outputs: form.outputs.trim() || null,
      interactions: form.interactions.trim() || null,
      criticality: form.criticality,
    }
    try {
      if (editing) {
        await updateProcess.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createProcess.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el proceso')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteProcess.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createProcess.isPending || updateProcess.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando procesos...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Mapa de Procesos
          </h1>
          <p className="mt-1 text-muted-foreground">
            Identifica, agrupa y gestiona los procesos administrativos y operativos del establecimiento.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo proceso
        </Button>
      </div>

      {/* Filters and summary */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por categoría">
          {([
            { value: 'all', label: 'Todos' },
            { value: 'PA', label: 'PA' },
            { value: 'PO', label: 'PO' },
          ] as const).map((option) => (
            <Button
              key={option.value}
              size="sm"
              variant={filter === option.value ? 'default' : 'outline'}
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <span className="text-sm text-muted-foreground">
          {filteredProcesses.length}{' '}
          {filteredProcesses.length === 1 ? 'proceso' : 'procesos'}
          {filter !== 'all' ? ` · ${filter}` : ''}
        </span>
      </div>

      {/* Empty states */}
      {allProcesses.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Network className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado procesos. Documenta tu primer proceso clave para construir el mapa.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer proceso
            </Button>
          </CardContent>
        </Card>
      ) : filteredProcesses.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">
              No hay procesos en la categoría {filter}. Cambia el filtro o crea uno nuevo.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-7">
          {grouped.map((group) => (
            <section key={`${group.category}::${group.aspect ?? ''}`} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide',
                    group.category === 'PA'
                      ? 'bg-colmayor-navy text-white'
                      : 'bg-colmayor-teal-600 text-white'
                  )}
                >
                  {group.category}
                </span>
                <h2 className="min-w-0 break-words text-lg font-semibold tracking-tight text-foreground">
                  {group.aspect || 'Sin aspecto'}
                </h2>
                <span className="text-sm text-muted-foreground">
                  ({group.items.length})
                </span>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {group.items.map((process) => {
                  const meta = criticalityMeta(process.criticality)
                  return (
                    <Card key={process.id} className="mb-0 flex min-w-0 flex-col overflow-hidden">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="break-words text-base font-semibold leading-snug text-foreground">
                            {process.name}
                          </h3>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {process.aspect || 'Sin aspecto'}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                            meta.className
                          )}
                        >
                          {meta.label}
                        </span>
                      </div>

                      {process.responsible && (
                        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
                          <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="break-words">{process.responsible}</span>
                        </p>
                      )}

                      {process.description && (
                        <p className="mt-3 break-words text-sm leading-relaxed text-foreground/85">
                          {process.description}
                        </p>
                      )}

                      {(process.inputs || process.outputs || process.interactions) && (
                        <dl className="mt-4 space-y-2 text-xs leading-relaxed">
                          {process.inputs && (
                            <div className="min-w-0">
                              <dt className="font-bold uppercase tracking-wide text-muted-foreground">Entradas</dt>
                              <dd className="break-words whitespace-pre-line text-foreground/85">{process.inputs}</dd>
                            </div>
                          )}
                          {process.outputs && (
                            <div className="min-w-0">
                              <dt className="font-bold uppercase tracking-wide text-muted-foreground">Salidas</dt>
                              <dd className="break-words whitespace-pre-line text-foreground/85">{process.outputs}</dd>
                            </div>
                          )}
                          {process.interactions && (
                            <div className="min-w-0">
                              <dt className="font-bold uppercase tracking-wide text-muted-foreground">Interacciones</dt>
                              <dd className="break-words whitespace-pre-line text-foreground/85">{process.interactions}</dd>
                            </div>
                          )}
                        </dl>
                      )}

                      <div className="mt-5 flex items-center justify-end gap-2 border-t border-border/70 pt-3">
                        <Button size="sm" variant="outline" onClick={() => openEdit(process)}>
                          <Pencil className="mr-1 h-4 w-4" />
                          Editar
                        </Button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(process)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                          title="Eliminar"
                          aria-label={`Eliminar ${process.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </Card>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Create / edit modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar proceso' : 'Nuevo proceso'}</CardTitle>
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
                <div className="sm:col-span-2">
                  <label htmlFor="process-name" className="mb-1 block text-sm font-medium">
                    Nombre *
                  </label>
                  <Input
                    id="process-name"
                    value={form.name}
                    onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                    placeholder="Ej: Control de producción"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="process-category" className="mb-1 block text-sm font-medium">
                    Categoría *
                  </label>
                  <select
                    id="process-category"
                    value={form.category}
                    onChange={(event) => handleCategoryChange(event.target.value as ProcessCategory)}
                    className={SELECT_CLASS}
                  >
                    <option value="PA">PA · Procesos administrativos</option>
                    <option value="PO">PO · Procesos operativos</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="process-aspect" className="mb-1 block text-sm font-medium">
                    Aspecto *
                  </label>
                  <select
                    id="process-aspect"
                    value={form.aspect}
                    onChange={(event) => setForm((current) => ({ ...current, aspect: event.target.value }))}
                    className={SELECT_CLASS}
                    required
                  >
                    {aspectOptions.map((aspect) => (
                      <option key={aspect} value={aspect}>
                        {aspect}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="process-responsible" className="mb-1 block text-sm font-medium">
                    Responsable
                  </label>
                  <Input
                    id="process-responsible"
                    value={form.responsible}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, responsible: event.target.value }))
                    }
                    placeholder="Área o cargo responsable"
                  />
                </div>
                <div>
                  <label htmlFor="process-criticality" className="mb-1 block text-sm font-medium">
                    Criticidad
                  </label>
                  <select
                    id="process-criticality"
                    value={form.criticality}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        criticality: event.target.value as ProcessCriticality,
                      }))
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="alta">Alta</option>
                    <option value="media">Media</option>
                    <option value="baja">Baja</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="process-description" className="mb-1 block text-sm font-medium">
                  Descripción
                </label>
                <textarea
                  id="process-description"
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                  placeholder="Objetivo y alcance del proceso..."
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="process-inputs" className="mb-1 block text-sm font-medium">
                    Entradas
                  </label>
                  <textarea
                    id="process-inputs"
                    value={form.inputs}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, inputs: event.target.value }))
                    }
                    placeholder="Insumos, documentos o solicitudes"
                    className={TEXTAREA_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="process-outputs" className="mb-1 block text-sm font-medium">
                    Salidas
                  </label>
                  <textarea
                    id="process-outputs"
                    value={form.outputs}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, outputs: event.target.value }))
                    }
                    placeholder="Productos, registros o resultados"
                    className={TEXTAREA_CLASS}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="process-interactions" className="mb-1 block text-sm font-medium">
                  Interacciones
                </label>
                <textarea
                  id="process-interactions"
                  value={form.interactions}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, interactions: event.target.value }))
                  }
                  placeholder="Procesos con los que se relaciona"
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear proceso'}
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
