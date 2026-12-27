import { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface AuthLayoutProps {
  children: ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="min-h-[100dvh] bg-background lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Institutional brand panel (desktop) */}
      <aside className="auth-panel relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-14">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full border border-white/10" />
          <div className="absolute -right-10 top-32 h-64 w-64 rounded-full border border-colmayor-cyan/20" />
          <div className="absolute -left-20 bottom-24 h-72 w-72 rounded-full bg-colmayor-teal/20 blur-3xl" />
          <div className="absolute bottom-0 right-10 flex items-end gap-2 opacity-80">
            <span className="h-28 w-2.5 bg-colmayor-cyan" />
            <span className="h-20 w-2.5 bg-colmayor-lime" />
            <span className="h-12 w-2.5 bg-colmayor-orange" />
          </div>
        </div>

        <div className="relative">
          <Link
            to="/login"
            className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-4 focus-visible:ring-offset-colmayor-navy"
            aria-label="GPP · Iniciar sesión"
          >
            <img
              src="/brand/logo-colmayor-blanco.png"
              alt="I.U. Colegio Mayor de Antioquia"
              className="h-9 w-auto xl:h-10"
            />
          </Link>

          <div className="mt-12">
            <div className="flex items-center gap-3">
              <span className="text-4xl font-bold tracking-tight xl:text-5xl">GPP</span>
              <span className="h-8 w-px bg-white/25" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-[0.2em] text-colmayor-cyan xl:text-sm">
                Gestión Por Procesos
              </span>
            </div>
            <p className="mt-6 max-w-md text-2xl font-semibold leading-snug tracking-tight text-white xl:text-3xl">
              Evaluación y mejora continua de los procesos institucionales.
            </p>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/70 xl:text-base">
              Diagnostica procesos administrativos y operativos, prioriza oportunidades de mejora y haz
              seguimiento a los planes de acción.
            </p>
          </div>
        </div>

        <div className="relative space-y-1 border-t border-white/10 pt-5 text-xs leading-relaxed text-white/60">
          <p>Vigilada por el Ministerio de Educación Nacional</p>
          <p className="font-medium text-white/75">I.U. Colegio Mayor de Antioquia</p>
        </div>
      </aside>

      {/* Form side */}
      <div className="flex min-h-[100dvh] flex-col">
        <header className="border-b border-border bg-white px-4 py-3 lg:hidden">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3">
            <Link
              to="/login"
              className="inline-flex items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal"
              aria-label="GPP · Iniciar sesión"
            >
              <img
                src="/brand/logo-colmayor-horizontal.png"
                alt="I.U. Colegio Mayor de Antioquia"
                className="h-8 w-auto"
              />
            </Link>
            <span className="rounded-full bg-colmayor-navy px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white">
              GPP
            </span>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
          <div className="w-full max-w-md">{children}</div>
        </main>

        <footer className="px-4 pb-6 text-center text-[11px] leading-relaxed text-muted-foreground lg:hidden">
          Vigilada por el Ministerio de Educación Nacional
          <span className="mx-1.5 text-border" aria-hidden="true">
            ·
          </span>
          I.U. Colegio Mayor de Antioquia
        </footer>
      </div>
    </div>
  )
}
