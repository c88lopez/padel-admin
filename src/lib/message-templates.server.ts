import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { messageTemplate } from "@/db/schema"
import type { MessageTemplate } from "@/db/schema"
import { AppError } from "@/lib/errors"
import {
  categoryFor,
  isSystemPurpose,
  SYSTEM_PURPOSES,
  SYSTEM_TEMPLATE_DEFAULTS,
  templateBodyErrors,
} from "@/lib/message-templates"
import type { TemplateCategory, TemplatePurpose } from "@/lib/message-templates"
import { organizationScope } from "@/lib/organization-scope.server"

// Data access for the organization's WhatsApp templates (no auth). Wrapped by
// message-templates.functions.ts. Every template starts as a draft; sending it
// to Meta's review comes with the communications service.

export type MessageTemplateRecord = Pick<
  MessageTemplate,
  | "id"
  | "name"
  | "purpose"
  | "category"
  | "body"
  | "status"
  | "rejectionReason"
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
  updatedAt: messageTemplate.updatedAt,
}

const toRecord = (row: Omit<MessageTemplateRecord, "system">) => ({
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

async function requireOrganizationTemplate(id: string) {
  const rows = await db
    .select(columns)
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
 * Meta reviews the new text again.
 */
export async function updateMessageTemplateRecord(
  id: string,
  input: MessageTemplateInput
): Promise<MessageTemplateRecord> {
  const current = await requireOrganizationTemplate(id)
  assertValidBody(input.body, current.purpose)
  try {
    const [updated] = await db
      .update(messageTemplate)
      .set({
        name: input.name,
        category: categoryFor(current.purpose, input.category),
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
  await db
    .delete(messageTemplate)
    .where(
      and(
        eq(messageTemplate.id, id),
        eq(messageTemplate.organizationId, organizationScope())
      )
    )
}
