import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import {
  SYSTEM_PURPOSES,
  TEMPLATE_CATEGORIES,
  TEMPLATE_LANGUAGE,
  TEMPLATE_PURPOSES,
  TEMPLATE_STATUSES,
} from "@/lib/message-templates"
import type {
  TemplateCategory,
  TemplatePurpose,
  TemplateStatus,
} from "@/lib/message-templates"

// The organization's WhatsApp templates (src/lib/message-templates.ts). Meta
// reviews them per business account, which every club shares, so they belong
// to the organization. Their status and rejection reason mirror Meta's review.
export const messageTemplate = pgTable(
  "message_template",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    name: text("name").notNull(),
    purpose: text("purpose").$type<TemplatePurpose>().notNull(),
    category: text("category").$type<TemplateCategory>().notNull(),
    language: text("language").notNull().default(TEMPLATE_LANGUAGE),
    body: text("body").notNull(),
    status: text("status").$type<TemplateStatus>().notNull().default("draft"),
    rejectionReason: text("rejection_reason"),
    // The communications service's copy, once sent to review, and the name
    // Meta knows it by (lowercase, unique in the business account).
    serviceTemplateId: text("service_template_id"),
    metaName: text("meta_name"),
    submittedAt: timestamp("submitted_at"),
    // When the service last reported a status, so an older event that
    // arrives late doesn't undo a newer one.
    statusChangedAt: timestamp("status_changed_at"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    uniqueIndex("message_template_organization_id_name_unique").on(
      t.organizationId,
      sql`lower(btrim(${t.name}))`
    ),
    // One template per system purpose (the reservation reminder…).
    uniqueIndex("message_template_organization_id_system_purpose_unique")
      .on(t.organizationId, t.purpose)
      .where(
        sql`${t.purpose} IN (${sql.raw(SYSTEM_PURPOSES.map((p) => `'${p}'`).join(", "))})`
      ),
    uniqueIndex("message_template_service_template_id_unique").on(
      t.serviceTemplateId
    ),
    organizationIsolation(),
    oneOf("message_template_purpose_check", t.purpose, TEMPLATE_PURPOSES),
    oneOf("message_template_category_check", t.category, TEMPLATE_CATEGORIES),
    oneOf("message_template_status_check", t.status, TEMPLATE_STATUSES),
  ]
)

export type MessageTemplate = typeof messageTemplate.$inferSelect
