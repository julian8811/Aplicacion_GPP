import { Suspense } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { useUIStore } from '@/stores/uiStore'
import { Sidebar } from './Sidebar'
import { BottomNav } from './BottomNav'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { AuthStatus } from '@/components/auth/AuthStatus'
import { useAuth } from '@/hooks/useAuth'
import { useActionPlanStats } from '@/hooks/useActionPlanStats'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { PageLoader } from '@/components/shared/PageLoader'
import { cn } from '@/lib/utils'

interface SidebarAdminLink {
  to: string
  icon: string
  label: string
}

export function AppShell() {
  const { sidebarCollapsed } = useUIStore()
  const isMobile = useMediaQuery('(max-width: 768px)')
  const { isGuest, user } = useAuth()
  const { data: stats } = useActionPlanStats()

  const overdueCount = stats?.overdue || 0

  // Fetch user profile to check admin role
  const { data: profile } = useQuery({
    queryKey: ['profile'],
    queryFn: async () => {
      const response = await api.get('/profiles/me')
      return response.data
    },
    enabled: !isGuest && !!user,
  })

  const isAdmin = profile?.role === 'admin'

  const adminLinks: SidebarAdminLink[] = [
    { to: '/admin/export', label: 'Exportar', icon: 'FileDown' },
  ]

  return (
    <div className="min-h-[100dvh] bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-colmayor-navy focus:shadow-lift focus:outline-none focus:ring-2 focus:ring-colmayor-teal"
      >
        Saltar al contenido
      </a>

      {/* Top bar */}
      <header
        className={cn(
          'fixed right-0 top-0 z-30 flex h-[76px] items-center justify-between gap-3 border-b border-colmayor-navy/[0.07] bg-white/86 px-4 backdrop-blur transition-all duration-300 supports-[backdrop-filter]:bg-white/86 lg:px-[44px]',
          isMobile ? 'left-0' : sidebarCollapsed ? 'left-[76px]' : 'left-[272px]'
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {isMobile ? (
            <Link
              to="/dashboard"
              className="flex h-11 min-w-0 items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal"
              aria-label="GPP · Inicio"
            >
              <img
                src="/brand/logo-colmayor-horizontal.png"
                alt="I.U. Colegio Mayor de Antioquia"
                className="h-9 w-auto"
              />
              <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
              <span className="hidden text-[15px] font-bold tracking-tight text-colmayor-navy sm:block">GPP</span>
            </Link>
          ) : sidebarCollapsed ? (
            <div className="flex items-center gap-2">
              <img
                src="/brand/escudo-colmayor.png"
                alt="I.U. Colegio Mayor de Antioquia"
                className="h-9 w-auto"
              />
              <span className="text-sm font-bold tracking-tight text-colmayor-navy">GPP</span>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Panel de gestión
              </span>
            </div>
          )}
        </div>
        <AuthStatus />
      </header>

      {!isMobile && (
        <Sidebar
          collapsed={sidebarCollapsed}
          overdueCount={overdueCount}
          adminLinks={isAdmin ? adminLinks : []}
        />
      )}

      <main
        id="main-content"
        className={cn(
          'flex min-h-[100dvh] flex-col pt-[76px] transition-all duration-300',
          isMobile ? 'ml-0 pb-24' : sidebarCollapsed ? 'ml-[76px]' : 'ml-[272px]'
        )}
      >
        <div className="mx-auto w-full max-w-[1440px] flex-1 p-5 sm:p-7 lg:px-[44px] lg:py-[38px]">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </div>

        <footer className="border-t border-border/70 px-4 py-4 text-center text-xs leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
          <p>
            Vigilada por el Ministerio de Educación Nacional
            <span className="mx-1.5 text-border" aria-hidden="true">
              ·
            </span>
            I.U. Colegio Mayor de Antioquia
          </p>
        </footer>
      </main>

      {isMobile && <BottomNav overdueCount={overdueCount} />}
    </div>
  )
}
