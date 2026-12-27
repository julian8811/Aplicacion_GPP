import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { toast } from 'sonner'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const from = location.state?.from?.pathname || '/dashboard'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)

    const { error } = await login(email, password)

    if (error) {
      toast.error('Credenciales inválidas')
      setIsLoading(false)
      return
    }

    toast.success('Sesión iniciada')
    navigate(from, { replace: true })
  }

  return (
    <AuthLayout>
      <div className="rounded-lg border border-border bg-white p-6 shadow-ambient sm:p-8">
        <div className="mb-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-colmayor-teal-800">
            <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
            Acceso institucional
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground">Iniciar Sesión</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Ingresa con tu cuenta para continuar en GPP.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="email" className="block text-sm font-medium text-foreground">
                Correo electrónico
              </label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="password" className="block text-sm font-medium text-foreground">
                Contraseña
              </label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
            </div>
          </div>

          <div className="space-y-3">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isLoading}
            >
              {isLoading ? 'Iniciando sesión...' : 'Iniciar Sesión'}
            </Button>

            <div className="relative py-1 text-center">
              <span className="absolute inset-0 flex items-center" aria-hidden="true">
                <span className="w-full border-t border-border" />
              </span>
              <span className="relative bg-white px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                o
              </span>
            </div>

            <Link
              to="/login?mode=guest"
              className="flex h-11 w-full items-center justify-center rounded-md border border-border bg-white px-4 text-sm font-medium text-foreground transition-colors hover:border-colmayor-teal-300 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px"
            >
              Continuar como invitado
            </Link>
          </div>
        </form>

        <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
          ¿No tienes cuenta?{' '}
          <Link
            to="/signup"
            className="rounded-sm font-semibold text-colmayor-teal-700 underline-offset-4 hover:text-colmayor-teal-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal"
          >
            Regístrate
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
