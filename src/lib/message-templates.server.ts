import { and, asc, eq, inArray, isNull, lte, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { messageTemplate } from "@/db/schema"
import type { MessageTemplate } from "@/db/schema"
import { AppError } from "@/lib/errors"
import * as service from "@/lib/communications-service.server"
import type { ServiceTemplate } from "@/lib/communications-service.server"
import {
  categoryFor,
  isSystemPurpose,
  metaTemplateName,
  SYSTEM_PURPOSES,
  SYSTEM_TEMPLATE_DEFAULTS,
  TEMPLATE_LANGUAGE,
  templateBodyErrors,
  templateButtons,
  toMetaBody,
} from "@/lib/message-templates"
import type {
  TemplateCategory,
  TemplatePurpose,
  TemplateStatus,
} from "@/lib/message-templates"
import { organizationScope } from "@/lib/organization-scope.server"
import { organizationWabaId } from "@/lib/whatsapp-senders.server"

// Data access for the organization's WhatsApp templates (no auth). Wrapped by
// message-templates.functions.ts. Every template starts as a draft; Enviar a
// revisión hands it to the communications service, which submits it to Meta,
// and Meta's verdict comes back as a template.status event
// (applyTemplateStatus). A template is sent by the service's id.

export type MessageTemplateRecord = Pick<
  MessageTemplate,
  | "id"
  | "name"
  | "purpose"
  | "category"
  | "body"
  | "status"
  | "rejectionReason"
  | "submittedAt"
  | "updatedAt"
> & { system: boolean }

export interface MessageTemplateInput {
  name: string
  category: TemplateCategory
  body: string
}

const NAME_UNIQUE = "message_template_organization_id_name_unique"

const columns = {
  id: messageTemplate.id,
  name: messageTemplate.name,
  purpose: messageTemplate.purpose,
  category: messageTemplate.category,
  body: messageTemplate.body,
  status: messageTemplate.status,
  rejectionReason: messageTemplate.rejectionReason,
  submittedAt: messageTemplate.submittedAt,
  updatedAt: messageTemplate.updatedAt,
}

const toRecord = (
  row: Omit<MessageTemplateRecord, "system">
): MessageTemplateRecord => ({
  ...row,
  system: isSystemPurpose(row.purpose),
})

function assertValidBody(body: string, purpose: TemplatePurpose): void {
  const [problem] = templateBodyErrors(body, purpose)
  if (problem) throw new AppError("errors.template.invalidBody", problem)
}

function nameTaken(error: unknown): boolean {
  const cause = (error as { cause?: { constraint?: string } }).cause
  return cause?.constraint === NAME_UNIQUE
}

const nameTakenError = () =>
  new AppError(
    "errors.template.nameTaken",
    "Ya existe una plantilla con ese nombre."
  )

/**
 * Creates the organization's system templates (the reservation reminder…)
 * that don't exist yet, with their default text. A broadcast already using a
 * default's name gets it with "(sistema)" appended instead.
 */
export async function ensureSystemTemplates(): Promise<void> {
  const organizationId = organizationScope()
  const existing = await db
    .select({ purpose: messageTemplate.purpose })
    .from(messageTemplate)
    .where(
      and(
        eq(messageTemplate.organizationId, organizationId),
        inArray(messageTemplate.purpose, [...SYSTEM_PURPOSES])
      )
    )
  const have = new Set(existing.map((r) => r.purpose))
  for (const template of SYSTEM_TEMPLATE_DEFAULTS) {
    if (have.has(template.purpose)) continue
    for (const name of [template.name, `${template.name} (sistema)`]) {
      const inserted = await db
        .insert(messageTemplate)
        .values({
          organizationId,
          name,
          purpose: template.purpose,
          category: "utility",
          body: template.body,
        })
        .onConflictDoNothing()
        .returning({ id: messageTemplate.id })
      if (inserted.length > 0) break
    }
  }
}

export async function listMessageTemplateRecords(): Promise<
  MessageTemplateRecord[]
> {
  await ensureSystemTemplates()
  const rows = await db
    .select(columns)
    .from(messageTemplate)
    .where(eq(messageTemplate.organizationId, organizationScope()))
    .orderBy(asc(messageTemplate.name))
  return rows.map(toRecord)
}

export async function requireOrganizationTemplate(id: string) {
  const rows = await db
    .select({
      ...columns,
      serviceTemplateId: messageTemplate.serviceTemplateId,
    })
    .from(messageTemplate)
    .where(
      and(
        eq(messageTemplate.id, id),
        eq(messageTemplate.organizationId, organizationScope())
      )
    )
    .limit(1)
  const row = rows.at(0)
  if (!row)
    throw new AppError(
      "errors.template.notFound",
      "Esa plantilla ya no existe."
    )
  return row
}

/** The organization's template for a system purpose, created if missing. */
export async function requireSystemTemplate(
  purpose: (typeof SYSTEM_PURPOSES)[number]
) {
  await ensureSystemTemplates()
  const rows = await db
    .select({ id: messageTemplate.id })
    .from(messageTemplate)
    .where(
      and(
        eq(messageTemplate.organizationId, organizationScope()),
        eq(messageTemplate.purpose, purpose)
      )
    )
  return requireOrganizationTemplate(rows.at(0)?.id ?? "")
}

/** A new broadcast template, as a draft. */
export async function createMessageTemplateRecord(
  input: MessageTemplateInput
): Promise<MessageTemplateRecord> {
  assertValidBody(input.body, "broadcast")
  try {
    const [created] = await db
      .insert(messageTemplate)
      .values({
        organizationId: organizationScope(),
        name: input.name,
        purpose: "broadcast",
        category: input.category,
        body: input.body,
      })
      .returning(columns)
    return toRecord(created)
  } catch (error) {
    if (nameTaken(error)) throw nameTakenError()
    throw error
  }
}

/**
 * Saves a template's name, category and text. An edit goes back to draft:
 * it can't be sent until Meta approves the new text, and the service's
 * status reports are ignored until it's sent to review again.
 */
export async function updateMessageTemplateRecord(
  id: string,
  input: MessageTemplateInput
): Promise<MessageTemplateRecord> {
  const current = await requireOrganizationTemplate(id)
  assertValidBody(input.body, current.purpose)
  const category = categoryFor(current.purpose, input.category)
  if (current.serviceTemplateId && category !== current.category)
    throw new AppError(
      "errors.template.categoryLocked",
      "La categoría de una plantilla ya enviada a revisión no se puede cambiar: creá otra."
    )
  try {
    const [updated] = await db
      .update(messageTemplate)
      .set({
        name: input.name,
        category,
        body: input.body,
        status: "draft",
        rejectionReason: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(messageTemplate.id, id),
          eq(messageTemplate.organizationId, organizationScope())
        )
      )
      .returning(columns)
    return toRecord(updated)
  } catch (error) {
    if (nameTaken(error)) throw nameTakenError()
    throw error
  }
}

export async function deleteMessageTemplateRecord(id: string): Promise<void> {
  const current = await requireOrganizationTemplate(id)
  if (isSystemPurpose(current.purpose))
    throw new AppError(
      "errors.template.system",
      "Esta plantilla la usa el sistema: se puede editar, pero no eliminar."
    )
  // From Meta first, so a failure leaves the template listed to retry.
  if (current.serviceTemplateId) {
    try {
      await service.deleteTemplate(
        organizationScope(),
        current.serviceTemplateId
      )
    } catch (error) {
      if (!(error instanceof service.ServiceError && error.status === 404))
        throw error
    }
  }
  await db
    .delete(messageTemplate)
    .where(
      and(
        eq(messageTemplate.id, id),
        eq(messageTemplate.organizationId, organizationScope())
      )
    )
}

const notSubmittable = () =>
  new AppError(
    "errors.template.notDraft",
    "La plantilla ya está en revisión o aprobada. Editala para enviar un texto nuevo."
  )

/**
 * Sends a draft to Meta's review through the service: the first time as a new
 * template, after that as an edit of the same one (Meta keeps its name).
 */
export async function submitMessageTemplateRecord(
  id: string
): Promise<MessageTemplateRecord> {
  const organizationId = organizationScope()
  const current = await requireOrganizationTemplate(id)
  if (current.status !== "draft") throw notSubmittable()
  assertValidBody(current.body, current.purpose)
  const wabaId = await organizationWabaId()
  if (!wabaId)
    throw new AppError(
      "errors.communications.noSender",
      "La organización todavía no tiene un número de WhatsApp configurado."
    )

  const meta = toMetaBody(current.body)
  const content = {
    category: current.category,
    body: meta.text,
    examples: meta.examples,
    buttons: [...templateButtons(current.purpose)],
  }
  const metaName = metaTemplateName(current.name, current.id)
  let submitted: ServiceTemplate
  try {
    submitted = current.serviceTemplateId
      ? await service
          .editTemplate(organizationId, current.serviceTemplateId, content)
          .catch(async (error: unknown) => {
            // Deleted on the service's side: submit it afresh.
            if (error instanceof service.ServiceError && error.status === 404)
              return service.createTemplate(organizationId, {
                ...content,
                wabaId,
                name: metaName,
                language: TEMPLATE_LANGUAGE,
              })
            throw error
          })
      : await service.createTemplate(organizationId, {
          ...content,
          wabaId,
          name: metaName,
          language: TEMPLATE_LANGUAGE,
        })
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw new AppError(
        "errors.template.submitRefused",
        `El servicio de mensajes rechazó la plantilla: ${error.message}`
      )
    throw error
  }

  const now = new Date()
  const [updated] = await db
    .update(messageTemplate)
    .set({
      serviceTemplateId: submitted.id,
      metaName: submitted.name,
      status: submitted.status,
      category: submitted.category,
      rejectionReason: submitted.rejectionReason,
      submittedAt: now,
      // The service's clock, like its events' occurredAt: an event it wrote
      // after this version still counts as newer, whatever padel-admin's
      // clock says.
      statusChangedAt: new Date(submitted.updatedAt),
      updatedAt: now,
    })
    .where(
      and(
        eq(messageTemplate.id, id),
        eq(messageTemplate.organizationId, organizationId)
      )
    )
    .returning(columns)
  return toRecord(updated)
}

export interface TemplateStatusUpdate {
  serviceTemplateId: string
  status: Exclude<TemplateStatus, "draft">
  category: TemplateCategory
  rejectionReason: string | null
  at: Date
}

/**
 * Applies the status the service reports for a template: Meta's review, or a
 * later pause or recategorization. Ignored for a template edited since (a
 * draft again) and for a report older than the last one applied, since events
 * can arrive late or out of order. "unknown" when no template has that
 * service id yet: the event can beat the save of a submission.
 */
export async function applyTemplateStatus(
  update: TemplateStatusUpdate
): Promise<"applied" | "ignored" | "unknown"> {
  const changed = await db
    .update(messageTemplate)
    .set({
      status: update.status,
      category: update.category,
      rejectionReason:
        update.status === "rejected" ? update.rejectionReason : null,
      statusChangedAt: update.at,
    })
    .where(
      and(
        eq(messageTemplate.organizationId, organizationScope()),
        eq(messageTemplate.serviceTemplateId, update.serviceTemplateId),
        ne(messageTemplate.status, "draft"),
        or(
          isNull(messageTemplate.statusChangedAt),
          lte(messageTemplate.statusChangedAt, update.at)
        )
      )
    )
    .returning({ id: messageTemplate.id })
  if (changed.length > 0) return "applied"
  const known = await db
    .select({ id: messageTemplate.id })
    .from(messageTemplate)
    .where(
      and(
        eq(messageTemplate.organizationId, organizationScope()),
        eq(messageTemplate.serviceTemplateId, update.serviceTemplateId)
      )
    )
  return known.length > 0 ? "ignored" : "unknown"
}

/** Actualizar estado: asks the service for the template's status now. */
export async function refreshMessageTemplateStatus(
  id: string
): Promise<MessageTemplateRecord> {
  const current = await requireOrganizationTemplate(id)
  if (current.serviceTemplateId && current.status !== "draft") {
    const found = await service.getTemplate(
      organizationScope(),
      current.serviceTemplateId
    )
    await applyTemplateStatus({
      serviceTemplateId: found.id,
      status: found.status,
      category: found.category,
      rejectionReason: found.rejectionReason,
      at: new Date(found.updatedAt),
    })
  }
  const [fresh] = await db
    .select(columns)
    .from(messageTemplate)
    .where(
      and(
        eq(messageTemplate.id, id),
        eq(messageTemplate.organizationId, organizationScope())
      )
    )
  return toRecord(fresh)
}
