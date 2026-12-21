import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { IconCheck } from "@tabler/icons-react"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  COACH_ROLE,
  linksCoach,
  isPlayerRole,
  PLAYER_ROLE,
  ROLE_DESCRIPTIONS,
  USER_ROLES,
  roleLabel,
} from "@/lib/users"
import type { UserRole } from "@/lib/users"
import { passwordPolicyError, useAppSettings } from "@/lib/app-settings"
import { errorMessage } from "@/lib/errors"
import { assignsClubs, reachesEveryClub } from "@/lib/permissions"

export { ROLE_DESCRIPTIONS, USER_ROLES }
export type { UserRole }

type FormInput = {
  name: string
  email: string
  role?: UserRole
  password?: string
  clubIds?: string[]
  customerId?: string
  coachId?: string
}

// The coach select's "no coach" value (Radix Select refuses an empty one).
const NO_COACH = "none"

export interface UserFormData {
  name: string
  email: string
  role: UserRole
  password?: string
  clubIds?: string[]
  // A Player's customer.
  customerId?: string | null
  // A Coach's coach, if linked.
  coachId?: string | null
}

/** A customer (Player) or coach (Coach) a user can be the login for. */
export interface PersonChoice {
  id: string
  name: string
  email: string
  // The user already linked to them, if any.
  userId?: string | null
}

interface Props {
  trigger?: React.ReactNode
  user?: UserFormData
  /**
   * When true, users below Admin get the club multi-select. Owner and Admin
   * reach every club of the organization, so they're never assigned any.
   */
  canAssignClubs?: boolean
  /** Clubs available for assignment. */
  clubs?: { id: string; name: string }[]
  /** The customers a Player can be linked to (those without a login). */
  customers?: PersonChoice[]
  /** The coaches a Coach can be linked to (those without a login). */
  coaches?: PersonChoice[]
  /**
   * Creating a Player for this customer: the role and customer are fixed and
   * the name and email start as theirs.
   */
  forCustomer?: PersonChoice
  /** Creating a Coach for this coach: the role and coach are fixed. */
  forCoach?: PersonChoice
  /** The user being edited, whose own customer or coach stays available. */
  userId?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSave?: (data: UserFormData) => Promise<void>
}

export function NewUserDrawer({
  trigger,
  user,
  canAssignClubs = false,
  clubs = [],
  customers = [],
  coaches = [],
  forCustomer,
  forCoach,
  userId,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSave,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen
  const isEditing = !!user

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const { security } = useAppSettings()

  const schema = useMemo(() => {
    const base = {
      name: z.string().min(1, "El nombre es obligatorio"),
      email: z.string().email("Correo electrónico no válido"),
      role: z.enum(USER_ROLES, {
        error: "El rol es obligatorio",
      }),
      clubIds: z.array(z.string()).optional(),
      customerId: z.string().optional(),
      coachId: z.string().optional(),
    }
    const obj = isEditing
      ? z.object(base)
      : z.object({
          ...base,
          password: z.string().superRefine((password, ctx) => {
            const message = passwordPolicyError(security, password)
            if (message) ctx.addIssue({ code: "custom", message })
          }),
        })
    // A Player is a customer's login.
    const withCustomer = obj.refine(
      (v) => !isPlayerRole(v.role) || !!v.customerId,
      { message: "Selecciona el cliente", path: ["customerId"] }
    )
    // Every staff user below Admin must be assigned at least one club.
    if (!canAssignClubs) return withCustomer
    return withCustomer.refine(
      (v) => !assignsClubs(v.role) || (v.clubIds?.length ?? 0) > 0,
      { message: "Selecciona un club", path: ["clubIds"] }
    )
  }, [isEditing, security, canAssignClubs])

  // New users start at the configured default role (Settings → Users →
  // Security), or as the given customer's or coach's login.
  const blankUser: FormInput = forCustomer
    ? {
        name: forCustomer.name,
        email: forCustomer.email,
        role: PLAYER_ROLE,
        password: "",
        clubIds: [],
        customerId: forCustomer.id,
      }
    : forCoach
      ? {
          name: forCoach.name,
          email: forCoach.email,
          role: COACH_ROLE,
          password: "",
          clubIds: [],
          coachId: forCoach.id,
        }
      : {
          name: "",
          email: "",
          role: security.defaultRole,
          password: "",
          clubIds: [],
        }
  const initialValues: FormInput = user
    ? {
        ...user,
        customerId: user.customerId ?? undefined,
        coachId: user.coachId ?? undefined,
      }
    : blankUser
  const fixedRole = !!forCustomer || !!forCoach

  // People without a login, plus the edited user's own.
  const unlinked = (c: PersonChoice) =>
    !c.userId || (userId !== undefined && c.userId === userId)
  const customerChoices = customers.filter(unlinked)
  const coachChoices = coaches.filter(unlinked)

  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: initialValues,
  })

  useEffect(() => {
    if (open) {
      form.reset(initialValues)
      reset()
    }
  }, [open, user])

  const role = form.watch("role")
  const everyClub = reachesEveryClub(role)
  const isPlayer = isPlayerRole(role)
  const canLinkCoach = linksCoach(role)

  // Picking the customer fills in their name and email, which stay editable.
  function pickCustomer(id: string) {
    form.setValue("customerId", id, { shouldValidate: true })
    const picked = customers.find((c) => c.id === id)
    if (!picked) return
    form.setValue("name", picked.name, { shouldValidate: true })
    form.setValue("email", picked.email, { shouldValidate: true })
  }

  // Picking a coach fills in an empty name; coaches have no email.
  function pickCoach(value: string) {
    const id = value === NO_COACH ? undefined : value
    form.setValue("coachId", id)
    const picked = coaches.find((c) => c.id === id)
    if (picked && !form.getValues("name"))
      form.setValue("name", picked.name, { shouldValidate: true })
  }

  function onSubmit(values: FormInput) {
    const data = {
      ...values,
      clubIds: assignsClubs(values.role) ? values.clubIds : [],
      customerId: isPlayerRole(values.role) ? values.customerId : null,
      coachId: linksCoach(values.role) ? (values.coachId ?? null) : null,
    } as UserFormData
    run({
      action: () => onSave?.(data) ?? Promise.resolve(),
      onSuccess: () => {
        toast.success(isEditing ? "Usuario actualizado" : "Usuario creado", {
          description: `${values.name} se ha guardado correctamente.`,
        })
        schedule(() => setOpen(false), 900)
      },
      onError: (error) => {
        toast.error("No se pudo guardar el usuario", {
          description: errorMessage(
            error,
            "No se pudo guardar el usuario. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={setOpen}>
      {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {isEditing ? "Editar usuario" : "Nuevo usuario"}
          </DrawerTitle>
        </DrawerHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre completo</FormLabel>
                  <FormControl>
                    <Input placeholder="p. ej. Ana Martínez" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Correo electrónico</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="usuario@email.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="role"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Rol</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={field.value}
                    disabled={fixedRole}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona el rol" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {USER_ROLES.map((option) => (
                        <SelectItem key={option} value={option}>
                          {roleLabel(option)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {field.value && (
                    <FormDescription>
                      {ROLE_DESCRIPTIONS[field.value]}
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            {isPlayer && !forCustomer && (
              <FormField
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cliente</FormLabel>
                    <Select onValueChange={pickCustomer} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecciona el cliente" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {customerChoices.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {customerChoices.length === 0
                        ? "Todos los clientes ya tienen usuario."
                        : "El usuario es el acceso de este cliente. Solo los clientes sin usuario aparecen aquí."}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {canLinkCoach && !forCoach && (
              <FormField
                control={form.control}
                name="coachId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Entrenador</FormLabel>
                    <Select
                      onValueChange={pickCoach}
                      value={field.value ?? NO_COACH}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={NO_COACH}>Sin vincular</SelectItem>
                        {coachChoices.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Opcional: el usuario es el acceso de este entrenador (un
                      admin que también entrena, por ejemplo). Solo los
                      entrenadores sin usuario aparecen aquí.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {canAssignClubs && everyClub && (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium">Clubes</p>
                <p className="text-sm text-muted-foreground">
                  Acceso a todos los clubes
                </p>
              </div>
            )}

            {canAssignClubs && assignsClubs(role) && (
              <FormField
                control={form.control}
                name="clubIds"
                render={({ field }) => {
                  const selected = field.value ?? []
                  const toggle = (id: string) =>
                    field.onChange(
                      selected.includes(id)
                        ? selected.filter((x) => x !== id)
                        : [...selected, id]
                    )
                  return (
                    <FormItem>
                      <FormLabel>Clubes</FormLabel>
                      <FormDescription>
                        Seleccioná todos los clubes a los que este usuario puede
                        acceder y cambiar.
                      </FormDescription>
                      <div className="flex flex-col divide-y rounded-md border">
                        {clubs.map((c) => {
                          const isOn = selected.includes(c.id)
                          return (
                            <button
                              type="button"
                              key={c.id}
                              onClick={() => toggle(c.id)}
                              aria-pressed={isOn}
                              className="group flex items-center justify-between px-3 py-2.5 text-left text-sm transition-colors hover:bg-primary hover:text-primary-foreground"
                            >
                              <span>{c.name}</span>
                              {isOn && (
                                <IconCheck className="size-4 text-primary group-hover:text-primary-foreground" />
                              )}
                            </button>
                          )
                        })}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )
                }}
              />
            )}

            {!isEditing && (
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contraseña temporal</FormLabel>
                    <FormControl>
                      <Input
                        type="text"
                        autoComplete="new-password"
                        placeholder="Define una contraseña inicial"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      El usuario puede cambiarla tras su primer inicio de
                      sesión.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={isEditing ? "Guardar cambios" : "Agregar usuario"}
              />
              <DrawerClose asChild>
                <Button variant="outline" disabled={status === "submitting"}>
                  Cancelar
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </form>
        </Form>
      </SideDrawerContent>
    </Drawer>
  )
}
