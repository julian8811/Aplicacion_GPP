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
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-colmayor-teal-100 bg-colmayor-teal-50 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-colmayor-teal-700">
          <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
          Acceso institucional
        </span>
        <h1 className="mt-6 text-[40px] font-bold leading-tight tracking-[-0.03em] text-foreground">Iniciar sesión</h1>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          Ingresa con tu cuenta para continuar en el panel de gestión.
        </p>

        <form className="mt-8" onSubmit={handleSubmit}>
          <div className="space-y-6">
            <div className="space-y-2">
              <label htmlFor="email" className="block text-sm font-semibold text-foreground">
                Correo electrónico
              </label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@colmayor.edu.co"
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="password" className="block text-sm font-semibold text-foreground">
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

          <div className="mt-8 space-y-0">
            <Button
              type="submit"
              variant="brand"
              size="lg"
              className="w-full rounded-md"
              disabled={isLoading}
            >
              {isLoading ? 'Iniciando sesión...' : 'Iniciar sesión'}
            </Button>

            <div className="relative mt-6 py-1 text-center">
              <span className="absolute inset-0 flex items-center" aria-hidden="true">
                <span className="w-full border-t border-border" />
              </span>
              <span className="relative bg-white px-4 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                o
              </span>
            </div>

            <Link
              to="/dashboard?mode=guest"
              className="mt-4 flex h-[52px] w-full items-center justify-center rounded-md border border-border bg-white px-4 text-base font-semibold text-foreground transition-colors hover:border-colmayor-teal-300 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-white active:translate-y-px"
            >
              Continuar como invitado
            </Link>
          </div>
        </form>

        <p className="mt-8 border-t border-border pt-6 text-center text-base text-muted-foreground">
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
