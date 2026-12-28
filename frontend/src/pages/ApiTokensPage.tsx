import { useMemo, useState, type FormEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useApiTokens, useCreateApiToken, useRevokeApiToken } from '@/hooks/useApiTokens'
import { KeyRound, Plus, X, Copy, ShieldOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/toast'
import type { ApiToken, ApiTokenCreated } from '@/types'

const STATUS_META: Record<'active' | 'revoked', { label: string; className: string }> = {
  active: {
    label: 'Activo',
    className: 'border-colmayor-teal-200 bg-colmayor-teal-50 text-colmayor-teal-800',
  },
  revoked: {
    label: 'Revocado',
    className: 'border-error/25 bg-error/10 text-error',
  },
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
      aria-labelledby="revoke-token-title"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle id="revoke-token-title" className="text-error">
            Confirmar revocación
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-2 break-words text-sm text-muted-foreground">
            ¿Revocar el token <span className="font-semibold text-foreground">{name}</span>? Esta
            acción no se puede deshacer.
          </p>
          <p className="mb-4 break-words rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
            Los clientes que usen este token dejarán de autenticarse en la API.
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

export function ApiTokensPage() {
  const { data: tokens, isLoading } = useApiTokens()
  const createToken = useCreateApiToken()
  const revokeToken = useRevokeApiToken()

  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [createdToken, setCreatedToken] = useState<ApiTokenCreated | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ApiToken | null>(null)

  const allTokens = tokens || []

  const summary = useMemo(() => {
    let active = 0
    let revoked = 0
    for (const token of allTokens) {
      if (token.is_active) active += 1
      else revoked += 1
    }
    return { active, revoked }
  }, [allTokens])

  const openCreate = () => {
    setName('')
    setCreatedToken(null)
    setFormOpen(true)
  }

  const closeModal = () => {
    setFormOpen(false)
    setName('')
    setCreatedToken(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      toast.error('Por favor completa el nombre del token')
      return
    }
    try {
      const result = await createToken.mutateAsync({ name: trimmed })
      setCreatedToken(result)
      setName('')
    } catch {
      toast.error('No se pudo crear el token')
    }
  }

  const handleCopyToken = async () => {
    if (!createdToken) return
    const copied = await copyToClipboard(createdToken.token)
    if (copied) {
      toast.success('Token copiado al portapapeles')
    } else {
      toast.error('No se pudo copiar el token')
    }
  }

  const confirmRevoke = async () => {
    if (!revokeTarget) return
    try {
      await revokeToken.mutateAsync(revokeTarget.id)
      setRevokeTarget(null)
    } catch {
      toast.error('No se pudo revocar el token')
    }
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Cargando tokens...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground md:text-[36px]">
            Tokens de API
          </h1>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            Crea tokens personales para autenticar integraciones y automatizaciones mediante la API
            de GPP. El valor del token solo se muestra una vez al crearlo.
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="mr-1 h-4 w-4" />
          Nuevo token
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-[18px] border border-colmayor-teal-200 bg-colmayor-teal-50 p-5 text-colmayor-teal-800">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Tokens activos</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">{summary.active}</p>
        </div>
        <div className="rounded-[18px] border border-error/20 bg-[#FDF0EF] p-5 text-error">
          <p className="text-xs font-bold uppercase tracking-[0.1em]">Tokens revocados</p>
          <p className="mt-2 text-4xl font-bold leading-none tracking-[-0.04em]">
            {summary.revoked}
          </p>
        </div>
      </div>

      {/* List */}
      {allTokens.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <KeyRound className="mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              Aún no has creado tokens de API. Crea el primero para integrar GPP con otros
              sistemas.
            </p>
            <Button onClick={openCreate} className="mt-4">
              <Plus className="mr-1 h-4 w-4" />
              Crear primer token
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {allTokens.map((token) => {
            const meta = token.is_active ? STATUS_META.active : STATUS_META.revoked
            return (
              <Card key={token.id} className="mb-0 min-w-0">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          meta.className
                        )}
                      >
                        {meta.label}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                        {token.token_prefix}…
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-base font-semibold leading-snug text-foreground">
                      {token.name}
                    </h3>
                    <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                      <p className="break-words">
                        <span className="font-medium text-foreground">Creado:</span>{' '}
                        {formatDateTime(token.created_at)}
                      </p>
                      <p className="break-words">
                        <span className="font-medium text-foreground">Último uso:</span>{' '}
                        {token.last_used_at ? formatDateTime(token.last_used_at) : 'Nunca usado'}
                      </p>
                      {token.revoked_at && (
                        <p className="break-words">
                          <span className="font-medium text-foreground">Revocado:</span>{' '}
                          {formatDateTime(token.revoked_at)}
                        </p>
                      )}
                    </div>
                  </div>

                  {token.is_active && (
                    <div className="flex shrink-0 justify-end lg:items-start">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRevokeTarget(token)}
                        className="text-error hover:border-error/40"
                        aria-label={`Revocar ${token.name}`}
                      >
                        <ShieldOff className="mr-1 h-4 w-4" />
                        Revocar
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Create modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-colmayor-navy-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="token-modal-title"
        >
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-lg border border-colmayor-navy/[0.07] bg-white shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
              <CardTitle id="token-modal-title">
                {createdToken ? 'Token creado' : 'Nuevo token'}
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

            {createdToken ? (
              <div className="max-h-[calc(100dvh-10rem)] space-y-4 overflow-y-auto px-6 py-5">
                <p className="break-words text-sm text-muted-foreground">
                  El token <span className="font-semibold text-foreground">{createdToken.name}</span>{' '}
                  se creó correctamente.
                </p>
                <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
                  <p className="mb-2 text-sm font-semibold text-warning">
                    Copia este token ahora. No se mostrará de nuevo.
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      readOnly
                      value={createdToken.token}
                      aria-label="Token de API"
                      className="min-w-0 flex-1 bg-white font-mono text-sm"
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleCopyToken}
                      className="shrink-0"
                    >
                      <Copy className="mr-1 h-4 w-4" />
                      Copiar token
                    </Button>
                  </div>
                  <p className="mt-2 break-words text-xs text-muted-foreground">
                    Prefijo: <span className="font-mono">{createdToken.token_prefix}…</span>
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
                  <label htmlFor="api-token-name" className="mb-1 block text-sm font-medium">
                    Nombre *
                  </label>
                  <Input
                    id="api-token-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Ej: Integración con ERP"
                    required
                    autoFocus
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Usa un nombre descriptivo para recordar dónde se utiliza este token.
                  </p>
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={closeModal}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={createToken.isPending}>
                    {createToken.isPending ? 'Creando...' : 'Crear token'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {revokeTarget && (
        <RevokeConfirmation
          name={revokeTarget.name}
          pending={revokeToken.isPending}
          onConfirm={confirmRevoke}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </div>
  )
}
