/**
 * WhatsApp message templates: what they're for, the variables their text can
 * use, and how that text is checked, previewed and turned into Meta's format.
 * Pure, so the editor and the server share it. Meta reviews every template
 * before it can be sent (see communications.plan.md at the workspace root).
 */

export const TEMPLATE_PURPOSES = [
  "broadcast",
  "reservation_reminder",
  "reservation_cancelled_ack",
] as const
export type TemplatePurpose = (typeof TEMPLATE_PURPOSES)[number]

// Every organization has exactly one template for each of these, created on
// first use, editable but never deleted.
export const SYSTEM_PURPOSES = [
  "reservation_reminder",
  "reservation_cancelled_ack",
] as const satisfies readonly TemplatePurpose[]

export const TEMPLATE_CATEGORIES = ["marketing", "utility"] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

export const TEMPLATE_STATUSES = [
  "draft",
  "pending",
  "approved",
  "rejected",
  "paused",
  "disabled",
] as const
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number]

export const TEMPLATE_LANGUAGE = "es"

// Meta's limits for a template body.
export const TEMPLATE_BODY_MAX_LENGTH = 1024
export const TEMPLATE_NAME_MAX_LENGTH = 60

export const TEMPLATE_VARIABLES = [
  "cliente",
  "club",
  "direccion",
  "telefono_club",
  "fecha",
  "hora",
  "duracion",
  "espacio",
  "actividad",
  "reservado_por",
] as const
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number]

const CLUB_VARIABLES = [
  "cliente",
  "club",
  "direccion",
  "telefono_club",
] as const satisfies readonly TemplateVariable[]

// Filled from a club's profile, so a message using one is about that club.
export const CLUB_DETAILS: readonly TemplateVariable[] = [
  "club",
  "direccion",
  "telefono_club",
]

/** Whether a body needs a club to fill it in. */
export function usesClubDetails(body: string): boolean {
  return templateVariables(body).some((name) =>
    (CLUB_DETAILS as readonly string[]).includes(name)
  )
}

// The variables each purpose can fill: a broadcast isn't about a booking.
const PURPOSE_VARIABLES: Record<TemplatePurpose, readonly TemplateVariable[]> =
  {
    broadcast: CLUB_VARIABLES,
    reservation_reminder: TEMPLATE_VARIABLES,
    reservation_cancelled_ack: TEMPLATE_VARIABLES,
  }

export function variablesFor(
  purpose: TemplatePurpose
): readonly TemplateVariable[] {
  return PURPOSE_VARIABLES[purpose]
}

export const VARIABLE_LABELS: Record<TemplateVariable, string> = {
  cliente: "Nombre del cliente",
  club: "Nombre del club",
  direccion: "Dirección del club",
  telefono_club: "Teléfono del club",
  fecha: "Fecha de la reserva",
  hora: "Hora de la reserva",
  duracion: "Duración",
  espacio: "Pista o sala",
  actividad: "Actividad",
  reservado_por: "Quién hizo la reserva",
}

// Shown in the preview, and sent to Meta as the examples its review needs.
export const VARIABLE_EXAMPLES: Record<TemplateVariable, string> = {
  cliente: "Lucía Gómez",
  club: "Club Centro",
  direccion: "Av. Libertador 1234",
  telefono_club: "+54 11 5555 0000",
  fecha: "martes 16 de diciembre",
  hora: "19:00",
  duracion: "1 h 30 min",
  espacio: "Pista 2",
  actividad: "Pádel",
  reservado_por: "Ana Martínez",
}

export const PURPOSE_LABELS: Record<TemplatePurpose, string> = {
  broadcast: "Envío",
  reservation_reminder: "Recordatorio de reserva",
  reservation_cancelled_ack: "Cancelación recibida",
}

export const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  marketing: "Promoción",
  utility: "Servicio",
}

export const STATUS_LABELS: Record<TemplateStatus, string> = {
  draft: "Borrador",
  pending: "En revisión",
  approved: "Aprobada",
  rejected: "Rechazada",
  paused: "Pausada",
  disabled: "Desactivada",
}

export function isSystemPurpose(purpose: TemplatePurpose): boolean {
  return (SYSTEM_PURPOSES as readonly string[]).includes(purpose)
}

// Quick-reply buttons come with the purpose, not from the editor.
export function templateButtons(purpose: TemplatePurpose): readonly string[] {
  return purpose === "reservation_reminder" ? ["Confirmar", "Cancelar"] : []
}

// System templates are about a booking, so Meta files them as utility.
export function categoryFor(
  purpose: TemplatePurpose,
  chosen: TemplateCategory
): TemplateCategory {
  return isSystemPurpose(purpose) ? "utility" : chosen
}

export interface SystemTemplateDefault {
  purpose: (typeof SYSTEM_PURPOSES)[number]
  name: string
  body: string
}

export const SYSTEM_TEMPLATE_DEFAULTS: readonly SystemTemplateDefault[] = [
  {
    purpose: "reservation_reminder",
    name: "Recordatorio de reserva",
    body: "Hola {cliente}, te recordamos tu reserva en {club} ({direccion}): {fecha} a las {hora}, {duracion} en {espacio}. Reservado por {reservado_por}. ¿Confirmás tu asistencia?",
  },
  {
    purpose: "reservation_cancelled_ack",
    name: "Cancelación recibida",
    body: "Hola {cliente}, recibimos tu cancelación de la reserva del {fecha} a las {hora} en {club}. El club se va a comunicar con vos.",
  },
]

const TOKEN = /\{([^{}]*)\}/g

/** The variables a body uses, in order of first appearance. */
export function templateVariables(body: string): string[] {
  const seen: string[] = []
  for (const match of body.matchAll(TOKEN)) {
    const name = match[1].trim()
    if (!seen.includes(name)) seen.push(name)
  }
  return seen
}

/**
 * What's wrong with a body for the given purpose, in Spanish, or an empty
 * list. Follows Meta's rules: a known, allowed variable in each `{…}`, no
 * stray braces, and text before the first and after the last variable.
 */
export function templateBodyErrors(
  body: string,
  purpose: TemplatePurpose
): string[] {
  const errors: string[] = []
  const text = body.trim()
  if (!text) return ["El mensaje no puede estar vacío."]
  if (body.length > TEMPLATE_BODY_MAX_LENGTH)
    errors.push(
      `El mensaje no puede superar los ${TEMPLATE_BODY_MAX_LENGTH} caracteres.`
    )
  const allowed = variablesFor(purpose) as readonly string[]
  for (const name of templateVariables(text)) {
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name))
      errors.push(`La variable {${name}} no existe.`)
    else if (!allowed.includes(name))
      errors.push(`La variable {${name}} no se puede usar en este tipo.`)
  }
  if (/[{}]/.test(text.replace(TOKEN, "")))
    errors.push("Hay una llave { o } sin cerrar.")
  if (/^\{[^{}]*\}/.test(text))
    errors.push("El mensaje no puede empezar con una variable.")
  if (/\{[^{}]*\}$/.test(text))
    errors.push("El mensaje no puede terminar con una variable.")
  return errors
}

/** The body with every known variable replaced by its value. */
export function renderTemplate(
  body: string,
  values: Partial<Record<TemplateVariable, string>>
): string {
  return body.replace(TOKEN, (token, raw: string) => {
    const name = raw.trim() as TemplateVariable
    return values[name] ?? token
  })
}

export function previewTemplate(body: string): string {
  return renderTemplate(body, VARIABLE_EXAMPLES)
}

/**
 * Meta's positional form of a body: `{{1}}`, `{{2}}`… in order of first
 * appearance, with the variables in that order and their examples.
 */
export function toMetaBody(body: string): {
  text: string
  variables: TemplateVariable[]
  examples: string[]
} {
  const variables = templateVariables(body).filter((name) =>
    (TEMPLATE_VARIABLES as readonly string[]).includes(name)
  ) as TemplateVariable[]
  const text = body.replace(TOKEN, (token, raw: string) => {
    const index = variables.indexOf(raw.trim() as TemplateVariable)
    return index === -1 ? token : `{{${index + 1}}}`
  })
  return {
    text,
    variables,
    examples: variables.map((name) => VARIABLE_EXAMPLES[name]),
  }
}

/** The text to insert at the cursor for a variable chip. */
export function variableToken(name: TemplateVariable): string {
  return `{${name}}`
}

/**
 * The name Meta knows a template by: lowercase letters, digits and "_",
 * unique in the business account. The app's name, simplified, plus part of
 * the template's id, so renaming or two similar names never collide.
 */
export function metaTemplateName(name: string, id: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .replace(/_+$/, "")
  const suffix = id
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase()
    .slice(0, 8)
  return `${slug || "plantilla"}_${suffix}`
}

/** Only approved templates can be sent. */
export function isSendable(status: TemplateStatus): boolean {
  return status === "approved"
}
