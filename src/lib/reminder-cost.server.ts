import { and, count, eq, gte, isNull, lt, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { customer, reservation, whatsappContact } from "@/db/schema"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { addDays } from "@/lib/recurrence"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { todayInZone } from "@/lib/tz"
import { whatsappNumber } from "@/lib/whatsapp-numbers"
import { estimateCost } from "@/lib/whatsapp-pricing"
import type { CostEstimate } from "@/lib/whatsapp-pricing"

// How far back the reminder estimate looks: the club's last month of
// bookings stands in for the next one.
export const REMINDER_ESTIMATE_DAYS = 30

export interface ReminderCostEstimate extends CostEstimate {
  days: number
  // Bookings in the period that would get no reminder: no linked customer,
  // no valid phone, or an opted-out phone.
  withoutReminder: number
}

/**
 * What a month of reservation reminders would cost the club at Meta's
 * utility rate: one per booking of the last 30 days whose customer has a
 * WhatsApp number that didn't opt out, as the reminder job will pick them.
 */
export async function estimateReminderCost(
  clubId: string
): Promise<ReminderCostEstimate> {
  // The club's today, not the database's: they differ around midnight.
  const today = todayInZone(
    (await getReservationSettingsRecord(clubId)).timezone
  )
  const inPeriod = and(
    eq(reservation.clubId, clubId),
    gte(reservation.date, addDays(today, -REMINDER_ESTIMATE_DAYS)),
    lt(reservation.date, today)
  )
  const [{ bookings }] = await db
    .select({ bookings: count() })
    .from(reservation)
    .where(inPeriod)
  const rows = await db
    .select({ phone: customer.phone, bookings: count() })
    .from(reservation)
    .innerJoin(customer, eq(customer.id, reservation.customerId))
    .leftJoin(
      whatsappContact,
      and(
        eq(whatsappContact.organizationId, customer.organizationId),
        eq(whatsappContact.phoneKey, customer.phoneKey)
      )
    )
    .where(
      and(
        inPeriod,
        or(
          isNull(whatsappContact.consent),
          ne(whatsappContact.consent, "opted_out")
        )
      )
    )
    .groupBy(customer.phone)
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const numbers = rows.flatMap(({ phone, bookings: n }) => {
    const whatsapp = whatsappNumber(phone, defaultCountry)
    return whatsapp ? [{ whatsapp, count: n }] : []
  })
  const estimate = estimateCost(numbers, "utility")
  const reminded = numbers.reduce((sum, n) => sum + n.count, 0)
  return {
    ...estimate,
    days: REMINDER_ESTIMATE_DAYS,
    withoutReminder: bookings - reminded,
  }
}
