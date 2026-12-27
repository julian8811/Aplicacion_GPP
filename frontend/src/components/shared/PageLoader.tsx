import { cn } from '@/lib/utils'

interface PageLoaderProps {
  fullscreen?: boolean
  label?: string
  className?: string
}

export function PageLoader({ fullscreen = false, label = 'Cargando...', className }: PageLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex w-full flex-col items-center justify-center gap-4 bg-background px-4 text-center',
        fullscreen ? 'min-h-[100dvh]' : 'min-h-[55vh] py-16',
        className
      )}
    >
      <div className="relative flex h-16 w-16 items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-spin rounded-full border-2 border-colmayor-navy/10 border-t-colmayor-teal"
        />
        <img
          src="/brand/escudo-colmayor.png"
          alt="I.U. Colegio Mayor de Antioquia"
          className="h-9 w-auto"
        />
      </div>
      <div>
        <p className="text-sm font-semibold tracking-tight text-colmayor-navy">GPP · Gestión Por Procesos</p>
        <p className="mt-1 text-xs text-muted-foreground">{label}</p>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  )
}
