import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useSites,
  useCreateSite,
  useUpdateSite,
  useDeleteSite,
} from '@/hooks/useSites'
import {
  Building2,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  MapPin,
  User,
  Tag,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { Site, SiteInput, SiteStatus } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60'

const STATUS_META: Record<SiteStatus, { label: string; className: string; summaryClass: string }> = {
  activa: {
    label: 'Activa',
    className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
    summaryClass: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
  },
  inactiva: {
    label: 'Inactiva',
    className: 'border-border bg-secondary text-muted-foreground',
    summaryClass: 'border-border bg-secondary text-foreground',
  },
}

interface SiteFormState {
  name: string
  code: string
  address: string
  responsible: string
  status: SiteStatus
}

const DEFAULT_FORM: SiteFormState = {
  name: '',
  code: '',
  address: '',
  responsible: '',
  status: 'activa',
}

function toFormState(site: Site): SiteFormState {
  return {
    name: site.name || '',
    code: site.code || '',
    address: site.address || '',
    responsible: site.responsible || '',
    status: site.status || 'activa',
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
          <p className="mb-2 break-words text-sm text-muted-foreground">
            ¿Eliminar la sede <span className="font-semibold text-foreground">{name}</span>? Esta
            acción no se puede deshacer.
          </p>
          <p className="mb-4 break-words rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
            Se eliminarán las asociaciones de esta sede con evaluaciones y enlaces públicos
            existentes.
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

export function SitesPage() {
  const { data: sites, isLoading } = useSites()
  const createSite = useCreateSite()
  const updateSite = useUpdateSite()
  const deleteSite = useDeleteSite()

  const [statusFilter, setStatusFilter] = useState<'all' | SiteStatus>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Site | null>(null)
  const [form, setForm] = useState<SiteFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null)

  const allSites = sites || []

  const filtered = useMemo(
    () => allSites.filter((site) => statusFilter === 'all' || site.status === statusFilter),
    [allSites, statusFilter]
  )

  const statusCounts = useMemo(() => {
    const counts: Record<SiteStatus, number> = { activa: 0, inactiva: 0 }
    for (const site of allSites) counts[site.status] = (counts[site.status] || 0) + 1
    return counts
  }, [allSites])

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (site: Site) => {
    setEditing(site)
    setForm(toFormState(site))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.name.trim()) {
      toast.error('Por favor completa el nombre de la sede')
      return
    }
    const payload: SiteInput = {
      name: form.name.trim(),
      code: form.code.trim() || null,
      address: form.address.trim() || null,
      responsible: form.responsible.trim() || null,
      status: form.status,
    }
    try {
      if (editing) {
        await updateSite.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createSite.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar la sede')
    }
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteSite.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createSite.isPending || updateSite.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando sedes...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Sedes y Unidades
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Administra las sedes y unidades del establecimiento para asociarlas a evaluaciones y
            enlaces de autoevaluación pública.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nueva sede
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{allSites.length}</p>
        </div>
        {(Object.keys(STATUS_META) as SiteStatus[]).map((status) => (
          <div key={status} className={cn('rounded-[18px] border p-5', STATUS_META[status].summaryClass)}>
            <p className="text-xs font-bold uppercase tracking-[0.1em]">{STATUS_META[status].label}s</p>
            <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
              {statusCounts[status]}
            </p>
          </div>
        ))}
      </div>

      {/* Filter */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[200px] flex-1">
          <label
            htmlFor="site-status-filter"
            className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground"
          >
            Estado
          </label>
          <select
            id="site-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | SiteStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todas las sedes</option>
            {(Object.keys(STATUS_META) as SiteStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'sede' : 'sedes'}
        </div>
      </div>

      {/* List */}
      {allSites.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Building2 className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has registrado sedes. Crea la primera para organizar las evaluaciones por
              unidad.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primera sede
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay sedes con el estado seleccionado.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((site) => {
            const statusMeta = STATUS_META[site.status] || STATUS_META.activa
            return (
              <Card key={site.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-700">
                        <Building2 className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="break-words text-base font-semibold leading-snug text-foreground">
                          {site.name}
                        </h3>
                        {site.code && (
                          <p className="mt-0.5 flex items-center gap-1.5 break-words text-sm text-muted-foreground">
                            <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {site.code}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                        statusMeta.className
                      )}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="space-y-2 text-sm text-muted-foreground">
                    <p className="flex items-start gap-2 break-words">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{site.address || 'Sin dirección registrada'}</span>
                    </p>
                    <p className="flex items-start gap-2 break-words">
                      <User className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{site.responsible || 'Sin responsable asignado'}</span>
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-4">
                    <Button size="sm" variant="outline" onClick={() => openEdit(site)}>
                      <Pencil className="mr-1 h-4 w-4" />
                      Editar
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(site)}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                      title="Eliminar"
                      aria-label={`Eliminar ${site.name}`}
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
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar sede' : 'Nueva sede'}</CardTitle>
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
                <label htmlFor="site-name" className="mb-1 block text-sm font-medium">
                  Nombre *
                </label>
                <Input
                  id="site-name"
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Ej: Sede Principal"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="site-code" className="mb-1 block text-sm font-medium">
                    Código
                  </label>
                  <Input
                    id="site-code"
                    value={form.code}
                    onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
                    placeholder="Ej: SED-01"
                  />
                </div>
                <div>
                  <label htmlFor="site-responsible" className="mb-1 block text-sm font-medium">
                    Responsable
                  </label>
                  <Input
                    id="site-responsible"
                    value={form.responsible}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, responsible: event.target.value }))
                    }
                    placeholder="Persona o área responsable"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="site-address" className="mb-1 block text-sm font-medium">
                  Dirección
                </label>
                <Input
                  id="site-address"
                  value={form.address}
                  onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
                  placeholder="Dirección de la sede"
                />
              </div>

              <div>
                <label htmlFor="site-status" className="mb-1 block text-sm font-medium">
                  Estado
                </label>
                <select
                  id="site-status"
                  value={form.status}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, status: event.target.value as SiteStatus }))
                  }
                  className={SELECT_CLASS}
                >
                  {(Object.keys(STATUS_META) as SiteStatus[]).map((status) => (
                    <option key={status} value={status}>
                      {STATUS_META[status].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear sede'}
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
