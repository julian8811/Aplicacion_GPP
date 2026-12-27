import { Link, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  ClipboardList,
  BarChart3,
  CheckSquare,
  Settings,
} from 'lucide-react'

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Inicio' },
  { to: '/evaluate', icon: ClipboardList, label: 'Evaluar' },
  { to: '/results', icon: BarChart3, label: 'Resultados' },
  { to: '/action-plans', icon: CheckSquare, label: 'Acciones' },
  { to: '/settings', icon: Settings, label: 'Ajustes' },
]

interface BottomNavProps {
  overdueCount?: number
}

export function BottomNav({ overdueCount = 0 }: BottomNavProps) {
  const location = useLocation()

  const isRouteActive = (to: string) =>
    location.pathname === to || (to !== '/dashboard' && location.pathname.startsWith(`${to}/`))

  return (
    <nav
      aria-label="Navegación inferior"
      className="safe-area-inset-bottom fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90"
    >
      <div className="flex h-16 items-center justify-around">
        {navItems.map((item) => {
          const isActive = isRouteActive(item.to)
          const showBadge = item.to === '/action-plans' && overdueCount > 0

          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative flex h-full flex-1 flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-colmayor-teal',
                isActive ? 'text-colmayor-teal-700' : 'text-muted-foreground hover:text-colmayor-teal-700'
              )}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-10 rounded-b-full bg-colmayor-teal"
                />
              )}
              <span
                className={cn(
                  'flex h-8 w-10 items-center justify-center rounded-full transition-colors',
                  isActive && 'bg-colmayor-teal-50 text-colmayor-teal-700'
                )}
              >
                <item.icon size={20} aria-hidden="true" />
              </span>
              <span className={cn('text-[11px] leading-none', isActive ? 'font-semibold' : 'font-medium')}>
                {item.label}
              </span>
              {showBadge && (
                <span className="absolute right-1/2 top-1.5 flex h-4 min-w-4 translate-x-4 items-center justify-center rounded-full bg-error px-0.5 text-[10px] font-bold text-white ring-2 ring-white">
                  {overdueCount > 9 ? '9+' : overdueCount}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
