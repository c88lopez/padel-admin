import { useEffect, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"
import { ensurePermission } from "@/lib/route-guards"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { errorMessage } from "@/lib/errors"
import {
  getOrganizationName,
  renameOrganization,
} from "@/lib/organizations.functions"

// The organization's own settings: its name. Its address (the slug in the
// host) changes only through the platform API.
export const Route = createFileRoute("/_authenticated/settings/organization")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "users:manage"),
  loader: () => getOrganizationName(),
  component: OrganizationSettingsPage,
})

function OrganizationSettingsPage() {
  const router = useRouter()
  const savedName = Route.useLoaderData()
  const [name, setName] = useState(savedName)
  useEffect(() => {
    setName(savedName)
  }, [savedName])

  async function saveName() {
    const trimmed = name.trim()
    if (!trimmed || trimmed === savedName) {
      setName(savedName)
      return
    }
    try {
      await renameOrganization({ data: { name: trimmed } })
      await router.invalidate()
      toast.success("Nombre de la organización actualizado")
    } catch (error) {
      toast.error("No se pudo actualizar el nombre de la organización", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
      setName(savedName)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-medium">Organización</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          La organización reúne todos tus clubes y usuarios.
        </p>
      </div>

      <SettingsSectionList>
        <SettingsSection
          title="Perfil de la organización"
          description="Se muestra al iniciar sesión."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="organizationName">Nombre de la organización</Label>
            <Input
              id="organizationName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              className="sm:max-w-sm"
            />
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}
