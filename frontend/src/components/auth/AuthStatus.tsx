import { Link } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { useAuthStore } from '@/stores/authStore'
import { LogOut, User } from 'lucide-react'

export function AuthStatus() {
  const { user, logout, isGuest } = useAuth()

  if (isGuest) {
    return (
      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-1.5 rounded-full border border-colmayor-yellow-200 bg-colmayor-yellow-50 px-2.5 py-1 text-xs font-semibold text-colmayor-yellow-800 sm:inline-flex">
          <User className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Modo invitado</span>
        </span>
        <Link
          to="/login"
          onClick={() => useAuthStore.getState().reset()}
          className="inline-flex h-10 items-center whitespace-nowrap rounded-full border border-border bg-white px-3.5 text-xs font-semibold text-colmayor-navy transition-colors hover:border-colmayor-teal-300 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-white"
        >
          Iniciar sesión
        </Link>
      </div>
    )
  }

  if (!user) {
    return null
  }

  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <div className="hidden min-w-0 text-right sm:block">
        <p className="max-w-[180px] truncate text-sm font-medium text-foreground">{user.email}</p>
      </div>
      <button
        onClick={() => logout()}
        aria-label="Cerrar sesión"
        title="Cerrar sesión"
        className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-colmayor-navy-50 hover:text-colmayor-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-white"
      >
        <LogOut className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  )
}
