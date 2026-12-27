import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { toast } from 'sonner'

export function SignupPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [establishmentName, setEstablishmentName] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const { signup } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)

    const { error } = await signup(email, password, establishmentName)

    if (error) {
      toast.error(error.message || 'Error al registrar')
      setIsLoading(false)
      return
    }

    // Check if email confirmation is required
    toast.success('Revisa tu correo para confirmar tu cuenta')
    setIsSuccess(true)
    setIsLoading(false)

    // If no email confirmation needed, redirect to login
    setTimeout(() => {
      navigate('/login')
    }, 2000)
  }

  if (isSuccess) {
    return (
      <AuthLayout>
        <div className="rounded-lg border border-border bg-white p-8 text-center shadow-ambient">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-colmayor-teal-50 text-colmayor-teal-700 ring-1 ring-colmayor-teal-200">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">¡Registro exitoso!</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Te hemos enviado un correo de confirmación. Revisa tu bandeja de entrada y confirma tu cuenta para continuar.
          </p>
          <p className="mt-4 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Redirigiendo a login...
          </p>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <div className="rounded-lg border border-border bg-white p-6 shadow-ambient sm:p-8">
        <div className="mb-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-colmayor-teal-200 bg-colmayor-teal-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-colmayor-teal-800">
            <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
            Cuenta institucional
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground">Crear Cuenta</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Registra tu establecimiento para comenzar a evaluar tus procesos.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="establishmentName" className="block text-sm font-medium text-foreground">
                Nombre del establecimiento
              </label>
              <Input
                id="establishmentName"
                type="text"
                value={establishmentName}
                onChange={(e) => setEstablishmentName(e.target.value)}
                placeholder="Mi Restaurante"
                autoComplete="organization"
                required
              />
            </div>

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
                autoComplete="new-password"
                required
                minLength={6}
              />
              <p className="text-xs text-muted-foreground">
                Mínimo 6 caracteres
              </p>
            </div>
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isLoading}
          >
            {isLoading ? 'Creando cuenta...' : 'Crear Cuenta'}
          </Button>
        </form>

        <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
          ¿Ya tienes cuenta?{' '}
          <Link
            to="/login"
            className="rounded-sm font-semibold text-colmayor-teal-700 underline-offset-4 hover:text-colmayor-teal-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal"
          >
            Inicia sesión
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
