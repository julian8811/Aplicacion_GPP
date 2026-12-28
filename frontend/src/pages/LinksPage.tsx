import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useLinks,
  useCreateLink,
  useUpdateLink,
  useDeleteLink,
  useRegenerateLink,
} from '@/hooks/useLinks'
import { useSites } from '@/hooks/useSites'
import { useAuth } from '@/hooks/useAuth'
import {
  Share2,
  Plus,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  Copy,
  ExternalLink,
  RefreshCw,
  CalendarDays,
  Building2,
  Inbox,
} from 'lucide-react'
import { cn, formatShortDate, toLocalDateString } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { PublicLink, PublicLinkInput, PublicLinkStatus } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60 disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-70'

const STATUS_META: Record<PublicLinkStatus, { label: string; className: string }> = {
  activa: {
    label: 'Activa',
    className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
  },
  revocada: {
    label: 'Revocada',
    className: 'border-error/25 bg-error/10 text-error',
  },
}

const LINK_ANCHOR_CLASS =
  'inline-flex h-11 items-center justify-center rounded-md border border-border bg-white px-4 text-sm font-medium text-foreground transition-all duration-200 hover:border-colmayor-teal-300 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px'

interface LinkFormState {
  label: string
  site_id: string
  expires_at: string
  status: PublicLinkStatus
}

const DEFAULT_FORM: LinkFormState = {
  label: '',
  site_id: '',
  expires_at: '',
  status: 'activa',
}

function toFormState(link: PublicLink): LinkFormState {
  return {
    label: link.label || '',
    site_id: link.site_id || '',
    expires_at: link.expires_at || '',
    status: link.status || 'activa',
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to a temporary textarea below.
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

function DeleteConfirmation({
  label,
  onConfirm,
  onCancel,
}: {
  label: string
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
            ¿Eliminar el enlace{' '}
            <span className="font-semibold text-foreground">{label}</span>? Esta acción no se puede
            deshacer.
          </p>
          <p className="mb-4 break-words rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
            Las evaluaciones asociadas conservarán sus resultados, pero perderán el vínculo con
            este enlace público.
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

export function LinksPage() {
  const { data: links, isLoading } = useLinks()
  const { data: sites } = useSites()
  const { isGuest } = useAuth()
  const createLink = useCreateLink()
  const updateLink = useUpdateLink()
  const deleteLink = useDeleteLink()
  const regenerateLink = useRegenerateLink()

  const [statusFilter, setStatusFilter] = useState<'all' | PublicLinkStatus>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<PublicLink | null>(null)
  const [form, setForm] = useState<LinkFormState>(DEFAULT_FORM)
  const [deleteTarget, setDeleteTarget] = useState<PublicLink | null>(null)

  const allLinks = links || []
  const allSites = sites || []

  const guestMode = useMemo(() => {
    if (isGuest) return true
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('mode') === 'guest'
  }, [isGuest])

  const siteNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const site of allSites) map.set(site.id, site.name)
    return map
  }, [allSites])

  const filtered = useMemo(
    () => allLinks.filter((link) => statusFilter === 'all' || link.status === statusFilter),
    [allLinks, statusFilter]
  )

  const summary = useMemo(() => {
    let active = 0
    let revoked = 0
    let submissions = 0
    for (const link of allLinks) {
      if (link.status === 'activa') active += 1
      else if (link.status === 'revocada') revoked += 1
      submissions += Number(link.submissions_count || 0)
    }
    return { active, revoked, submissions }
  }, [allLinks])

  const buildPublicUrl = (token: string) => {
    const base = `${window.location.origin}/self-assessment/${token}`
    return guestMode ? `${base}?mode=guest` : base
  }

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setFormOpen(true)
  }

  const openEdit = (link: PublicLink) => {
    setEditing(link)
    setForm(toFormState(link))
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.label.trim()) {
      toast.error('Por favor completa el nombre del enlace')
      return
    }
    const payload: PublicLinkInput = {
      label: form.label.trim(),
      site_id: form.site_id || null,
      expires_at: form.expires_at || null,
      status: form.status,
    }
    try {
      if (editing) {
        await updateLink.mutateAsync({ id: editing.id, ...payload })
      } else {
        await createLink.mutateAsync(payload)
      }
      closeForm()
    } catch {
      toast.error('No se pudo guardar el enlace')
    }
  }

  const handleCopy = async (link: PublicLink) => {
    const url = buildPublicUrl(link.token)
    const copied = await copyToClipboard(url)
    if (copied) {
      toast.success('URL pública copiada al portapapeles')
    } else {
      toast.error('No se pudo copiar la URL pública')
    }
  }

  const handleRegenerate = (link: PublicLink) => {
    regenerateLink.mutate(link.id)
  }

  const confirmDelete = () => {
    if (deleteTarget) {
      deleteLink.mutate(deleteTarget.id)
      setDeleteTarget(null)
    }
  }

  const isSaving = createLink.isPending || updateLink.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando enlaces...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Autoevaluación Pública
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Comparte enlaces públicos para que la comunidad evalúe el establecimiento sin necesidad
            de iniciar sesión.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo enlace
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[18px] border border-colmayor-teal-200 bg-colmayor-teal-50 p-5 text-colmayor-teal-800">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Enlaces activos</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.active}</p>
        </div>
        <div className="rounded-[18px] border border-error/20 bg-[#FDF0EF] p-5 text-error">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Enlaces revocados</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.revoked}</p>
        </div>
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Envíos recibidos
          </p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
            {summary.submissions}
          </p>
        </div>
      </div>

      {/* Filter */}
      <div className="flex flex-wrap items-end gap-4 rounded-[20px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
        <div className="min-w-[200px] flex-1">
          <label
            htmlFor="link-status-filter"
            className="mb-1 block text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground"
          >
            Estado
          </label>
          <select
            id="link-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | PublicLinkStatus)}
            className={SELECT_CLASS}
          >
            <option value="all">Todos los enlaces</option>
            {(Object.keys(STATUS_META) as PublicLinkStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-2 text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'enlace' : 'enlaces'}
        </div>
      </div>

      {/* List */}
      {allLinks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Share2 className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has creado enlaces de autoevaluación pública. Crea el primero para compartirlo
              con tu comunidad.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer enlace
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No hay enlaces con el estado seleccionado.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((link) => {
            const statusMeta = STATUS_META[link.status] || STATUS_META.activa
            const siteName = link.site_id ? siteNameById.get(link.site_id) : null
            const publicUrl = buildPublicUrl(link.token)
            const expired =
              Boolean(link.expires_at) && (link.expires_at as string) < toLocalDateString()
            const submissions = Number(link.submissions_count || 0)
            return (
              <Card key={link.id} className="mb-0 min-w-0">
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
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
                        {submissions} {submissions === 1 ? 'envío' : 'envíos'}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {link.label}
                    </h3>
                    <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                      <p className="flex items-start gap-1.5 break-words">
                        <Building2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{siteName || 'Sin sede'}</span>
                      </p>
                      <p className="flex items-start gap-1.5 break-words">
                        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {link.expires_at
                            ? `${expired ? 'Vencido el' : 'Vence:'} ${formatShortDate(link.expires_at)}`
                            : 'Sin vencimiento'}
                        </span>
                      </p>
                    </div>
                    <p className="mt-3 break-all rounded-lg border border-border/70 bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                      {publicUrl}
                    </p>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 lg:w-[260px] lg:shrink-0 lg:flex-col lg:items-stretch">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopy(link)}
                        title="Copiar URL pública"
                        aria-label={`Copiar URL pública de ${link.label}`}
                        className="flex-1"
                      >
                        <Copy className="mr-1 h-4 w-4" />
                        Copiar
                      </Button>
                      <a
                        href={publicUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Abrir URL pública"
                        aria-label={`Abrir URL pública de ${link.label}`}
                        className={cn(LINK_ANCHOR_CLASS, 'flex-1')}
                      >
                        <ExternalLink className="mr-1 h-4 w-4" />
                        Abrir
                      </a>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRegenerate(link)}
                        disabled={regenerateLink.isPending}
                        title="Regenerar token"
                        aria-label={`Regenerar token de ${link.label}`}
                        className="flex-1"
                      >
                        <RefreshCw className="mr-1 h-4 w-4" />
                        Regenerar
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEdit(link)} className="flex-1">
                        <Pencil className="mr-1 h-4 w-4" />
                        Editar
                      </Button>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(link)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                        title="Eliminar"
                        aria-label={`Eliminar ${link.label}`}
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
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>{editing ? 'Editar enlace' : 'Nuevo enlace'}</CardTitle>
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
                <label htmlFor="link-label" className="mb-1 block text-sm font-medium">
                  Nombre *
                </label>
                <Input
                  id="link-label"
                  value={form.label}
                  onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
                  placeholder="Ej: Autoevaluación Comunidad"
                  required
                />
              </div>

              <div>
                <label htmlFor="link-site" className="mb-1 block text-sm font-medium">
                  Sede
                </label>
                <select
                  id="link-site"
                  value={form.site_id}
                  onChange={(event) => setForm((current) => ({ ...current, site_id: event.target.value }))}
                  className={SELECT_CLASS}
                >
                  <option value="">Sin sede</option>
                  {allSites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="link-expires" className="mb-1 block text-sm font-medium">
                    Fecha de vencimiento
                  </label>
                  <Input
                    id="link-expires"
                    type="date"
                    value={form.expires_at}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, expires_at: event.target.value }))
                    }
                  />
                </div>
                <div>
                  <label htmlFor="link-status" className="mb-1 block text-sm font-medium">
                    Estado
                  </label>
                  <select
                    id="link-status"
                    value={form.status}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        status: event.target.value as PublicLinkStatus,
                      }))
                    }
                    className={SELECT_CLASS}
                  >
                    {(Object.keys(STATUS_META) as PublicLinkStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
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
                  {isSaving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear enlace'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          label={deleteTarget.label}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
