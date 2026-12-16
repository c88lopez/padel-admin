import { pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { CONSENT_SOURCES, WHATSAPP_CONSENTS } from "@/lib/communications"
import type { ConsentSource, WhatsappConsent } from "@/lib/communications"

// WhatsApp consent per phone (its digits, like customer.phone_key), not per
// customer: a family can share a phone, and an opt-out reply comes from a
// number that may belong to nobody in the database yet. A phone without a row
// hasn't answered ("unknown").
export const whatsappContact = pgTable(
  "whatsapp_contact",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    phoneKey: text("phone_key").notNull(),
    consent: text("consent").$type<WhatsappConsent>().notNull(),
    // Who set it last: the customer by replying, or a staff user.
    consentSource: text("consent_source").$type<ConsentSource>().notNull(),
    consentUpdatedByUserId: text("consent_updated_by_user_id").references(
      () => user.id,
      { onDelete: "set null" }
    ),
    consentChangedAt: timestamp("consent_changed_at").default(utcNow).notNull(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    unique("whatsapp_contact_organization_id_phone_key_unique").on(
      t.organizationId,
      t.phoneKey
    ),
    organizationIsolation(),
    oneOf("whatsapp_contact_consent_check", t.consent, WHATSAPP_CONSENTS),
    oneOf(
      "whatsapp_contact_consent_source_check",
      t.consentSource,
      CONSENT_SOURCES
    ),
  ]
)
