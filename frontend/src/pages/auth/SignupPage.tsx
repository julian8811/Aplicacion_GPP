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
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-colmayor-teal-50 text-colmayor-teal-700 ring-1 ring-colmayor-teal-200">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold tracking-[-0.03em] text-foreground">¡Registro exitoso!</h1>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            Te hemos enviado un correo de confirmación. Revisa tu bandeja de entrada y confirma tu cuenta para continuar.
          </p>
          <p className="mt-5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Redirigiendo a login...
          </p>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-colmayor-teal-100 bg-colmayor-teal-50 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-colmayor-teal-700">
          <span className="h-1.5 w-1.5 rounded-full bg-colmayor-lime" aria-hidden="true" />
          Cuenta institucional
        </span>
        <h1 className="mt-6 text-[32px] font-bold leading-tight tracking-[-0.03em] text-foreground">Crear cuenta</h1>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          Registra tu establecimiento para comenzar a evaluar tus procesos.
        </p>

        <form className="mt-8" onSubmit={handleSubmit}>
          <div className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="establishmentName" className="block text-sm font-semibold text-foreground">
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
            variant="brand"
            size="lg"
            className="mt-8 w-full"
            disabled={isLoading}
          >
            {isLoading ? 'Creando cuenta...' : 'Crear cuenta'}
          </Button>
        </form>

        <p className="mt-8 border-t border-border pt-6 text-center text-[15px] text-muted-foreground">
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
