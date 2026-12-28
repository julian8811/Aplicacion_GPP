import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { usePublicLink, useSubmitPublicLink } from '@/hooks/useLinks'
import { PageLoader } from '@/components/shared/PageLoader'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  Send,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PublicSubmitResult } from '@/types'

const SCALE_LABELS = [
  'No cumple',
  'Cumple mínimamente',
  'Cumple poco',
  'Cumple parcialmente',
  'Cumple mayormente',
  'Cumple totalmente',
]

function formatPct(value: number): string {
  const rounded = Math.round(Number(value) * 10) / 10
  if (!Number.isFinite(rounded)) return '0%'
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`
}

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
            GPP · Autoevaluación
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

export function PublicSelfAssessmentPage() {
  const { token } = useParams<{ token: string }>()
  const { data: info, isLoading, isError } = usePublicLink(token)
  const submitLink = useSubmitPublicLink(token)

  const [scores, setScores] = useState<Record<string, number>>({})
  const [respondentName, setRespondentName] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [result, setResult] = useState<PublicSubmitResult | null>(null)

  const aspects = useMemo(() => info?.aspects || [], [info])
  const answeredCount = useMemo(
    () => aspects.filter((item) => typeof scores[item.aspect] === 'number').length,
    [aspects, scores]
  )
  const allAnswered = aspects.length > 0 && answeredCount === aspects.length

  const handleScore = (aspect: string, value: number) => {
    setScores((current) => ({ ...current, [aspect]: value }))
    if (validationError) setValidationError(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(null)
    if (!allAnswered) {
      setValidationError('Responde todas las afirmaciones antes de enviar tu autoevaluación.')
      return
    }
    setValidationError(null)
    const trimmedName = respondentName.trim()
    try {
      const response = await submitLink.mutateAsync({
        scores,
        ...(trimmedName ? { respondent_name: trimmedName } : {}),
      })
      setResult(response)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error: any) {
      const detail = error?.response?.data?.detail
      setSubmitError(
        typeof detail === 'string'
          ? detail
          : 'No se pudo enviar la autoevaluación. Intenta nuevamente.'
      )
    }
  }

  if (isLoading) {
    return <PageLoader fullscreen label="Cargando autoevaluación..." />
  }

  if (isError || !info) {
    return (
      <PublicShell>
        <Card className="mx-auto max-w-xl">
          <CardContent className="flex flex-col items-center py-10 text-center">
            <AlertCircle className="mb-4 h-12 w-12 text-error" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Enlace no disponible
            </h1>
            <p className="mt-2 max-w-md break-words text-muted-foreground">
              Este enlace de autoevaluación no es válido, fue revocado o ha expirado. Solicita un
              nuevo enlace al establecimiento.
            </p>
          </CardContent>
        </Card>
      </PublicShell>
    )
  }

  if (result) {
    return (
      <PublicShell>
        <Card className="mx-auto">
          <CardContent className="py-8 text-center sm:py-10">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-colmayor-teal-50 text-colmayor-teal-700">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-[26px] font-bold leading-tight tracking-tight text-foreground sm:text-[32px]">
              ¡Gracias por tu colaboración!
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-muted-foreground">
              Tu autoevaluación fue registrada correctamente para{' '}
              <span className="font-semibold text-foreground">{info.label}</span>.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-3 text-left sm:grid-cols-3">
              <div className="rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  Cumplimiento general
                </p>
                <p className="mt-2 text-3xl font-bold leading-none tracking-[-0.04em]">
                  {formatPct(result.general_pct)}
                </p>
              </div>
              <div className="rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  PA %
                </p>
                <p className="mt-2 text-3xl font-bold leading-none tracking-[-0.04em]">
                  {formatPct(result.pa_pct)}
                </p>
              </div>
              <div className="rounded-xl border border-colmayor-navy/[0.07] bg-[#F8FAF9] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  PO %
                </p>
                <p className="mt-2 text-3xl font-bold leading-none tracking-[-0.04em]">
                  {formatPct(result.po_pct)}
                </p>
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-colmayor-teal-200 bg-colmayor-teal-50 p-4 text-colmayor-teal-800">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em]">Nivel de madurez</p>
              <p className="mt-1 text-xl font-bold leading-tight">
                {result.maturity_code} · {result.maturity_label}
              </p>
            </div>

            <p className="mt-6 text-sm text-muted-foreground">
              Ya puedes cerrar esta ventana.
            </p>
          </CardContent>
        </Card>
      </PublicShell>
    )
  }

  return (
    <PublicShell>
      <div className="space-y-6">
        <div>
          <h1 className="break-words text-[28px] font-bold leading-tight tracking-tight text-foreground sm:text-[34px]">
            {info.label}
          </h1>
          <div className="mt-2 space-y-1 text-muted-foreground">
            {info.establishment_name && (
              <p className="flex items-start gap-2 break-words">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{info.establishment_name}</span>
              </p>
            )}
            {info.site_name && (
              <p className="flex items-start gap-2 break-words">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{info.site_name}</span>
              </p>
            )}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Valora cada afirmación de 0 a 5 según el nivel de cumplimiento que consideras tiene el
            establecimiento. Todas las afirmaciones son obligatorias.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <Card className="mb-0">
            <CardContent>
              <label htmlFor="public-respondent-name" className="mb-1 block text-sm font-medium">
                Nombre (opcional)
              </label>
              <Input
                id="public-respondent-name"
                value={respondentName}
                onChange={(event) => setRespondentName(event.target.value)}
                placeholder="Tu nombre"
                maxLength={120}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Puedes responder de forma anónima.
              </p>
            </CardContent>
          </Card>

          <div className="rounded-lg border border-border bg-white px-4 py-3 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">Escala:</span> 0 = No cumple · 3 =
            Cumple parcialmente · 5 = Cumple totalmente
          </div>

          <div className="space-y-4">
            {aspects.map((item, index) => {
              const selected = scores[item.aspect]
              const statementId = `statement-${index}`
              return (
                <Card key={item.aspect} className="mb-0 min-w-0">
                  <CardContent>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide',
                          item.category === 'PA'
                            ? 'border-primary/20 bg-primary/10 text-primary'
                            : 'border-colmayor-orange-200 bg-colmayor-orange-50 text-[#9A540E]'
                        )}
                      >
                        {item.category}
                      </span>
                      <span className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
                        {item.aspect}
                      </span>
                    </div>
                    <p
                      id={statementId}
                      className="break-words text-base font-semibold leading-snug text-foreground"
                    >
                      {item.question}
                    </p>
                    <fieldset aria-labelledby={statementId} className="mt-4">
                      <legend className="sr-only">
                        Valoración para {item.aspect}: {item.question}
                      </legend>
                      <div className="grid grid-cols-6 gap-2">
                        {[0, 1, 2, 3, 4, 5].map((value) => {
                          const isSelected = selected === value
                          return (
                            <label
                              key={value}
                              className={cn(
                                'relative flex min-h-[44px] cursor-pointer items-center justify-center rounded-md border text-base font-bold transition-colors focus-within:ring-2 focus-within:ring-colmayor-teal focus-within:ring-offset-2',
                                isSelected
                                  ? 'border-colmayor-teal bg-colmayor-teal text-white shadow-sm'
                                  : 'border-border bg-white text-foreground hover:border-colmayor-teal-300 hover:bg-secondary'
                              )}
                            >
                              <input
                                type="radio"
                                name={`score-${index}`}
                                value={value}
                                checked={isSelected}
                                onChange={() => handleScore(item.aspect, value)}
                                className="sr-only"
                              />
                              <span aria-hidden="true">{value}</span>
                              <span className="sr-only">
                                {value} - {SCALE_LABELS[value]}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </fieldset>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {validationError && (
            <div
              role="alert"
              className="rounded-lg border border-error/25 bg-error/10 px-4 py-3 text-sm font-medium text-error"
            >
              {validationError}
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-error/25 bg-error/10 px-4 py-3 text-sm font-medium text-error"
            >
              {submitError}
            </div>
          )}

          <Card className="mb-0">
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {answeredCount} de {aspects.length} afirmaciones respondidas
                </span>
              </p>
              <Button type="submit" disabled={submitLink.isPending} className="w-full sm:w-auto">
                <Send className="mr-2 h-4 w-4" />
                {submitLink.isPending ? 'Enviando...' : 'Enviar autoevaluación'}
              </Button>
            </CardContent>
          </Card>
        </form>
      </div>
    </PublicShell>
  )
}
