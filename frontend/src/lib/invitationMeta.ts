import type { InvitationRole, InvitationStatus } from '@/types'

export interface InvitationRoleOption {
  value: InvitationRole
  label: string
  description: string
}

export const INVITATION_ROLE_OPTIONS: InvitationRoleOption[] = [
  {
    value: 'admin',
    label: 'Administrador',
    description: 'Gestiona el equipo, las invitaciones y la configuración del espacio de trabajo.',
  },
  {
    value: 'editor',
    label: 'Editor',
    description:
      'Crea y modifica evaluaciones, procesos, riesgos, documentos y los demás registros del sistema.',
  },
  {
    value: 'viewer',
    label: 'Solo lectura',
    description: 'Consulta la información del sistema sin modificar registros.',
  },
]

export function invitationRoleLabel(role: InvitationRole | string): string {
  return INVITATION_ROLE_OPTIONS.find((option) => option.value === role)?.label || role
}

export function invitationRoleDescription(role: InvitationRole | string): string {
  return INVITATION_ROLE_OPTIONS.find((option) => option.value === role)?.description || ''
}

export function invitationRoleBadgeClass(role: InvitationRole | string): string {
  if (role === 'admin') return 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]'
  if (role === 'editor') return 'border-primary/20 bg-primary/10 text-primary'
  return 'border-border bg-secondary text-muted-foreground'
}

export interface InvitationStatusDisplay {
  key: 'pendiente' | 'expirada' | 'aceptada' | 'revocada'
  label: string
  className: string
}

export function invitationStatusDisplay(invitation: {
  status: InvitationStatus
  is_expired?: boolean
}): InvitationStatusDisplay {
  if (invitation.status === 'pendiente') {
    if (invitation.is_expired) {
      return {
        key: 'expirada',
        label: 'Expirada',
        className: 'border-warning/25 bg-warning/10 text-warning',
      }
    }
    return {
      key: 'pendiente',
      label: 'Pendiente',
      className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
    }
  }
  if (invitation.status === 'aceptada') {
    return {
      key: 'aceptada',
      label: 'Aceptada',
      className: 'border-primary/20 bg-primary/10 text-primary',
    }
  }
  return {
    key: 'revocada',
    label: 'Revocada',
    className: 'border-error/25 bg-error/10 text-error',
  }
}

export function invitationErrorMessage(error: unknown, fallback: string): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: unknown } | null
    if (first && typeof first.msg === 'string' && first.msg.trim()) return first.msg
  }
  return fallback
}
