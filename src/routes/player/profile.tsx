import { useMemo, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import { format, parseISO } from "date-fns"
import { z } from "zod"
import { toast } from "sonner"
import { BirthDatePicker } from "@/components/birth-date-picker"
import { PasswordInput } from "@/components/password-input"
import { ProgressButton } from "@/components/progress-button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { passwordPolicyError } from "@/lib/app-settings"
import type { SecuritySettings } from "@/lib/app-settings"
import { errorMessage } from "@/lib/errors"
import { zodFormResolver } from "@/lib/form"
import { hasPhoneDigits } from "@/lib/person-keys"
import {
  changePlayerPassword,
  getPlayerPasswordPolicy,
  getPlayerProfile,
  updatePlayerProfile,
} from "@/lib/player.functions"
import type { PlayerProfile } from "@/lib/player-portal.server"

export const Route = createFileRoute("/player/profile")({
  loader: async () => {
    const [profile, policy] = await Promise.all([
      getPlayerProfile(),
      getPlayerPasswordPolicy(),
    ])
    return { profile, policy }
  },
  component: PlayerProfilePage,
})

const profileSchema = z.object({
  email: z.string().email("Correo electrónico no válido"),
  phone: z
    .string()
    .min(1, "El teléfono es obligatorio")
    .refine(hasPhoneDigits, "El teléfono tiene que tener números."),
  birthDate: z.date().optional(),
})

type ProfileValues = z.infer<typeof profileSchema>

function ProfileForm({ profile }: { profile: PlayerProfile }) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const form = useForm<ProfileValues>({
    resolver: zodFormResolver<ProfileValues>(profileSchema),
    defaultValues: {
      email: profile.email,
      phone: profile.phone,
      birthDate: profile.birthDate ? parseISO(profile.birthDate) : undefined,
    },
  })

  async function onSubmit(values: ProfileValues) {
    setSaving(true)
    try {
      await updatePlayerProfile({
        data: {
          email: values.email,
          phone: values.phone,
          birthDate: values.birthDate
            ? format(values.birthDate, "yyyy-MM-dd")
            : null,
        },
      })
      toast.success("Perfil actualizado")
      await router.invalidate()
    } catch (error) {
      toast.error("No se pudo guardar el perfil", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex flex-col gap-5"
      >
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">Nombre</p>
          <p className="text-sm text-muted-foreground">{profile.fullName}</p>
        </div>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Correo electrónico</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="email" {...field} />
              </FormControl>
              <p className="text-sm text-muted-foreground">
                También es el correo con el que inicias sesión.
              </p>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Teléfono</FormLabel>
              <FormControl>
                <Input type="tel" autoComplete="tel" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="birthDate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Fecha de nacimiento (opcional)</FormLabel>
              <BirthDatePicker value={field.value} onChange={field.onChange} />
              <FormMessage />
            </FormItem>
          )}
        />
        <ProgressButton type="submit" className="self-start" loading={saving}>
          Guardar cambios
        </ProgressButton>
      </form>
    </Form>
  )
}

function PasswordForm({ policy }: { policy: SecuritySettings }) {
  const [saving, setSaving] = useState(false)
  const schema = useMemo(
    () =>
      z
        .object({
          currentPassword: z.string().min(1, "Escribe tu contraseña actual"),
          newPassword: z.string().superRefine((password, ctx) => {
            const message = passwordPolicyError(policy, password)
            if (message) ctx.addIssue({ code: "custom", message })
          }),
          confirmPassword: z.string(),
        })
        .refine((v) => v.newPassword === v.confirmPassword, {
          message: "Las contraseñas no coinciden",
          path: ["confirmPassword"],
        }),
    [policy]
  )
  type Values = z.infer<typeof schema>
  const form = useForm<Values>({
    resolver: zodFormResolver<Values>(schema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  })

  async function onSubmit(values: Values) {
    setSaving(true)
    try {
      await changePlayerPassword({
        data: {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        },
      })
      toast.success("Contraseña cambiada")
      form.reset()
    } catch (error) {
      toast.error("No se pudo cambiar la contraseña", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    } finally {
      setSaving(false)
    }
  }

  const fields = [
    ["currentPassword", "Contraseña actual", "current-password"],
    ["newPassword", "Contraseña nueva", "new-password"],
    ["confirmPassword", "Repite la contraseña nueva", "new-password"],
  ] as const

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex flex-col gap-5"
      >
        {fields.map(([name, label, autoComplete]) => (
          <FormField
            key={name}
            control={form.control}
            name={name}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{label}</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete={autoComplete} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
        <ProgressButton type="submit" className="self-start" loading={saving}>
          Cambiar contraseña
        </ProgressButton>
      </form>
    </Form>
  )
}

function PlayerProfilePage() {
  const { profile, policy } = Route.useLoaderData()
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-medium">Mi perfil</h1>
      <Card>
        <CardHeader>
          <CardTitle>Tus datos</CardTitle>
        </CardHeader>
        <CardContent>
          <ProfileForm profile={profile} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Contraseña</CardTitle>
        </CardHeader>
        <CardContent>
          <PasswordForm policy={policy} />
        </CardContent>
      </Card>
    </div>
  )
}
