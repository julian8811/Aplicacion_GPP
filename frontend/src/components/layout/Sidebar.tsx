import { Link, useLocation } from 'react-router-dom'
import { useUIStore } from '@/stores/uiStore'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  ClipboardList,
  BarChart3,
  CheckSquare,
  History,
  Settings,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Users,
  Calendar,
  Network,
  ShieldCheck,
  ShieldAlert,
  ClipboardX,
  ClipboardCheck,
  FileText,
  Truck,
  GraduationCap,
  Sparkles,
  Building2,
  Share2,
  KeyRound,
  Webhook,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'

interface NavItem {
  to: string
  icon: LucideIcon
  label: string
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Principal',
    items: [
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/evaluate', icon: ClipboardList, label: 'Nueva Evaluacion' },
      { to: '/results', icon: BarChart3, label: 'Resultados' },
      { to: '/history', icon: History, label: 'Historial' },
      { to: '/assistant', icon: Sparkles, label: 'Asistente' },
    ],
  },
  {
    label: 'Gestión',
    items: [
      { to: '/action-plans', icon: CheckSquare, label: 'Plan de Accion' },
      { to: '/processes', icon: Network, label: 'Procesos' },
      { to: '/compliance', icon: ShieldCheck, label: 'Cumplimiento' },
      { to: '/templates', icon: FileDown, label: 'Plantillas' },
      { to: '/schedules', icon: Calendar, label: 'Programacion' },
      { to: '/compare', icon: Users, label: 'Comparar' },
    ],
  },
  {
    label: 'Calidad',
    items: [
      { to: '/risks', icon: ShieldAlert, label: 'Riesgos' },
      { to: '/nonconformities', icon: ClipboardX, label: 'No Conformidades' },
      { to: '/audits', icon: ClipboardCheck, label: 'Auditorías' },
      { to: '/documents', icon: FileText, label: 'Documentos' },
      { to: '/suppliers', icon: Truck, label: 'Proveedores' },
      { to: '/links', icon: Share2, label: 'Autoevaluación' },
    ],
  },
  {
    label: 'Personas',
    items: [
      { to: '/training', icon: GraduationCap, label: 'Formación' },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { to: '/team', icon: UserPlus, label: 'Equipo' },
      { to: '/sites', icon: Building2, label: 'Sedes' },
      { to: '/api-tokens', icon: KeyRound, label: 'Tokens de API' },
      { to: '/webhooks', icon: Webhook, label: 'Webhooks' },
      { to: '/settings', icon: Settings, label: 'Configuracion' },
    ],
  },
]

interface SidebarProps {
  collapsed: boolean
  overdueCount?: number
  adminLinks?: Array<{ to: string; icon: string; label: string }>
}

// Icon mapping for admin links
const iconMap: Record<string, LucideIcon> = {
  LayoutDashboard,
  ClipboardList,
  BarChart3,
  CheckSquare,
  History,
  Settings,
  FileDown,
  Users,
  Calendar,
  Network,
  ShieldCheck,
  ShieldAlert,
  ClipboardX,
  ClipboardCheck,
  FileText,
  Truck,
  GraduationCap,
  Sparkles,
  Building2,
  Share2,
  KeyRound,
  Webhook,
  UserPlus,
}

export function Sidebar({ collapsed, overdueCount = 0, adminLinks = [] }: SidebarProps) {
  const location = useLocation()
  const { toggleSidebar } = useUIStore()

  const isRouteActive = (to: string) =>
    location.pathname === to || (to !== '/dashboard' && location.pathname.startsWith(`${to}/`))

  const linkClasses = (isActive: boolean) =>
    cn(
      'group relative flex items-center gap-3 rounded-xl px-4 py-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
      collapsed && 'justify-center px-0',
      isActive
        ? 'bg-white/[0.14] font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)]'
        : 'text-white/80 hover:bg-white/[0.08] hover:text-white'
    )

  return (
    <aside
      className={cn(
        'side-panel fixed left-0 top-0 z-40 flex h-[100dvh] flex-col text-white transition-all duration-300',
        collapsed ? 'w-[76px]' : 'w-[272px]'
      )}
    >
      <div
        className={cn(
          'flex shrink-0 border-b border-white/15',
          collapsed ? 'flex-col items-center gap-2 px-2 py-4' : 'items-start justify-between gap-2 px-4 py-5'
        )}
      >
        {!collapsed ? (
          <div className="min-w-0">
            <Link
              to="/dashboard"
              className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
              aria-label="GPP · Inicio"
            >
              <img
                src="/brand/logo-colmayor-blanco.png"
                alt="I.U. Colegio Mayor de Antioquia"
                className="h-9 w-auto"
              />
            </Link>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-lg font-bold tracking-tight text-white">GPP</span>
              <span className="text-xs font-medium uppercase tracking-[0.14em] text-white/70">
                Gestión Por Procesos
              </span>
            </div>
          </div>
        ) : (
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 p-1.5"
            title="I.U. Colegio Mayor de Antioquia"
          >
            <img
              src="/brand/escudo-colmayor.png"
              alt="I.U. Colegio Mayor de Antioquia"
              className="h-full w-full object-contain"
            />
          </div>
        )}

        <button
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Expandir menú de navegación' : 'Contraer menú de navegación'}
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          className="flex h-11 w-11 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Navegación principal">
        {navGroups.map((group, groupIdx) => (
          <div
            key={group.label}
            className={cn(collapsed && groupIdx > 0 && 'border-t border-white/15 pt-3')}
          >
            {!collapsed && (
              <p className="mb-2 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-white/75">
                {group.label}
              </p>
            )}
            <div className="space-y-1.5">
              {group.items.map((item) => {
                const isActive = isRouteActive(item.to)
                const showBadge = item.to === '/action-plans' && overdueCount > 0
                const IconComponent = item.icon

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? item.label : undefined}
                    className={linkClasses(isActive)}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-colmayor-lime transition-opacity',
                        isActive ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <IconComponent
                      size={22}
                      aria-hidden="true"
                      className={cn(
                        'shrink-0 transition-colors',
                        isActive ? 'text-white' : 'text-white/70 group-hover:text-white'
                      )}
                    />
                    {!collapsed && <span>{item.label}</span>}
                    {showBadge && (
                      <span
                        className={cn(
                          'absolute flex items-center justify-center rounded-full bg-colmayor-lime text-xs font-bold text-colmayor-navy ring-2 ring-white/20',
                          collapsed ? '-right-1 -top-1 h-4 min-w-4 px-0.5' : '-top-1 right-1 h-5 min-w-5 px-1'
                        )}
                      >
                        {overdueCount > 9 ? '9+' : overdueCount}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}

        {adminLinks.length > 0 && (
          <div className={cn(collapsed && 'border-t border-white/15 pt-3')}>
            {!collapsed && (
              <p className="mb-2 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-white/75">
                Administración
              </p>
            )}
            <div className="space-y-1.5">
              {adminLinks.map((item) => {
                const IconComponent = iconMap[item.icon] || FileDown
                const isActive = isRouteActive(item.to)

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? item.label : undefined}
                    className={linkClasses(isActive)}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-colmayor-lime transition-opacity',
                        isActive ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <IconComponent
                      size={22}
                      aria-hidden="true"
                      className={cn(
                        'shrink-0 transition-colors',
                        isActive ? 'text-white' : 'text-white/70 group-hover:text-white'
                      )}
                    />
                    {!collapsed && <span>{item.label}</span>}
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </nav>

      {!collapsed && (
        <div className="shrink-0 border-t border-white/15 px-5 py-4 text-xs leading-relaxed text-white/70">
          <p>Vigilada por el Ministerio de Educación Nacional</p>
          <p className="mt-0.5 font-semibold text-white/85">I.U. Colegio Mayor de Antioquia</p>
        </div>
      )}
    </aside>
  )
}
