import { useEffect } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import { errorMessage } from "@/lib/errors"
import { zodFormResolver } from "@/lib/form"
import {
  createCustomerGroup,
  updateCustomerGroup,
} from "@/lib/customer-groups.functions"
import type { CustomerGroupRecord } from "@/lib/customer-groups.functions"

const schema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(80),
  description: z.string().trim().max(300),
})

type FormValues = z.infer<typeof schema>

const toValues = (group?: CustomerGroupRecord): FormValues => ({
  name: group?.name ?? "",
  description: group?.description ?? "",
})

interface Props {
  // Absent to create a group.
  group?: CustomerGroupRecord
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function CustomerGroupDrawer({
  group,
  open,
  onOpenChange,
  onSaved,
}: Props) {
  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const form = useForm<FormValues>({
    resolver: zodFormResolver<FormValues>(schema),
    defaultValues: toValues(group),
  })

  useEffect(() => {
    if (open) {
      form.reset(toValues(group))
      reset()
    }
  }, [open, group, form, reset])

  function onSubmit(values: FormValues) {
    const payload = {
      name: values.name.trim(),
      description: values.description.trim(),
    }
    run({
      action: () =>
        group
          ? updateCustomerGroup({ data: { id: group.id, ...payload } })
          : createCustomerGroup({ data: payload }),
      onSuccess: () => {
        toast.success(group ? "Grupo actualizado" : "Grupo creado", {
          description: payload.name,
        })
        onSaved?.()
        schedule(() => onOpenChange(false), 900)
      },
      onError: (error) => {
        toast.error("No se pudo guardar el grupo", {
          description: errorMessage(error, "Inténtalo de nuevo."),
        })
      },
    })
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>{group ? "Editar grupo" : "Nuevo grupo"}</DrawerTitle>
          <DrawerDescription>
            Los grupos son de la organización: los ven todos los clubes.
          </DrawerDescription>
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
                  <FormLabel>Nombre</FormLabel>
                  <FormControl>
                    <Input placeholder="Jugadores de los martes" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descripción (opcional)</FormLabel>
                  <FormControl>
                    <Textarea rows={3} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={group ? "Guardar cambios" : "Crear grupo"}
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
