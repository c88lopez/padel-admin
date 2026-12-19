import { index, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { oneOf } from "./checks"
import { customer } from "./customer"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { CONSENT_SOURCES, WHATSAPP_CONSENTS } from "@/lib/communications"
import type { ConsentSource, WhatsappConsent } from "@/lib/communications"

// The organization's Telegram bot, provisioned by the app's owners through
// the platform API, which registers it in the communications service (the
// row's id is the service's sender id). One per organization: its clubs share
// it. The token stays in the service; this keeps the username for links.
export const telegramBot = pgTable(
  "telegram_bot",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId().unique(),
    username: text("username").notNull(),
    label: text("label").notNull().default(""),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  () => [organizationIsolation()]
)

export type TelegramBot = typeof telegramBot.$inferSelect

// A customer reachable on Telegram: the private chat that linked them, by
// their personal link or by sharing their phone. A family on one Telegram
// account links several customers to the same chat. Consent belongs to the
// chat (the person typing), and is kept equal on its rows.
export const telegramContact = pgTable(
  "telegram_contact",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    botId: text("bot_id")
      .notNull()
      .references(() => telegramBot.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    consent: text("consent")
      .$type<WhatsappConsent>()
      .notNull()
      .default("unknown"),
    consentSource: text("consent_source")
      .$type<ConsentSource>()
      .notNull()
      .default("customer"),
    consentUpdatedByUserId: text("consent_updated_by_user_id").references(
      () => user.id,
      { onDelete: "set null" }
    ),
    consentChangedAt: timestamp("consent_changed_at").default(utcNow).notNull(),
    linkedAt: timestamp("linked_at").default(utcNow).notNull(),
  },
  (t) => [
    unique("telegram_contact_bot_id_customer_id_unique").on(
      t.botId,
      t.customerId
    ),
    index("telegram_contact_bot_id_chat_id_idx").on(t.botId, t.chatId),
    organizationIsolation(),
    oneOf("telegram_contact_consent_check", t.consent, WHATSAPP_CONSENTS),
    oneOf(
      "telegram_contact_consent_source_check",
      t.consentSource,
      CONSENT_SOURCES
    ),
  ]
)

export type TelegramContact = typeof telegramContact.$inferSelect
