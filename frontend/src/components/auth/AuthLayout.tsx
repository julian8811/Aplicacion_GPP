import { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface AuthLayoutProps {
  children: ReactNode
}

const FEATURES = [
  { n: '01', label: 'Matrices PA y PO completas' },
  { n: '02', label: 'Seguimiento de planes de acción' },
  { n: '03', label: 'Benchmarking y reportes institucionales' },
]

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="min-h-[100dvh] bg-white lg:grid lg:grid-cols-[46%_54%]">
      {/* Institutional teal brand panel (desktop) */}
      <aside className="auth-panel relative hidden overflow-hidden px-12 py-12 text-white lg:flex lg:flex-col lg:justify-between xl:px-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-36 -top-32 h-[420px] w-[420px] rounded-full border border-white/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-10 top-16 h-64 w-64 rounded-full border border-colmayor-cyan/40"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 bottom-24 h-64 w-64 rounded-full bg-colmayor-lime/15 blur-3xl"
        />
        <img
          src="/brand/escudo-colmayor.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-10 -right-8 w-72 opacity-[0.12]"
        />

        <Link
          to="/login"
          className="relative w-fit rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-4 focus-visible:ring-offset-colmayor-deep"
          aria-label="GPP · Iniciar sesión"
        >
          <img
            src="/brand/logo-colmayor-blanco.png"
            alt="I.U. Colegio Mayor de Antioquia"
            className="h-9 w-auto xl:h-10"
          />
        </Link>

        <div className="relative py-10">
          <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.17em] text-colmayor-cyan">
            <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
            GPP · Gestión Por Procesos
          </span>
          <h1 className="mt-5 max-w-[430px] text-4xl font-bold leading-[1.04] tracking-[-0.035em] text-white xl:text-[46px]">
            Decide con datos, mejora con proceso.
          </h1>
          <p className="mt-4 max-w-[400px] text-sm leading-7 text-white/75 xl:text-base">
            Evalúa los procesos administrativos y operativos del Colegio Mayor de Antioquia y
            convierte los resultados en planes de acción concretos.
          </p>
          <div className="mt-8 grid gap-3">
            {FEATURES.map((feature) => (
              <div key={feature.n} className="flex items-center gap-3 text-[13px] font-medium text-white/90">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-[10px] font-bold">
                  {feature.n}
                </span>
                {feature.label}
              </div>
            ))}
          </div>
        </div>

        <div className="relative border-t border-white/15 pt-4 text-[10px] leading-relaxed text-white/65">
          <p>Vigilada por el Ministerio de Educación Nacional</p>
          <p className="mt-0.5 font-semibold text-white/85">I.U. Colegio Mayor de Antioquia</p>
        </div>
      </aside>

      {/* Mobile brand header */}
      <div className="auth-panel relative overflow-hidden px-5 py-6 text-white lg:hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full border border-white/15"
        />
        <Link
          to="/login"
          className="relative inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-colmayor-deep"
          aria-label="GPP · Iniciar sesión"
        >
          <img
            src="/brand/logo-colmayor-blanco.png"
            alt="I.U. Colegio Mayor de Antioquia"
            className="h-8 w-auto"
          />
        </Link>
        <span className="relative mt-5 flex items-center gap-2 text-[9.5px] font-bold uppercase tracking-[0.17em] text-colmayor-cyan">
          <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
          GPP · Gestión Por Procesos
        </span>
        <p className="relative mt-3 max-w-sm text-2xl font-bold leading-tight tracking-[-0.03em]">
          Decide con datos, mejora con proceso.
        </p>
      </div>

      {/* Form side */}
      <div className="flex min-h-[100dvh] flex-col bg-white lg:min-h-0">
        <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8 lg:px-12">
          <div className="w-full max-w-[420px]">
            {children}
            <p className="mt-8 text-center text-[10.5px] leading-relaxed text-muted-foreground">
              Vigilada por el Ministerio de Educación Nacional · I.U. Colegio Mayor de Antioquia
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}
