import { and, eq, like } from "drizzle-orm"
import { db } from "@/db"
import { customer, whatsappContact } from "@/db/schema"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import type { ConsentSource, WhatsappConsent } from "@/lib/communications"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { phoneKey } from "@/lib/person-keys"
import { whatsappNumber } from "@/lib/whatsapp-numbers"

// WhatsApp consent per phone (no auth). Everyone with the same digits shares
// it, so changing it from one customer changes it for the family.

export async function setWhatsappConsent(
  phone: string,
  consent: WhatsappConsent,
  source: ConsentSource,
  userId: string | null
): Promise<void> {
  const key = phoneKey(phone)
  if (!key)
    throw new AppError(
      "errors.customer.phoneInvalid",
      "El teléfono tiene que tener números."
    )
  const now = new Date()
  const values = {
    consent,
    consentSource: source,
    consentUpdatedByUserId: userId,
    consentChangedAt: now,
  }
  await db
    .insert(whatsappContact)
    .values({ ...values, organizationId: organizationScope(), phoneKey: key })
    .onConflictDoUpdate({
      target: [whatsappContact.organizationId, whatsappContact.phoneKey],
      set: values,
    })
}

/**
 * The organization's customers whose phone is that number (international
 * digits, as WhatsApp and Telegram give it): a family shares one. Phones are
 * free text, so both sides go through whatsappNumber (Argentina's mobile 9
 * too).
 */
export async function customersWithPhone(
  digits: string
): Promise<{ id: string; fullName: string; phoneKey: string | null }[]> {
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const shared = whatsappNumber(`+${digits}`, defaultCountry) ?? digits
  const tail = shared.slice(-8)
  if (tail.length < 8) return []
  const candidates = await db
    .select({
      id: customer.id,
      fullName: customer.fullName,
      phone: customer.phone,
      phoneKey: customer.phoneKey,
    })
    .from(customer)
    .where(
      and(
        eq(customer.organizationId, organizationScope()),
        like(customer.phoneKey, `%${tail}`)
      )
    )
  return candidates
    .filter((c) => whatsappNumber(c.phone, defaultCountry) === shared)
    .map((c) => ({ id: c.id, fullName: c.fullName, phoneKey: c.phoneKey }))
}
