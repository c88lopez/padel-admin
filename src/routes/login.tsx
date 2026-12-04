import { useEffect, useRef, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { ProgressButton } from "@/components/progress-button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/password-input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { authClient } from "@/lib/auth-client"
import { applyUiSettings, DEFAULT_UI_SETTINGS } from "@/lib/ui-settings"
import { getOrganizationName } from "@/lib/organizations.functions"

// The host has already picked the organization; the page only names it.
export const Route = createFileRoute("/login")({
  loader: () => getOrganizationName(),
  component: LoginPage,
})

function LoginPage() {
  const router = useRouter()
  const organizationName = Route.useLoaderData()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)

  // No user and no club here: reset <html> to the default UI, or a client-side
  // navigation (sign-out, an expired session) would keep the last user's theme
  // and club's branding.
  useEffect(() => {
    applyUiSettings(DEFAULT_UI_SETTINGS)
  }, [])

  // From an effect, not autoFocus: React leaves autoFocus out of the
  // server-rendered HTML, so the field wouldn't be focused on a full load.
  useEffect(() => {
    emailRef.current?.focus()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setLoading(true)
    const result = await authClient.signIn.email({ email, password })
    setLoading(false)
    if (result.error) {
      // Better Auth's own messages are in English; ours (e.g. archived
      // accounts) are already in Spanish.
      setError(
        result.error.code === "INVALID_EMAIL_OR_PASSWORD" ||
          !result.error.message
          ? "Correo o contraseña no válidos."
          : result.error.message
      )
      return
    }
    await router.navigate({ to: "/" })
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Bienvenido de nuevo</CardTitle>
          <CardDescription>
            {organizationName
              ? `Inicia sesión en ${organizationName}`
              : "Inicia sesión en tu cuenta"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Correo electrónico</Label>
              <Input
                id="email"
                ref={emailRef}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">Contraseña</Label>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <ProgressButton type="submit" className="w-full" loading={loading}>
              Iniciar sesión
            </ProgressButton>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
