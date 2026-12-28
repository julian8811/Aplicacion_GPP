import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useInvitations, useCreateInvitation, useRevokeInvitation } from '@/hooks/useInvitations'
import { useAuth } from '@/hooks/useAuth'
import {
  AlertCircle,
  CalendarDays,
  Clock,
  Copy,
  Mail,
  Plus,
  ShieldOff,
  UserPlus,
  X,
} from 'lucide-react'
import { cn, formatShortDate, parseLocalDate } from '@/lib/utils'
import { toast } from '@/lib/toast'
import {
  INVITATION_ROLE_OPTIONS,
  invitationErrorMessage,
  invitationRoleBadgeClass,
  invitationRoleDescription,
  invitationRoleLabel,
  invitationStatusDisplay,
} from '@/lib/invitationMeta'
import type { Invitation, InvitationInput, InvitationRole } from '@/types'

const SELECT_CLASS =
  'h-[52px] w-full rounded-md border border-border bg-white px-4 py-2 text-base text-foreground transition-colors hover:border-colmayor-navy-300 focus-visible:border-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal/60 disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-70'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface InvitationFormState {
  email: string
  role: InvitationRole
  expires_at: string
}

const DEFAULT_FORM: InvitationFormState = {
  email: '',
  role: 'editor',
  expires_at: '',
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

function formatDateOnly(value?: string | null): string {
  if (!value) return '—'
  const date = parseLocalDate(value)
  if (Number.isNaN(date.getTime())) return '—'
  return formatShortDate(date)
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

function RevokeConfirmation({
  email,
  pending,
  onConfirm,
  onCancel,
}: {
  email: string
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revoke-invitation-title"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle id="revoke-invitation-title" className="text-error">
            Confirmar revocación
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-2 break-words text-sm text-muted-foreground">
            ¿Revocar la invitación para{' '}
            <span className="font-semibold text-foreground">{email}</span>?
          </p>
          <p className="mb-4 break-words rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
            El enlace de invitación dejará de ser válido y la persona no podrá aceptarla.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={onConfirm} disabled={pending}>
              {pending ? 'Revocando...' : 'Revocar'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export function InvitationsPage() {
  const { data: invitations, isLoading } = useInvitations()
  const createInvitation = useCreateInvitation()
  const revokeInvitation = useRevokeInvitation()
  const { isGuest } = useAuth()

  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<InvitationFormState>(DEFAULT_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null)

  const allInvitations = invitations || []

  const guestMode = useMemo(() => {
    if (isGuest) return true
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('mode') === 'guest'
  }, [isGuest])

  const summary = useMemo(() => {
    let pending = 0
    let expired = 0
    let accepted = 0
    let revoked = 0
    for (const invitation of allInvitations) {
      if (invitation.status === 'aceptada') accepted += 1
      else if (invitation.status === 'revocada') revoked += 1
      else if (invitation.is_expired) expired += 1
      else pending += 1
    }
    return { pending, expired, accepted, revoked }
  }, [allInvitations])

  const buildAcceptUrl = (token: string) => {
    const base = `${window.location.origin}/accept-invitation/${token}`
    return guestMode ? `${base}?mode=guest` : base
  }

  const openCreate = () => {
    setForm(DEFAULT_FORM)
    setFormError(null)
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setFormError(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmedEmail = form.email.trim().toLowerCase()
    if (!trimmedEmail) {
      setFormError('El correo electrónico es obligatorio')
      toast.error('Por favor completa el correo electrónico')
      return
    }
    if (!EMAIL_RE.test(trimmedEmail)) {
      setFormError('El formato del correo electrónico no es válido')
      toast.error('Ingresa un correo electrónico válido')
      return
    }
    setFormError(null)
    const payload: InvitationInput = {
      email: trimmedEmail,
      role: form.role,
      expires_at: form.expires_at || null,
    }
    try {
      await createInvitation.mutateAsync(payload)
      closeForm()
    } catch (error) {
      const message = invitationErrorMessage(error, 'No se pudo crear la invitación')
      setFormError(message)
      toast.error(message)
    }
  }

  const handleCopy = async (invitation: Invitation) => {
    const url = buildAcceptUrl(invitation.token)
    const copied = await copyToClipboard(url)
    if (copied) {
      toast.success('Enlace de invitación copiado al portapapeles')
    } else {
      toast.error('No se pudo copiar el enlace de invitación')
    }
  }

  const confirmRevoke = async () => {
    if (!revokeTarget) return
    try {
      await revokeInvitation.mutateAsync(revokeTarget.id)
      setRevokeTarget(null)
    } catch (error) {
      const message = invitationErrorMessage(error, 'No se pudo revocar la invitación')
      toast.error(message)
    }
  }

  const selectedRoleDescription = invitationRoleDescription(form.role)

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando invitaciones...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Equipo e Invitaciones
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Invita a personas a tu espacio de trabajo y define su rol. El propietario y los
            administradores gestionan el equipo y las invitaciones; el editor crea y modifica
            registros; el rol de solo lectura consulta la información sin modificar nada.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <UserPlus className="mr-1 h-4 w-4" />
          Nueva invitación
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-[18px] border border-colmayor-teal-200 bg-colmayor-teal-50 p-5 text-colmayor-teal-800">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Pendientes</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.pending}</p>
        </div>
        <div className="rounded-[18px] border border-warning/25 bg-warning/10 p-5 text-warning">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Expiradas</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.expired}</p>
        </div>
        <div className="rounded-[18px] border border-primary/20 bg-primary/10 p-5 text-primary">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Aceptadas</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.accepted}</p>
        </div>
        <div className="rounded-[18px] border border-error/20 bg-[#FDF0EF] p-5 text-error">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Revocadas</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.revoked}</p>
        </div>
      </div>

      {/* Roles reference */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {INVITATION_ROLE_OPTIONS.map((option) => (
          <div
            key={option.value}
            className="rounded-2xl border border-colmayor-navy/[0.07] bg-white p-4 shadow-[0_12px_30px_-24px_rgba(23,33,57,0.28)]"
          >
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                invitationRoleBadgeClass(option.value)
              )}
            >
              {option.label}
            </span>
            <p className="mt-2 break-words text-sm text-muted-foreground">{option.description}</p>
          </div>
        ))}
      </div>

      {/* List */}
      {allInvitations.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <UserPlus className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has enviado invitaciones. Crea la primera para sumar personas a tu equipo.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primera invitación
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {allInvitations.map((invitation) => {
            const statusMeta = invitationStatusDisplay(invitation)
            const acceptUrl = buildAcceptUrl(invitation.token)
            const canRevoke = invitation.status === 'pendiente'
            return (
              <Card key={invitation.id} className="mb-0 min-w-0">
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
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          invitationRoleBadgeClass(invitation.role)
                        )}
                      >
                        {invitationRoleLabel(invitation.role)}
                      </span>
                    </div>
                    <h3 className="mt-2 flex items-start gap-2 break-all text-base font-semibold leading-snug text-foreground">
                      <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{invitation.email}</span>
                    </h3>
                    <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                      <p className="flex items-start gap-1.5 break-words">
                        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {invitation.expires_at
                            ? `${invitation.is_expired ? 'Expiró el' : 'Vence:'} ${formatDateOnly(invitation.expires_at)}`
                            : 'Sin vencimiento'}
                        </span>
                      </p>
                      <p className="flex items-start gap-1.5 break-words">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Creada: {formatDateTime(invitation.created_at)}</span>
                      </p>
                      {invitation.accepted_at && (
                        <p className="flex items-start gap-1.5 break-words">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Aceptada: {formatDateTime(invitation.accepted_at)}</span>
                        </p>
                      )}
                    </div>
                    <p className="mt-3 break-all rounded-lg border border-border/70 bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                      {acceptUrl}
                    </p>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 lg:w-[240px] lg:shrink-0 lg:flex-col lg:items-stretch">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopy(invitation)}
                      title="Copiar enlace de invitación"
                      aria-label={`Copiar enlace de invitación para ${invitation.email}`}
                    >
                      <Copy className="mr-1 h-4 w-4" />
                      Copiar enlace
                    </Button>
                    {canRevoke && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setRevokeTarget(invitation)}
                        title="Revocar invitación"
                        aria-label={`Revocar invitación de ${invitation.email}`}
                      >
                        <ShieldOff className="mr-1 h-4 w-4" />
                        Revocar
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Create modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle>Nueva invitación</CardTitle>
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={handleSubmit}
              className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5"
              noValidate
            >
              <div>
                <label htmlFor="invitation-email" className="mb-1 block text-sm font-medium">
                  Correo electrónico *
                </label>
                <Input
                  id="invitation-email"
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                  placeholder="persona@ejemplo.co"
                  autoComplete="email"
                  required
                />
              </div>

              <div>
                <label htmlFor="invitation-role" className="mb-1 block text-sm font-medium">
                  Rol
                </label>
                <select
                  id="invitation-role"
                  value={form.role}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, role: event.target.value as InvitationRole }))
                  }
                  className={SELECT_CLASS}
                >
                  {INVITATION_ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {selectedRoleDescription && (
                  <p className="mt-1 text-xs text-muted-foreground">{selectedRoleDescription}</p>
                )}
              </div>

              <div>
                <label htmlFor="invitation-expires" className="mb-1 block text-sm font-medium">
                  Fecha de expiración (opcional)
                </label>
                <Input
                  id="invitation-expires"
                  type="date"
                  value={form.expires_at}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, expires_at: event.target.value }))
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Déjala vacía si la invitación no debe expirar.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-error/25 bg-error/10 px-4 py-3 text-sm font-medium text-error"
                >
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={createInvitation.isPending}>
                  {createInvitation.isPending ? 'Creando...' : 'Enviar invitación'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {revokeTarget && (
        <RevokeConfirmation
          email={revokeTarget.email}
          pending={revokeInvitation.isPending}
          onConfirm={confirmRevoke}
          onCancel={() => setRevokeTarget(null)}
        />
      )}

      {allInvitations.length > 0 && summary.pending + summary.expired === 0 && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          No hay invitaciones pendientes por aceptar.
        </p>
      )}
    </div>
  )
}
