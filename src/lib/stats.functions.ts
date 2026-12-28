import { createServerFn } from "@tanstack/react-start"
import { and, count, eq, gte, inArray } from "drizzle-orm"
import { addDays, endOfMonth, format, startOfWeek, subMonths } from "date-fns"
import { es } from "date-fns/locale"
import { db } from "@/db"
import {
  space,
  customer,
  customerActivityProfile,
  reservation,
  sale,
  saleItem,
  product,
} from "@/db/schema"
import { currentClubId } from "@/lib/auth.server"
import { activityIdsProviding } from "@/lib/spaces.server"
import { listActivityRecords } from "@/lib/activities.server"
import { endTime } from "@/lib/classes"
import {
  busiestCourt,
  cumulativeCustomersByMonth,
  occupiedCourtsNow,
  reservationsPerDay,
  revenueByCategory,
  revenuePerDay,
  topProducts,
  topReservationCustomer,
  totalRevenue,
} from "@/lib/stats"
import type { DayBucket } from "@/lib/stats"

function currentWeek(now: Date): DayBucket[] {
  const start = startOfWeek(now, { weekStartsOn: 1 })
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i)
    return {
      date: format(d, "yyyy-MM-dd"),
      label: format(d, "EEE", { locale: es }),
    }
  })
}

export const getOverviewStats = createServerFn({ method: "GET" }).handler(
  async () => {
    const clubId = await currentClubId()
    const now = new Date()
    const days = currentWeek(now)
    const weekDates = days.map((d) => d.date)
    const todayStr = format(now, "yyyy-MM-dd")
    const nowMin = now.getHours() * 60 + now.getMinutes()

    const weekRes = await db
      .select({
        court: space.sortOrder,
        customerName: reservation.customerName,
        date: reservation.date,
        startTime: reservation.startTime,
        durationMinutes: reservation.durationMinutes,
        paymentStatus: reservation.paymentStatus,
      })
      .from(reservation)
      .innerJoin(space, eq(reservation.spaceId, space.id))
      .where(
        and(
          eq(reservation.clubId, clubId),
          inArray(reservation.date, weekDates)
        )
      )

    // Upcoming bookings whose customer said they can't come, until staff
    // delete, move or ask about them again.
    const [declinedRow] = await db
      .select({ value: count() })
      .from(reservation)
      .where(
        and(
          eq(reservation.clubId, clubId),
          eq(reservation.confirmationStatus, "declined"),
          gte(reservation.date, todayStr)
        )
      )

    // Only bookable spaces: a pilates studio isn't a free court.
    const bookingActivityIds = await activityIdsProviding(clubId, "bookings")
    const [activeCourtsRow] = await db
      .select({ value: count() })
      .from(space)
      .where(
        and(
          eq(space.clubId, clubId),
          eq(space.active, true),
          inArray(space.activityId, bookingActivityIds)
        )
      )

    const months = Array.from({ length: 7 }, (_, i) => {
      const d = subMonths(now, 6 - i)
      return { end: endOfMonth(d), label: format(d, "MMM", { locale: es }) }
    })
    // The organization's customers in an activity this club runs.
    const templateKeys = (await listActivityRecords(clubId))
      .filter((a) => a.active)
      .map((a) => a.templateKey)
    const customers = await db
      .selectDistinct({ id: customer.id, createdAt: customer.createdAt })
      .from(customer)
      .innerJoin(
        customerActivityProfile,
        eq(customerActivityProfile.customerId, customer.id)
      )
      .where(inArray(customerActivityProfile.templateKey, templateKeys))

    const weekly = reservationsPerDay(weekRes, days)
    const subscribers = cumulativeCustomersByMonth(customers, months)
    const subscribersTotal = subscribers.at(-1)?.subscribers ?? 0
    const subscribersGrowth =
      subscribersTotal - (subscribers[0]?.subscribers ?? 0)

    const today = weekRes
      .filter((r) => r.date === todayStr)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((r) => ({
        court: r.court,
        customerName: r.customerName,
        time: `${r.startTime} – ${endTime(r.startTime, r.durationMinutes)}`,
        paid: r.paymentStatus === "paid",
      }))

    return {
      courtsOccupiedNow: occupiedCourtsNow(weekRes, todayStr, nowMin),
      activeCourts: activeCourtsRow.value,
      weekly,
      weeklyTotal: weekly.reduce((s, d) => s + d.reservations, 0),
      subscribers,
      subscribersTotal,
      subscribersGrowth,
      today,
      todayTotal: today.length,
      declinedUpcoming: declinedRow.value,
    }
  }
)

export const getSalesStats = createServerFn({ method: "GET" }).handler(
  async () => {
    const clubId = await currentClubId()
    const now = new Date()
    const days = currentWeek(now)
    const weekDates = days.map((d) => d.date)

    const lines = await db
      .select({
        date: sale.date,
        saleId: saleItem.saleId,
        name: saleItem.name,
        quantity: saleItem.quantity,
        unitPrice: saleItem.unitPrice,
        category: product.category,
      })
      .from(saleItem)
      .innerJoin(sale, eq(saleItem.saleId, sale.id))
      .leftJoin(product, eq(saleItem.productId, product.id))
      .where(and(eq(sale.clubId, clubId), inArray(sale.date, weekDates)))

    const products = topProducts(lines, 5)
    const orders = new Set(lines.map((l) => l.saleId)).size

    return {
      dailyRevenue: revenuePerDay(lines, days),
      revenueByCategory: revenueByCategory(lines),
      topProducts: products,
      totalRevenue: totalRevenue(lines),
      totalOrders: orders,
      bestSeller: products.length > 0 ? products[0] : null,
    }
  }
)

export const getCustomerStats = createServerFn({ method: "GET" }).handler(
  async () => {
    const clubId = await currentClubId()
    const rows = await db
      .select({
        court: space.sortOrder,
        customerName: reservation.customerName,
        date: reservation.date,
        startTime: reservation.startTime,
        durationMinutes: reservation.durationMinutes,
        paymentStatus: reservation.paymentStatus,
      })
      .from(reservation)
      .innerJoin(space, eq(reservation.spaceId, space.id))
      .where(eq(reservation.clubId, clubId))

    return {
      topReservationCustomer: topReservationCustomer(rows),
      busiestCourt: busiestCourt(rows),
    }
  }
)
