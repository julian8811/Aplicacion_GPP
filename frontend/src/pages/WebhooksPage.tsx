import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useWebhooks,
  useCreateWebhook,
  useUpdateWebhook,
  useDeleteWebhook,
  useTestWebhook,
  useWebhookDeliveries,
} from '@/hooks/useWebhooks'
import {
  Webhook as WebhookIcon,
  Plus,
  Pencil,
  Trash2,
  X,
  Copy,
  Send,
  ListChecks,
  CircleAlert,
  CircleCheck,
  CircleX,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'
import {
  SUPPORTED_WEBHOOK_EVENTS,
  type Webhook,
  type WebhookDelivery,
  type WebhookEvent,
  type WebhookInput,
} from '@/types'

const EVENT_LABELS: Record<WebhookEvent, string> = {
  'evaluation.created': 'Evaluación creada',
  'action_plan.created': 'Plan de acción creado',
  'action_plan.updated': 'Plan de acción actualizado',
  'nonconformity.created': 'No conformidad creada',
  'nonconformity.updated': 'No conformidad actualizada',
  'document.approved': 'Documento aprobado',
}

function eventLabel(event: string): string {
  return EVENT_LABELS[event as WebhookEvent] || event
}

function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !!parsed.hostname
  } catch {
    return false
  }
}

function maskSecret(secret: string): string {
  if (!secret) return '—'
  const suffix = secret.slice(-4)
  return `whsec_••••••••••••${suffix}`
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

interface WebhookFormState {
  name: string
  url: string
  events: WebhookEvent[]
  active: boolean
}

const DEFAULT_FORM: WebhookFormState = {
  name: '',
  url: '',
  events: [],
  active: true,
}

function toFormState(webhook: Webhook): WebhookFormState {
  return {
    name: webhook.name || '',
    url: webhook.url || '',
    events: (webhook.events || []).filter((event): event is WebhookEvent =>
      (SUPPORTED_WEBHOOK_EVENTS as readonly string[]).includes(event)
    ),
    active: Boolean(webhook.active),
  }
}

function DeleteConfirmation({
  name,
  pending,
  onConfirm,
  onCancel,
}: {
  name: string
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-webhook-title"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle id="delete-webhook-title" className="text-error">
            Confirmar eliminación
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-2 break-words text-sm text-muted-foreground">
            ¿Eliminar el webhook <span className="font-semibold text-foreground">{name}</span>? Esta
            acción no se puede deshacer.
          </p>
          <p className="mb-4 break-words rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
            También se eliminarán las entregas registradas de este webhook.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={onConfirm} disabled={pending}>
              {pending ? 'Eliminando...' : 'Eliminar'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function DeliveryRow({ delivery }: { delivery: WebhookDelivery }) {
  return (
    <div className="rounded-lg border border-border/70 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-all font-mono text-xs font-semibold text-foreground">
            {delivery.event}
          </p>
          <p className="text-xs text-muted-foreground">{eventLabel(delivery.event)}</p>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
            delivery.success
              ? 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800'
              : 'border-error/25 bg-error/10 text-error'
          )}
        >
          {delivery.success ? (
            <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <CircleX className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {delivery.success ? 'Exitosa' : 'Fallida'}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          Estado:{' '}
          <span className="font-medium text-foreground">
            {delivery.status_code !== null && delivery.status_code !== undefined
              ? `HTTP ${delivery.status_code}`
              : 'Sin respuesta'}
          </span>
        </span>
        <span>{formatDateTime(delivery.created_at)}</span>
      </div>
      {delivery.error && (
        <p className="mt-2 break-words rounded-md border border-error/20 bg-error/5 px-2.5 py-1.5 text-xs text-error">
          {delivery.error}
        </p>
      )}
    </div>
  )
}

export function WebhooksPage() {
  const { data: webhooks, isLoading } = useWebhooks()
  const createWebhook = useCreateWebhook()
  const updateWebhook = useUpdateWebhook()
  const deleteWebhook = useDeleteWebhook()
  const testWebhook = useTestWebhook()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Webhook | null>(null)
  const [form, setForm] = useState<WebhookFormState>(DEFAULT_FORM)
  const [createdWebhook, setCreatedWebhook] = useState<Webhook | null>(null)
  const [deliveriesTarget, setDeliveriesTarget] = useState<Webhook | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Webhook | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)

  const {
    data: deliveries,
    isLoading: deliveriesLoading,
    isError: deliveriesError,
  } = useWebhookDeliveries(deliveriesTarget?.id ?? null)

  const allWebhooks = webhooks || []

  const summary = useMemo(() => {
    let active = 0
    let inactive = 0
    for (const webhook of allWebhooks) {
      if (webhook.active) active += 1
      else inactive += 1
    }
    return { active, inactive, total: allWebhooks.length }
  }, [allWebhooks])

  const openCreate = () => {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setCreatedWebhook(null)
    setFormOpen(true)
  }

  const openEdit = (webhook: Webhook) => {
    setEditing(webhook)
    setForm(toFormState(webhook))
    setCreatedWebhook(null)
    setFormOpen(true)
  }

  const closeModal = () => {
    setFormOpen(false)
    setEditing(null)
    setCreatedWebhook(null)
    setForm(DEFAULT_FORM)
  }

  const toggleEvent = (event: WebhookEvent) => {
    setForm((current) => {
      const next = new Set(current.events)
      if (next.has(event)) next.delete(event)
      else next.add(event)
      return {
        ...current,
        events: SUPPORTED_WEBHOOK_EVENTS.filter((item) => next.has(item)),
      }
    })
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const name = form.name.trim()
    const url = form.url.trim()
    if (!name) {
      toast.error('Por favor completa el nombre del webhook')
      return
    }
    if (!isValidHttpUrl(url)) {
      toast.error('La URL debe ser http o https válida')
      return
    }
    if (form.events.length === 0) {
      toast.error('Selecciona al menos un evento')
      return
    }
    const payload: WebhookInput = {
      name,
      url,
      events: form.events,
      active: form.active,
    }
    try {
      if (editing) {
        await updateWebhook.mutateAsync({ id: editing.id, ...payload })
        closeModal()
      } else {
        const created = await createWebhook.mutateAsync(payload)
        setCreatedWebhook(created)
      }
    } catch {
      toast.error('No se pudo guardar el webhook')
    }
  }

  const handleCopySecret = async (secret: string) => {
    const copied = await copyToClipboard(secret)
    if (copied) {
      toast.success('Secreto copiado al portapapeles')
    } else {
      toast.error('No se pudo copiar el secreto')
    }
  }

  const handleTest = async (webhook: Webhook) => {
    setTestingId(webhook.id)
    try {
      const delivery = await testWebhook.mutateAsync(webhook.id)
      if (delivery.success) {
        toast.success('Webhook de prueba entregado correctamente')
      } else {
        toast.error(
          `La prueba del webhook falló${delivery.error ? `: ${delivery.error}` : ''}`
        )
      }
    } catch {
      toast.error('No se pudo probar el webhook')
    } finally {
      setTestingId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteWebhook.mutateAsync(deleteTarget.id)
      setDeleteTarget(null)
      if (deliveriesTarget?.id === deleteTarget.id) setDeliveriesTarget(null)
    } catch {
      toast.error('No se pudo eliminar el webhook')
    }
  }

  const isSaving = createWebhook.isPending || updateWebhook.isPending

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando webhooks...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Webhooks
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Recibe notificaciones HTTP firmadas cuando ocurren eventos de evaluación, planes de
            acción, no conformidades y documentos.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo webhook
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[18px] border border-colmayor-teal-200 bg-colmayor-teal-50 p-5 text-colmayor-teal-800">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Webhooks activos</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.active}</p>
        </div>
        <div className="rounded-[18px] border border-border bg-secondary p-5 text-foreground">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
            Webhooks inactivos
          </p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
            {summary.inactive}
          </p>
        </div>
        <div className="rounded-[18px] border border-colmayor-navy/[0.07] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Total</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.total}</p>
        </div>
      </div>

      {/* List */}
      {allWebhooks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <WebhookIcon className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has creado webhooks. Crea el primero para recibir eventos de GPP en tus
              sistemas.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer webhook
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {allWebhooks.map((webhook) => {
            const eventList = Array.isArray(webhook.events) ? webhook.events : []
            const deliveriesCount = Number(webhook.deliveries_count || 0)
            const isTesting = testingId === webhook.id
            return (
              <Card key={webhook.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                            webhook.active
                              ? 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800'
                              : 'border-border bg-secondary text-muted-foreground'
                          )}
                        >
                          {webhook.active ? 'Activo' : 'Inactivo'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                          <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                          {deliveriesCount} {deliveriesCount === 1 ? 'entrega' : 'entregas'}
                        </span>
                      </div>
                      <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                        {webhook.name}
                      </h3>
                      <p className="mt-1 break-all text-sm text-muted-foreground">{webhook.url}</p>
                    </div>
                  </div>

                  {eventList.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {eventList.map((event) => (
                        <span
                          key={event}
                          title={eventLabel(event)}
                          className="inline-flex max-w-full items-center rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground"
                        >
                          <span className="break-all">{event}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/50 px-3 py-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        Secreto
                      </span>
                      <code className="break-all font-mono text-xs text-foreground">
                        {maskSecret(webhook.secret)}
                      </code>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopySecret(webhook.secret)}
                      aria-label={`Copiar secreto de ${webhook.name}`}
                      className="shrink-0"
                    >
                      <Copy className="mr-1 h-4 w-4" />
                      Copiar secreto
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleTest(webhook)}
                      disabled={isTesting}
                      aria-label={`Probar ${webhook.name}`}
                    >
                      <Send className="mr-1 h-4 w-4" />
                      {isTesting ? 'Probando...' : 'Probar'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeliveriesTarget(webhook)}
                      aria-label={`Ver entregas de ${webhook.name}`}
                    >
                      <ListChecks className="mr-1 h-4 w-4" />
                      Ver entregas
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(webhook)}
                      aria-label={`Editar ${webhook.name}`}
                    >
                      <Pencil className="mr-1 h-4 w-4" />
                      Editar
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(webhook)}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-error transition-colors hover:bg-error/10"
                      title="Eliminar"
                      aria-label={`Eliminar ${webhook.name}`}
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

      {/* Create / edit modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="webhook-modal-title"
        >
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle id="webhook-modal-title">
                {createdWebhook ? 'Webhook creado' : editing ? 'Editar webhook' : 'Nuevo webhook'}
              </CardTitle>
              <button
                type="button"
                onClick={closeModal}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {createdWebhook ? (
              <div className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
                <p className="break-words text-sm text-muted-foreground">
                  El webhook{' '}
                  <span className="font-semibold text-foreground">{createdWebhook.name}</span> se
                  creó correctamente.
                </p>
                <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
                  <p className="mb-2 text-sm font-semibold text-warning">
                    Secreto de firma generado
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      readOnly
                      value={createdWebhook.secret}
                      aria-label="Secreto del webhook"
                      className="min-w-0 flex-1 bg-white font-mono text-sm"
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleCopySecret(createdWebhook.secret)}
                      className="shrink-0"
                    >
                      <Copy className="mr-1 h-4 w-4" />
                      Copiar secreto
                    </Button>
                  </div>
                  <p className="mt-2 break-words text-xs text-muted-foreground">
                    Usa este secreto para verificar la firma HMAC-SHA256 de cada entrega.
                  </p>
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button type="button" onClick={closeModal}>
                    Entendido
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5"
              >
                <div>
                  <label htmlFor="webhook-name" className="mb-1 block text-sm font-medium">
                    Nombre *
                  </label>
                  <Input
                    id="webhook-name"
                    value={form.name}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, name: event.target.value }))
                    }
                    placeholder="Ej: Integración con ERP"
                    required
                    autoFocus
                  />
                </div>

                <div>
                  <label htmlFor="webhook-url" className="mb-1 block text-sm font-medium">
                    URL de destino *
                  </label>
                  <Input
                    id="webhook-url"
                    type="url"
                    inputMode="url"
                    value={form.url}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, url: event.target.value }))
                    }
                    placeholder="https://ejemplo.co/webhooks/gpp"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Debe ser una URL http o https válida con dominio.
                  </p>
                </div>

                <fieldset>
                  <legend className="mb-1 block text-sm font-medium">Eventos *</legend>
                  <p className="text-xs text-muted-foreground">
                    Selecciona al menos un evento para recibir notificaciones.
                  </p>
                  <div className="mt-2 space-y-2">
                    {SUPPORTED_WEBHOOK_EVENTS.map((event) => {
                      const checked = form.events.includes(event)
                      return (
                        <label
                          key={event}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                            checked
                              ? 'border-colmayor-teal-300 bg-colmayor-teal-50/60'
                              : 'border-border bg-white hover:border-colmayor-teal-200'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEvent(event)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-colmayor-teal"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-foreground">
                              {EVENT_LABELS[event]}
                            </span>
                            <span className="block break-all font-mono text-xs text-muted-foreground">
                              {event}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="webhook-active" className="flex cursor-pointer items-start gap-3">
                    <input
                      id="webhook-active"
                      type="checkbox"
                      checked={form.active}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, active: event.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 accent-colmayor-teal"
                    />
                    <span>
                      <span className="block text-sm font-medium text-foreground">
                        Webhook activo
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Si está inactivo no se enviarán entregas automáticas, pero puedes probarlo
                        manualmente.
                      </span>
                    </span>
                  </label>
                </div>

                {editing && (
                  <div className="rounded-lg border border-border/70 bg-secondary/50 p-3">
                    <label
                      htmlFor="webhook-secret-readonly"
                      className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted-foreground"
                    >
                      Secreto de firma
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        id="webhook-secret-readonly"
                        readOnly
                        value={editing.secret}
                        className="min-w-0 flex-1 bg-white font-mono text-sm"
                        onFocus={(event) => event.currentTarget.select()}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleCopySecret(editing.secret)}
                        className="shrink-0"
                      >
                        <Copy className="mr-1 h-4 w-4" />
                        Copiar secreto
                      </Button>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      El secreto se conserva al editar el webhook.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={closeModal}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isSaving}>
                    {isSaving
                      ? 'Guardando...'
                      : editing
                        ? 'Guardar cambios'
                        : 'Crear webhook'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Deliveries modal */}
      {deliveriesTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deliveries-modal-title"
        >
          <div className="my-auto w-full max-w-2xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <div className="min-w-0">
                <CardTitle id="deliveries-modal-title">Entregas del webhook</CardTitle>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {deliveriesTarget.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeliveriesTarget(null)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[calc(100dvh-10rem)] space-y-3 overflow-y-auto px-6 py-5">
              {deliveriesLoading ? (
                <p className="py-6 text-center text-muted-foreground">Cargando entregas...</p>
              ) : deliveriesError ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <CircleAlert className="mb-3 h-10 w-10 text-error" />
                  <p className="text-sm text-error">No se pudieron cargar las entregas.</p>
                </div>
              ) : !deliveries || deliveries.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <ListChecks className="mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">Sin entregas registradas</p>
                </div>
              ) : (
                deliveries.map((delivery) => (
                  <DeliveryRow key={delivery.id} delivery={delivery} />
                ))
              )}
            </div>
            <div className="flex justify-end border-t border-border/70 px-6 py-3">
              <Button variant="outline" onClick={() => setDeliveriesTarget(null)}>
                Cerrar
              </Button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          name={deleteTarget.name}
          pending={deleteWebhook.isPending}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
