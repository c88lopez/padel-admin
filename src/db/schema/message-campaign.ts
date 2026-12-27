import { index, pgTable, text, timestamp, integer } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { club } from "./club"
import { messageTemplate } from "./message-template"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"

// A broadcast: one approved template sent from the organization's number and
// bot to groups and customers. The messages themselves, with their delivery status, live in the
// communications service, tagged with the campaign's id. The template's name is kept, since a template
// can be deleted after use.
export const messageCampaign = pgTable(
  "message_campaign",
  {
    // Chosen by the browser when the send dialog opens, so a repeated submit
    // is the same campaign and the service's idempotency keys hold.
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    // The club whose details fill the template, when it uses them.
    clubId: text("club_id").references(() => club.id, {
      onDelete: "set null",
    }),
    templateId: text("template_id").references(() => messageTemplate.id, {
      onDelete: "set null",
    }),
    templateName: text("template_name").notNull(),
    senderId: text("sender_id").notNull(),
    recipientCount: integer("recipient_count").notNull(),
    skippedCount: integer("skipped_count").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    index("message_campaign_organization_id_created_at_idx").on(
      t.organizationId,
      t.createdAt
    ),
    organizationIsolation(),
  ]
)

export type MessageCampaign = typeof messageCampaign.$inferSelect
