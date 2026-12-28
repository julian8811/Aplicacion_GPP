import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { useAcceptInvitation, usePublicInvitation } from '@/hooks/useInvitations'
import { useAuth } from '@/hooks/useAuth'
import { PageLoader } from '@/components/shared/PageLoader'
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react'
import { cn, formatShortDate, parseLocalDate } from '@/lib/utils'
import {
  invitationErrorMessage,
  invitationRoleBadgeClass,
  invitationRoleLabel,
  invitationStatusDisplay,
} from '@/lib/invitationMeta'
import type { InvitationRole, PublicInvitationInfo } from '@/types'

function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-colmayor-navy/[0.07] bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <img
            src="/brand/logo-colmayor-horizontal.png"
            alt="I.U. Colegio Mayor de Antioquia"
            className="h-9 w-auto"
          />
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            GPP · Invitación
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      <footer className="mx-auto w-full max-w-3xl px-4 pb-8 text-center text-xs leading-relaxed text-muted-foreground sm:px-6">
        Vigilada por el Ministerio de Educación Nacional · I.U. Colegio Mayor de Antioquia
      </footer>
    </div>
  )
}

function formatExpiry(value?: string | null, expired = false): string {
  if (!value) return 'Sin vencimiento'
  const parsed = parseLocalDate(value)
  if (Number.isNaN(parsed.getTime())) return 'Sin vencimiento'
  return `${expired ? 'Expiró el' : 'Vence:'} ${formatShortDate(value)}`
}

function InvitationDetails({ info }: { info: PublicInvitationInfo }) {
  const expired = info.status === 'pendiente' && !info.valid
  const statusMeta = invitationStatusDisplay({ status: info.status, is_expired: expired })
  return (
    <Card className="mb-0 min-w-0">
      <CardContent className="space-y-4">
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
              invitationRoleBadgeClass(info.role)
            )}
          >
            {invitationRoleLabel(info.role)}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm text-muted-foreground sm:grid-cols-2">
          <p className="flex items-start gap-1.5 break-all">
            <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="text-foreground">{info.email}</span>
          </p>
          <p className="flex items-start gap-1.5 break-words">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Rol: <span className="font-semibold text-foreground">{invitationRoleLabel(info.role)}</span>
            </span>
          </p>
          <p className="flex items-start gap-1.5 break-words">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formatExpiry(info.expires_at, expired)}</span>
          </p>
          <p className="flex items-start gap-1.5 break-words">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Estado: <span className="font-semibold text-foreground">{statusMeta.label}</span>
            </span>
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

function InvalidInvitationMessage({ info }: { info: PublicInvitationInfo }) {
  let title = 'Invitación no válida'
  let message = 'Esta invitación ya no está disponible. Solicita una nueva invitación.'
  if (info.status === 'revocada') {
    title = 'Invitación revocada'
    message = 'Esta invitación fue revocada por el administrador y ya no puede aceptarse.'
  } else if (info.status === 'aceptada') {
    title = 'Invitación ya aceptada'
    message = 'Esta invitación ya fue aceptada. Si necesitas acceso, solicita una nueva invitación.'
  } else if (info.status === 'pendiente' && !info.valid) {
    title = 'Invitación expirada'
    message = 'Esta invitación ha expirado. Solicita una nueva invitación al administrador.'
  }
  return (
    <Card className="mx-auto max-w-xl">
      <CardContent className="flex flex-col items-center py-10 text-center">
        <AlertCircle className="mb-4 h-12 w-12 text-error" aria-hidden="true" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="mt-2 max-w-md break-words text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  )
}

export function AcceptInvitationPage() {
  const { token } = useParams<{ token: string }>()
  const { data: info, isLoading, isError } = usePublicInvitation(token)
  const acceptInvitation = useAcceptInvitation(token)
  const { user, isLoading: authLoading, isGuest } = useAuth()

  const [acceptedRole, setAcceptedRole] = useState<InvitationRole | null>(null)
  const [acceptError, setAcceptError] = useState<string | null>(null)

  const guestMode = useMemo(() => {
    if (isGuest) return true
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('mode') === 'guest'
  }, [isGuest])

  const authenticated = guestMode || Boolean(user)

  if (isLoading || (!guestMode && authLoading && !user)) {
    return <PageLoader fullscreen label="Cargando invitación..." />
  }

  if (isError || !info) {
    return (
      <PublicShell>
        <Card className="mx-auto max-w-xl">
          <CardContent className="flex flex-col items-center py-10 text-center">
            <AlertCircle className="mb-4 h-12 w-12 text-error" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Invitación no encontrada
            </h1>
            <p className="mt-2 max-w-md break-words text-muted-foreground">
              Este enlace de invitación no existe o no es válido. Verifica el enlace o solicita una
              nueva invitación.
            </p>
          </CardContent>
        </Card>
      </PublicShell>
    )
  }

  if (acceptedRole) {
    return (
      <PublicShell>
        <Card className="mx-auto max-w-xl">
          <CardContent className="flex flex-col items-center py-10 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-colmayor-teal-50 text-colmayor-teal-700">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-tight text-foreground sm:text-[32px]">
              Invitación aceptada
            </h1>
            <p className="mt-2 break-words text-muted-foreground">
              {`Rol actualizado a ${acceptedRole}`}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Tu cuenta ahora tiene el rol de {invitationRoleLabel(acceptedRole)}.
            </p>
            <Link
              to={guestMode ? '/dashboard?mode=guest' : '/dashboard'}
              className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-colmayor-teal-600 px-5 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:bg-colmayor-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px"
            >
              Ir al dashboard
            </Link>
          </CardContent>
        </Card>
      </PublicShell>
    )
  }

  if (!info.valid) {
    return (
      <PublicShell>
        <div className="mx-auto max-w-xl space-y-4">
          <InvalidInvitationMessage info={info} />
          <InvitationDetails info={info} />
        </div>
      </PublicShell>
    )
  }

  const handleAccept = async () => {
    setAcceptError(null)
    try {
      const response = await acceptInvitation.mutateAsync()
      setAcceptedRole(response.role)
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status
      if (status === 409) {
        setAcceptError(
          'No se puede aceptar: el rol de propietario (owner) no puede reemplazarse con una invitación.'
        )
      } else {
        setAcceptError(invitationErrorMessage(error, 'No se pudo aceptar la invitación'))
      }
    }
  }

  return (
    <PublicShell>
      <div className="mx-auto max-w-xl space-y-5">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-colmayor-teal-50 text-colmayor-teal-700">
            <UserPlus className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-3 break-words text-[26px] font-bold leading-tight tracking-tight text-foreground sm:text-[32px]">
            Invitación a GPP
          </h1>
          <p className="mt-2 break-words text-muted-foreground">
            Te invitaron a unirte al espacio de trabajo con el rol de{' '}
            <span className="font-semibold text-foreground">{invitationRoleLabel(info.role)}</span>.
          </p>
        </div>

        <InvitationDetails info={info} />

        {!authenticated ? (
          <Card className="mb-0 min-w-0">
            <CardContent className="space-y-4 text-center">
              <p className="break-words text-base font-medium text-foreground">
                {`Inicia sesión con ${info.email} para aceptar`}
              </p>
              <Link
                to="/login"
                className="inline-flex h-12 w-full items-center justify-center rounded-md bg-colmayor-teal-600 px-5 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:bg-colmayor-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px sm:w-auto"
              >
                Iniciar sesión
              </Link>
            </CardContent>
          </Card>
        ) : (
          <Card className="mb-0 min-w-0">
            <CardContent className="space-y-4">
              {acceptError && (
                <div
                  role="alert"
                  className="rounded-lg border border-error/25 bg-error/10 px-4 py-3 text-sm font-medium text-error"
                >
                  {acceptError}
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                Al aceptar, tu cuenta actualizará su rol a{' '}
                <span className="font-semibold text-foreground">{invitationRoleLabel(info.role)}</span>.
              </p>
              <Button
                size="lg"
                variant="brand"
                onClick={handleAccept}
                disabled={acceptInvitation.isPending || !token}
                className="w-full sm:w-auto"
              >
                {acceptInvitation.isPending ? 'Aceptando...' : 'Aceptar invitación'}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </PublicShell>
  )
}
