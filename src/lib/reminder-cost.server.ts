import { and, count, eq, gte, isNull, lt, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { customer, reservation, whatsappContact } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { listActiveClubs } from "@/lib/organization-clubs.server"
import { addDays } from "@/lib/recurrence"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { todayInZone } from "@/lib/tz"
import { whatsappNumber } from "@/lib/whatsapp-numbers"
import { estimateCost } from "@/lib/whatsapp-pricing"
import type { CostEstimate } from "@/lib/whatsapp-pricing"

// How far back the reminder estimate looks: the last month of
// bookings stands in for the next one.
export const REMINDER_ESTIMATE_DAYS = 30

export interface ReminderCostEstimate extends CostEstimate {
  days: number
  // Bookings in the period that would get no reminder: no linked customer,
  // no valid phone, or an opted-out phone.
  withoutReminder: number
}

/** One club's bookings of the period: all of them, and per reachable phone. */
async function clubBookings(clubId: string) {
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
  const phones = await db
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
  return { bookings, phones }
}

/**
 * What a month of reservation reminders would cost the organization at Meta's
 * utility rate: one per booking of the last 30 days, in every club, whose
 * customer has a WhatsApp number that didn't opt out, as the reminder job will
 * pick them.
 */
export async function estimateReminderCost(): Promise<ReminderCostEstimate> {
  const perClub = await Promise.all(
    (await listActiveClubs()).map(({ id }) =>
      withClubScope(id, () => clubBookings(id))
    )
  )
  const bookings = perClub.reduce((sum, c) => sum + c.bookings, 0)
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const numbers = perClub
    .flatMap((c) => c.phones)
    .flatMap(({ phone, bookings: n }) => {
      const whatsapp = whatsappNumber(phone, defaultCountry)
      return whatsapp ? [{ whatsapp, count: n }] : []
    })
  const reminded = numbers.reduce((sum, n) => sum + n.count, 0)
  return {
    ...estimateCost(numbers, "utility"),
    days: REMINDER_ESTIMATE_DAYS,
    withoutReminder: bookings - reminded,
  }
}
