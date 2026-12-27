import { cn } from '@/lib/utils'

export function LoadingSpinner({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Cargando"
      className={cn(
        "h-6 w-6 animate-spin rounded-full border-2 border-colmayor-navy/15 border-t-colmayor-teal",
        className
      )}
    />
  )
}
