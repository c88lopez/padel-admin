import { db } from "@/db"
import { whatsappContact } from "@/db/schema"
import type { ConsentSource, WhatsappConsent } from "@/lib/communications"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { phoneKey } from "@/lib/person-keys"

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
