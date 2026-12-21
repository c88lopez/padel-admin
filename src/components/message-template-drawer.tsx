import { useEffect, useRef } from "react"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { FormSelectField } from "@/components/form-select-field"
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
  CATEGORY_LABELS,
  isSystemPurpose,
  previewTemplate,
  TEMPLATE_BODY_MAX_LENGTH,
  TEMPLATE_CATEGORIES,
  TEMPLATE_NAME_MAX_LENGTH,
  templateBodyErrors,
  templateButtons,
  VARIABLE_LABELS,
  variablesFor,
  variableToken,
} from "@/lib/message-templates"
import type { TemplatePurpose, TemplateVariable } from "@/lib/message-templates"
import {
  createMessageTemplate,
  updateMessageTemplate,
} from "@/lib/message-templates.functions"
import type { MessageTemplateRecord } from "@/lib/message-templates.functions"

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "El nombre es obligatorio")
    .max(TEMPLATE_NAME_MAX_LENGTH),
  category: z.enum(TEMPLATE_CATEGORIES),
  body: z.string(),
})

type FormValues = z.infer<typeof schema>

function toValues(template?: MessageTemplateRecord): FormValues {
  return {
    name: template?.name ?? "",
    category: template?.category ?? "marketing",
    body: template?.body ?? "",
  }
}

interface Props {
  // Absent to create a broadcast template.
  template?: MessageTemplateRecord
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function MessageTemplateDrawer({
  template,
  open,
  onOpenChange,
  onSaved,
}: Props) {
  const purpose: TemplatePurpose = template?.purpose ?? "broadcast"
  const system = isSystemPurpose(purpose)
  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const form = useForm<FormValues>({
    resolver: zodFormResolver<FormValues>(schema),
    defaultValues: toValues(template),
  })
  const body = useWatch({ control: form.control, name: "body" })
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const problems = body.trim() ? templateBodyErrors(body, purpose) : []
  const buttons = templateButtons(purpose)

  useEffect(() => {
    if (open) {
      form.reset(toValues(template))
      reset()
    }
  }, [open, template, form, reset])

  // Inserts the variable where the cursor is, or at the end.
  function insertVariable(name: TemplateVariable) {
    const token = variableToken(name)
    const current = form.getValues("body")
    const el = bodyRef.current
    const start = el?.selectionStart ?? current.length
    const end = el?.selectionEnd ?? current.length
    form.setValue(
      "body",
      current.slice(0, start) + token + current.slice(end),
      { shouldDirty: true }
    )
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  function onSubmit(values: FormValues) {
    const [problem] = templateBodyErrors(values.body, purpose)
    if (problem) {
      form.setError("body", { message: problem })
      return
    }
    const payload = {
      name: values.name.trim(),
      category: values.category,
      body: values.body.trim(),
    }
    run({
      action: () =>
        template
          ? updateMessageTemplate({ data: { id: template.id, ...payload } })
          : createMessageTemplate({ data: payload }),
      onSuccess: () => {
        toast.success(template ? "Plantilla actualizada" : "Plantilla creada", {
          description: payload.name,
        })
        onSaved?.()
        schedule(() => onOpenChange(false), 900)
      },
      onError: (error) => {
        toast.error("No se pudo guardar la plantilla", {
          description: errorMessage(error, "Inténtalo de nuevo."),
        })
      },
    })
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {template ? "Editar plantilla" : "Nueva plantilla"}
          </DrawerTitle>
          <DrawerDescription>
            {template && template.status !== "draft"
              ? "Al guardar vuelve a borrador y no se puede enviar hasta que WhatsApp apruebe el texto nuevo (Enviar a revisión)."
              : "WhatsApp revisa cada plantilla antes de que se pueda enviar."}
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
                    <Input placeholder="Promo de verano" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {system ? (
              <p className="text-sm text-muted-foreground">
                La usa el sistema para las reservas, así que su categoría es{" "}
                {CATEGORY_LABELS.utility}.
              </p>
            ) : template?.submittedAt ? (
              <p className="text-sm text-muted-foreground">
                Categoría: {CATEGORY_LABELS[template.category]}. Ya se envió a
                revisión, así que no se puede cambiar: para otra categoría, creá
                otra plantilla.
              </p>
            ) : (
              <FormSelectField
                control={form.control}
                name="category"
                label="Categoría"
                placeholder="Elige la categoría"
                options={TEMPLATE_CATEGORIES.map((c) => ({
                  value: c,
                  label: CATEGORY_LABELS[c],
                }))}
              />
            )}

            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mensaje</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={6}
                      maxLength={TEMPLATE_BODY_MAX_LENGTH}
                      placeholder="Hola {cliente}, …"
                      {...field}
                      ref={(el) => {
                        field.ref(el)
                        bodyRef.current = el
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Variables</p>
              <div className="flex flex-wrap gap-1.5">
                {variablesFor(purpose).map((name) => (
                  <Button
                    key={name}
                    type="button"
                    variant="outline"
                    size="sm"
                    title={VARIABLE_LABELS[name]}
                    onClick={() => insertVariable(name)}
                  >
                    {variableToken(name)}
                  </Button>
                ))}
              </div>
            </div>

            {problems.length > 0 && (
              <ul
                role="alert"
                className="list-disc pl-5 text-sm text-destructive"
              >
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Vista previa</p>
              <div
                aria-label="Vista previa"
                className="rounded-2xl bg-muted p-3 text-sm whitespace-pre-wrap"
              >
                {body.trim() ? previewTemplate(body) : "…"}
                {buttons.length > 0 && (
                  <div className="mt-3 flex gap-2">
                    {buttons.map((label) => (
                      <Badge key={label} variant="outline">
                        {label}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={template ? "Guardar cambios" : "Crear plantilla"}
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
