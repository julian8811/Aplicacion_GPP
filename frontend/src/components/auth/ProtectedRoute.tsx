import { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { PageLoader } from '@/components/shared/PageLoader'

interface ProtectedRouteProps {
  children: ReactNode
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { user, isLoading, isGuest } = useAuth()
  const location = useLocation()

  // Check for guest mode from URL
  const urlParams = new URLSearchParams(location.search)
  const isGuestMode = urlParams.get('mode') === 'guest'

  if (isLoading) {
    return <PageLoader fullscreen label="Verificando sesión..." />
  }

  // Allow guest mode bypass
  if (isGuestMode || isGuest) {
    return <>{children}</>
  }

  // Require authentication
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}
