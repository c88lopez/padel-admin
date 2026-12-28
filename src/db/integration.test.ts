import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { and, eq, inArray, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import type { NodePgDatabase } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Client, Pool } from "pg"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import * as schema from "@/db/schema"
import {
  activity,
  classSeries,
  club,
  clubMember,
  clubReservationSettings,
  clubSettings,
  customerActivityProfile,
  coach,
  coachActivity,
  coachClass,
  coachClassAttendee,
  space,
  customer,
  reservation,
  reservationSeries,
  sale,
  saleItem,
  clubProduct,
  product,
  tournament,
  user,
} from "@/db/schema"
import { bypassRlsForProcess } from "@/db/tenant"
import { DEFAULT_ORGANIZATION_ID } from "@/lib/organizations"
import { DEFAULT_RESERVATION_SETTINGS } from "@/lib/reservation-settings"
import { DEFAULT_APP_SETTINGS } from "@/lib/app-settings"
import { findOverlap } from "@/lib/reservation-overlap"
import { classStatus } from "@/lib/classes"
import type { RecurrenceRule } from "@/lib/recurrence"
import type { ClassSeriesEdit } from "@/lib/class-series-edit.server"
import type { Actor } from "@/lib/users"
import type * as TelegramServer from "@/lib/telegram.server"
import type * as ConversationsServer from "@/lib/conversations.server"
import type * as ConversationInbound from "@/lib/conversation-inbound.server"
import type * as ConversationReplies from "@/lib/conversation-replies.server"
import type * as CustomerAssistant from "@/lib/ai/customer-assistant.server"
import type * as WhatsappInbound from "@/lib/whatsapp-inbound.server"

// Integration tests that exercise the real schema/migrations against a live
// Postgres. They only run when DATABASE_URL_TEST points at a throwaway database
// (the CI `integration` job provides one); otherwise the suite is skipped so the
// default `bun run test` needs no database.
const TEST_URL = process.env.DATABASE_URL_TEST

// Every query crosses the LAN, and some reads visit each club the tests made.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

// The `*.server.ts` helpers exercised in the tenant-isolation block import the
// app's shared `@/db`, which reads `DATABASE_URL`. Point it at the same
// throwaway database as our direct connection so both see identical data.
if (TEST_URL) process.env.DATABASE_URL = TEST_URL

// Fixtures and the helpers under test act on several clubs, so they see past
// row-level security: the direct connection with session settings, the app's
// `@/db` through the process scope. Both put new rows in the default
// organization (migration 0026). The "row-level security" block checks the
// policies themselves, without either.
const BYPASS_RLS = `-c app.bypass_rls=on -c app.organization_id=${DEFAULT_ORGANIZATION_ID}`
bypassRlsForProcess(DEFAULT_ORGANIZATION_ID)

// Default club seeded by migration 0004; all domain rows are scoped to it.
const CLUB_ID = "00000000-0000-0000-0000-000000000001"
// A second club used to prove cross-tenant isolation.
const CLUB_B_ID = "00000000-0000-0000-0000-0000000000b2"
// Two fixed courts for this club, created in beforeAll.
const COURT1_ID = "00000000-0000-0000-0000-0000000c0001"
const COURT2_ID = "00000000-0000-0000-0000-0000000c0002"
// A court that belongs to the second club.
const COURT_B_ID = "00000000-0000-0000-0000-0000000c00b1"

// A phone no other coach of the organization has.
function uniquePhone(): string {
  return `+54 9 ${randomUUID().replace(/\D/g, "").slice(0, 12)}`
}

describe.skipIf(!TEST_URL)("database integration", () => {
  let pool: Pool
  let db: NodePgDatabase<typeof schema>

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_URL, options: BYPASS_RLS })
    db = drizzle(pool, { schema })
    await migrate(db, { migrationsFolder: "drizzle" })
    await db
      .insert(club)
      .values({ id: CLUB_ID, name: "Default Club", slug: "default" })
      .onConflictDoNothing()
    await db
      .insert(space)
      .values([
        {
          id: COURT1_ID,
          name: "Court 1",
          type: "court",
          indoor: true,
          active: true,
          sortOrder: 1,
          clubId: CLUB_ID,
        },
        {
          id: COURT2_ID,
          name: "Court 2",
          type: "court",
          indoor: true,
          active: true,
          sortOrder: 2,
          clubId: CLUB_ID,
        },
      ])
      .onConflictDoNothing()
    await db
      .insert(clubReservationSettings)
      .values({ clubId: CLUB_ID, ...DEFAULT_RESERVATION_SETTINGS })
      .onConflictDoNothing()

    // Second club + its own court, for tenant-isolation checks.
    await db
      .insert(club)
      .values({ id: CLUB_B_ID, name: "Second Club", slug: "second-club" })
      .onConflictDoNothing()
    await db
      .insert(space)
      .values({
        id: COURT_B_ID,
        name: "B Court",
        type: "court",
        indoor: true,
        active: true,
        sortOrder: 1,
        clubId: CLUB_B_ID,
      })
      .onConflictDoNothing()
  })

  afterAll(async () => {
    await pool.end()
  })

  beforeEach(async () => {
    await db.delete(saleItem)
    await db.delete(sale)
    await db.delete(clubProduct)
    await db.delete(product)
    await db.delete(coachClass)
    await db.delete(coach)
    await db.delete(reservation)
    await db.delete(customer)
    await db.delete(tournament)
    await db.delete(user)
  })

  function tournamentValues(clubId: string, name: string) {
    return {
      name,
      date: "2030-01-01",
      category: "C6",
      format: "round_robin",
      maxTeams: 8,
      clubId,
    }
  }
  const INSERT_TOURNAMENT =
    "INSERT INTO tournament (id, name, date, category, format, max_teams, club_id, created_at) VALUES ($1, 'X', '2030-01-01', 'C6', 'round_robin', 8, $2, now())"

  describe("customers", () => {
    it("supports create / list / update / delete", async () => {
      const [created] = await db
        .insert(customer)
        .values({
          fullName: "Test Customer",
          email: "tp@test.dev",
          phone: "+54 9 11 5000 0000",
          gender: "Male",
        })
        .returning()
      expect(created.id).toBeTruthy()

      expect(await db.select().from(customer)).toHaveLength(1)

      expect(created.birthDate).toBeNull()
      await db
        .update(customer)
        .set({ birthDate: "1995-04-20" })
        .where(eq(customer.id, created.id))
      const [updated] = await db
        .select()
        .from(customer)
        .where(eq(customer.id, created.id))
      expect(updated.birthDate).toBe("1995-04-20")

      await db.delete(customer).where(eq(customer.id, created.id))
      expect(await db.select().from(customer)).toHaveLength(0)
    })

    it("rejects a gender outside GENDERS", async () => {
      await expect(
        db.insert(customer).values({
          fullName: "Test Customer",
          email: "tp@test.dev",
          phone: "+54 9 11 5000 0000",
          gender: sql`'Other'`,
        })
      ).rejects.toMatchObject({
        cause: { constraint: "customer_gender_check" },
      })
    })
  })

  // A staff user to record as who made a booking or sale.
  async function insertStaff(name = "Front Desk"): Promise<Actor> {
    const [created] = await db
      .insert(user)
      .values({
        id: randomUUID(),
        name,
        email: `${randomUUID()}@test.dev`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning()
    return { userId: created.id, name: created.name }
  }

  describe("users", () => {
    function newUser(email: string) {
      return {
        id: randomUUID(),
        name: "Test User",
        email,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    }

    it("applies role and status defaults", async () => {
      const [created] = await db
        .insert(user)
        .values(newUser("defaults@test.dev"))
        .returning()
      expect(created.role).toBe("Front Desk")
      expect(created.status).toBe("active")
    })

    it("enforces a unique email", async () => {
      await db.insert(user).values(newUser("dup@test.dev"))
      await expect(
        db.insert(user).values(newUser("dup@test.dev"))
      ).rejects.toThrow()
    })

    it("rejects a role or status outside the app's lists", async () => {
      const [created] = await db
        .insert(user)
        .values(newUser("check@test.dev"))
        .returning()
      await expect(
        db
          .update(user)
          .set({ role: sql`'Superuser'` })
          .where(eq(user.id, created.id))
      ).rejects.toMatchObject({ cause: { constraint: "user_role_check" } })
      await expect(
        db
          .update(user)
          .set({ status: sql`'banned'` })
          .where(eq(user.id, created.id))
      ).rejects.toMatchObject({ cause: { constraint: "user_status_check" } })
    })
  })

  describe("user clubs (club-members.server)", () => {
    async function newClubUser(email: string, clubIds: string[]) {
      const { setMemberships } = await import("@/lib/club-members.server")
      const id = randomUUID()
      await db.insert(user).values({
        id,
        name: "Club User",
        email,
        emailVerified: true,
        role: "Manager",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await setMemberships(id, clubIds)
      return id
    }

    it("keeps the given order, so the first club is the default", async () => {
      const { listMemberClubIds } = await import("@/lib/club-members.server")
      const id = await newClubUser("order@test.dev", [CLUB_B_ID, CLUB_ID])
      expect(await listMemberClubIds(id)).toEqual([CLUB_B_ID, CLUB_ID])
    })

    it("keeps existing clubs in place when the list is set again", async () => {
      const { listMemberClubIds, setMemberships } =
        await import("@/lib/club-members.server")
      const id = await newClubUser("keep@test.dev", [CLUB_B_ID])
      await setMemberships(id, [CLUB_ID, CLUB_B_ID])
      expect(await listMemberClubIds(id)).toEqual([CLUB_B_ID, CLUB_ID])
      await setMemberships(id, [CLUB_ID])
      expect(await listMemberClubIds(id)).toEqual([CLUB_ID])
    })

    it("refuses to delete a club while a member belongs to no other club", async () => {
      const { createClubRecord, deleteClubRecord, getClubRecord } =
        await import("@/lib/clubs.server")
      const { listMemberClubIds } = await import("@/lib/club-members.server")
      const doomed = await createClubRecord({
        name: "Doomed Club",
        status: "active",
      })
      const onlyThere = await newClubUser("only@test.dev", [doomed.id])
      const alsoElsewhere = await newClubUser("also@test.dev", [
        doomed.id,
        CLUB_ID,
      ])

      await expect(deleteClubRecord(doomed.id)).rejects.toThrow(
        /cannot be deleted while 1 member/
      )
      expect(await getClubRecord(doomed.id)).not.toBeNull()
      expect(await listMemberClubIds(onlyThere)).toEqual([doomed.id])

      await db.delete(user).where(eq(user.id, onlyThere))
      await deleteClubRecord(doomed.id)
      expect(await getClubRecord(doomed.id)).toBeNull()
      expect(await listMemberClubIds(alsoElsewhere)).toEqual([CLUB_ID])
    })
  })

  describe("reservation conflicts", () => {
    const day = "2026-01-15"

    async function book(spaceId: string, startTime: string, duration: number) {
      await db.insert(reservation).values({
        spaceId,
        customerName: "Booked Customer",
        bookedBy: "Front Desk",
        date: day,
        startTime,
        durationMinutes: duration,
        paymentStatus: "paid",
        clubId: CLUB_ID,
      })
    }

    async function sameCourtSlots(spaceId: string) {
      return db
        .select()
        .from(reservation)
        .where(and(eq(reservation.spaceId, spaceId), eq(reservation.date, day)))
    }

    it("flags an overlapping booking on the same court", async () => {
      await book(COURT1_ID, "10:00", 60)
      const conflict = findOverlap(
        { startTime: "10:30", durationMinutes: 60 },
        await sameCourtSlots(COURT1_ID)
      )
      expect(conflict).toBeDefined()
    })

    it("allows back-to-back bookings whose edges touch", async () => {
      await book(COURT1_ID, "10:00", 60)
      const conflict = findOverlap(
        { startTime: "11:00", durationMinutes: 60 },
        await sameCourtSlots(COURT1_ID)
      )
      expect(conflict).toBeUndefined()
    })

    it("does not flag a booking on a different court", async () => {
      await book(COURT1_ID, "10:00", 60)
      const conflict = findOverlap(
        { startTime: "10:00", durationMinutes: 60 },
        await sameCourtSlots(COURT2_ID)
      )
      expect(conflict).toBeUndefined()
    })
  })

  describe("who booked or sold (reservations.server, sales.server)", () => {
    it("shows the user's current name, or the saved one once they're deleted", async () => {
      const { listReservationRecords } =
        await import("@/lib/reservations.server")
      const { listSaleRecords } = await import("@/lib/sales.server")
      const staff = await insertStaff("Ana Front")
      await db.insert(reservation).values({
        spaceId: COURT1_ID,
        customerName: "Booked Customer",
        bookedBy: staff.name,
        bookedByUserId: staff.userId,
        date: "2026-01-20",
        startTime: "10:00",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId: CLUB_ID,
      })
      await db.insert(sale).values({
        date: "2026-01-20",
        soldBy: staff.name,
        soldByUserId: staff.userId,
        clubId: CLUB_ID,
      })
      const names = async () => [
        (await listReservationRecords(CLUB_ID)).map((r) => r.bookedBy),
        (await listSaleRecords(CLUB_ID, 24)).map((s) => s.soldBy),
      ]

      await db
        .update(user)
        .set({ name: "Ana Renamed" })
        .where(eq(user.id, staff.userId))
      expect(await names()).toEqual([["Ana Renamed"], ["Ana Renamed"]])

      await db.delete(user).where(eq(user.id, staff.userId))
      expect(await names()).toEqual([["Ana Front"], ["Ana Front"]])
      const [kept] = await db.select().from(reservation)
      expect(kept.bookedByUserId).toBeNull()
    })
  })

  describe("reservation settings", () => {
    it("round-trips the jsonb hours and updates rule columns", async () => {
      const [row] = await db
        .select()
        .from(clubReservationSettings)
        .where(eq(clubReservationSettings.clubId, CLUB_ID))
      expect(row.timezone).toBe(DEFAULT_RESERVATION_SETTINGS.timezone)
      expect(row.hours.sun.closed).toBe(true)

      await db
        .update(clubReservationSettings)
        .set({ minAdvanceHours: 6, maxAdvanceDays: 14 })
        .where(eq(clubReservationSettings.clubId, CLUB_ID))
      const [updated] = await db
        .select()
        .from(clubReservationSettings)
        .where(eq(clubReservationSettings.clubId, CLUB_ID))
      expect(updated.minAdvanceHours).toBe(6)
      expect(updated.maxAdvanceDays).toBe(14)
    })
  })

  describe("club settings (app-settings.server)", () => {
    const loadServer = () => import("@/lib/app-settings.server")
    let server: Awaited<ReturnType<typeof loadServer>>

    beforeAll(async () => {
      server = await loadServer()
    })

    beforeEach(async () => {
      await db.delete(clubSettings)
    })

    it("returns the defaults for a club that never saved any", async () => {
      expect(await server.getAppSettingsRecord(CLUB_ID)).toEqual(
        DEFAULT_APP_SETTINGS
      )
    })

    it("saves a section and keeps the others", async () => {
      const general = { ...DEFAULT_APP_SETTINGS.general, phone: "555-0101" }
      await server.updateAppSettingsRecord(CLUB_ID, { general })
      const security = {
        ...DEFAULT_APP_SETTINGS.security,
        passwordMinLength: 12,
      }
      const saved = await server.updateAppSettingsRecord(CLUB_ID, { security })

      expect(saved.general.phone).toBe("555-0101")
      expect(saved.security.passwordMinLength).toBe(12)
      expect(saved.notifications).toEqual(DEFAULT_APP_SETTINGS.notifications)
      expect(await server.getAppSettingsRecord(CLUB_ID)).toEqual(saved)
    })

    it("round-trips the notifications jsonb", async () => {
      const notifications = {
        ...DEFAULT_APP_SETTINGS.notifications,
        channels: { email: false },
        inApp: { ...DEFAULT_APP_SETTINGS.notifications.inApp, lowStock: false },
      }
      await server.updateAppSettingsRecord(CLUB_ID, { notifications })
      expect(
        (await server.getAppSettingsRecord(CLUB_ID)).notifications
      ).toEqual(notifications)
    })

    it("saves the sale edit window", async () => {
      await server.updateAppSettingsRecord(CLUB_ID, {
        sales: { editWindowHours: 72 },
      })
      const saved = await server.getAppSettingsRecord(CLUB_ID)
      expect(saved.sales).toEqual({ editWindowHours: 72 })
      expect(saved.general).toEqual(DEFAULT_APP_SETTINGS.general)
    })

    it("keeps each club's settings apart", async () => {
      await server.updateAppSettingsRecord(CLUB_ID, {
        general: { ...DEFAULT_APP_SETTINGS.general, phone: "555-0101" },
      })
      expect((await server.getAppSettingsRecord(CLUB_B_ID)).general.phone).toBe(
        DEFAULT_APP_SETTINGS.general.phone
      )
    })
  })

  describe("inventory (products.server, sales.server)", () => {
    const ORG = DEFAULT_ORGANIZATION_ID

    async function addNew(
      clubId: string,
      name: string,
      opts: {
        price?: number | null
        clubPrice?: number | null
        stock?: number
      } = {}
    ) {
      const { addClubProductRecord } = await import("@/lib/products.server")
      return addClubProductRecord(ORG, clubId, {
        product: {
          name,
          category: "Drinks",
          cost: 0.4,
          price: opts.price ?? null,
        },
        price: opts.clubPrice ?? null,
        stock: opts.stock ?? 10,
        lowStockThreshold: 2,
      })
    }

    it("shares one product between two clubs, each with its own price", async () => {
      const { listClubProductRows } = await import("@/lib/products.server")
      const a = await addNew(CLUB_ID, "Agua", { price: 1 })
      // Another spelling of the same name reuses the product.
      const b = await addNew(CLUB_B_ID, "  agua ", { clubPrice: 1.5 })
      expect(b.productId).toBe(a.productId)
      expect(await db.select().from(product)).toHaveLength(1)

      const [inA] = await listClubProductRows(ORG, CLUB_ID)
      const [inB] = await listClubProductRows(ORG, CLUB_B_ID)
      expect(inA).toMatchObject({
        name: "Agua",
        defaultPrice: 1,
        price: null,
        effectivePrice: 1,
      })
      expect(inB).toMatchObject({ price: 1.5, effectivePrice: 1.5 })
    })

    it("refuses adding a product the club already carries", async () => {
      const { addClubProductRecord } = await import("@/lib/products.server")
      const row = await addNew(CLUB_ID, "Grip", { price: 4 })
      await expect(
        addClubProductRecord(ORG, CLUB_ID, {
          productId: row.productId,
          stock: 1,
          lowStockThreshold: 1,
        })
      ).rejects.toThrow("errors.product.alreadyInClub")
    })

    it("snapshots the effective price and cost on a sale, and decrements stock", async () => {
      const { createSaleRecord } = await import("@/lib/sales.server")
      const { updateClubProductRecord, updateProductRecord } =
        await import("@/lib/products.server")
      const row = await addNew(CLUB_ID, "Energy Drink", {
        price: 2,
        clubPrice: 2.5,
      })

      const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
        date: "2026-02-01",
        items: [{ clubProductId: row.id, quantity: 3 }],
      })
      const [line] = await db
        .select()
        .from(saleItem)
        .where(eq(saleItem.saleId, created.id))
      expect(line).toMatchObject({
        clubProductId: row.id,
        productId: row.productId,
        name: "Energy Drink",
        quantity: 3,
        unitPrice: 2.5,
        unitCost: 0.4,
      })
      const [after] = await db
        .select()
        .from(clubProduct)
        .where(eq(clubProduct.id, row.id))
      expect(after.stock).toBe(7)

      // Later price, cost and name changes leave the sale alone.
      await updateClubProductRecord(CLUB_ID, row.id, {
        price: 3,
        stock: 7,
        lowStockThreshold: 2,
      })
      await updateProductRecord(ORG, CLUB_ID, row.productId, {
        name: "Energy Drink XL",
        category: "Drinks",
        cost: 0.9,
        price: 2,
      })
      const [unchanged] = await db
        .select()
        .from(saleItem)
        .where(eq(saleItem.saleId, created.id))
      expect(unchanged).toMatchObject({
        name: "Energy Drink",
        unitPrice: 2.5,
        unitCost: 0.4,
      })
    })

    it("refuses selling a product without a price, or more than the stock", async () => {
      const { createSaleRecord } = await import("@/lib/sales.server")
      const unpriced = await addNew(CLUB_ID, "Mystery")
      await expect(
        createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: unpriced.id, quantity: 1 }],
        })
      ).rejects.toThrow("errors.sale.missingPrice")

      const racket = await addNew(CLUB_ID, "Racket", { price: 100, stock: 2 })
      await expect(
        createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [
            { clubProductId: racket.id, quantity: 2 },
            { clubProductId: racket.id, quantity: 1 },
          ],
        })
      ).rejects.toThrow("errors.sale.insufficientStock")
      expect(await db.select().from(sale)).toHaveLength(0)
      const [kept] = await db
        .select()
        .from(clubProduct)
        .where(eq(clubProduct.id, racket.id))
      expect(kept.stock).toBe(2)
    })

    describe("editing a sale", () => {
      const lineOf = async (saleId: string) =>
        db
          .select()
          .from(saleItem)
          .where(eq(saleItem.saleId, saleId))
          .orderBy(saleItem.name)
      const stockOf = async (id: string) =>
        (await db.select().from(clubProduct).where(eq(clubProduct.id, id)))[0]
          .stock

      it("replaces the date and lines, keeps sold prices and moves stock by the difference", async () => {
        const { createSaleRecord, updateSaleRecord } =
          await import("@/lib/sales.server")
        const { updateClubProductRecord } =
          await import("@/lib/products.server")
        const drink = await addNew(CLUB_ID, "Drink", { price: 2 })
        const balls = await addNew(CLUB_ID, "Balls", { price: 6 })
        const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: drink.id, quantity: 3 }],
        })
        await updateClubProductRecord(CLUB_ID, drink.id, {
          price: 5,
          stock: 7,
          lowStockThreshold: 2,
        })

        await updateSaleRecord(CLUB_ID, created.id, 24, {
          date: "2026-02-02",
          items: [
            { clubProductId: drink.id, quantity: 1 },
            { clubProductId: balls.id, quantity: 2 },
          ],
        })

        const [edited] = await db
          .select()
          .from(sale)
          .where(eq(sale.id, created.id))
        expect(edited.date).toBe("2026-02-02")
        expect(await lineOf(created.id)).toMatchObject([
          { name: "Balls", quantity: 2, unitPrice: 6 },
          // Sold at 2 before the club's price went to 5.
          { name: "Drink", quantity: 1, unitPrice: 2 },
        ])
        expect(await stockOf(drink.id)).toBe(9)
        expect(await stockOf(balls.id)).toBe(8)
      })

      it("counts the sale's own quantities as stock", async () => {
        const { createSaleRecord, updateSaleRecord } =
          await import("@/lib/sales.server")
        const racket = await addNew(CLUB_ID, "Racket", { price: 90, stock: 3 })
        const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: racket.id, quantity: 2 }],
        })

        await updateSaleRecord(CLUB_ID, created.id, 24, {
          date: "2026-02-01",
          items: [{ clubProductId: racket.id, quantity: 3 }],
        })
        expect(await stockOf(racket.id)).toBe(0)

        await expect(
          updateSaleRecord(CLUB_ID, created.id, 24, {
            date: "2026-02-01",
            items: [{ clubProductId: racket.id, quantity: 4 }],
          })
        ).rejects.toThrow("errors.sale.insufficientStock")
        expect(await stockOf(racket.id)).toBe(0)
        expect((await lineOf(created.id))[0].quantity).toBe(3)
      })

      it("refuses once the window is over, or when the club allows no edits", async () => {
        const { createSaleRecord, listSaleRecords, updateSaleRecord } =
          await import("@/lib/sales.server")
        const drink = await addNew(CLUB_ID, "Drink", { price: 2 })
        const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: drink.id, quantity: 1 }],
        })
        const edit = (hours: number) =>
          updateSaleRecord(CLUB_ID, created.id, hours, {
            date: "2026-02-01",
            items: [{ clubProductId: drink.id, quantity: 2 }],
          })

        expect((await listSaleRecords(CLUB_ID, 24))[0].editableUntil).not.toBe(
          null
        )
        expect((await listSaleRecords(CLUB_ID, 0))[0].editableUntil).toBe(null)
        await expect(edit(0)).rejects.toThrow("errors.sale.editWindowClosed")

        await db
          .update(sale)
          .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
          .where(eq(sale.id, created.id))
        expect((await listSaleRecords(CLUB_ID, 24))[0].editableUntil).toBe(null)
        await expect(edit(24)).rejects.toThrow("errors.sale.editWindowClosed")
        expect(await stockOf(drink.id)).toBe(9)
      })

      it("doesn't edit another club's sale", async () => {
        const { createSaleRecord, updateSaleRecord } =
          await import("@/lib/sales.server")
        const theirs = await addNew(CLUB_B_ID, "Towel", { price: 9 })
        const created = await createSaleRecord(CLUB_B_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: theirs.id, quantity: 1 }],
        })
        await expect(
          updateSaleRecord(CLUB_ID, created.id, 24, {
            date: "2026-02-01",
            items: [{ clubProductId: theirs.id, quantity: 1 }],
          })
        ).rejects.toThrow("errors.sale.notFound")
      })

      it("doesn't edit a sale whose product the club removed", async () => {
        const { createSaleRecord, listSaleRecords, updateSaleRecord } =
          await import("@/lib/sales.server")
        const socks = await addNew(CLUB_ID, "Socks", { price: 5 })
        const grip = await addNew(CLUB_ID, "Grip", { price: 4 })
        const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [
            { clubProductId: socks.id, quantity: 1 },
            { clubProductId: grip.id, quantity: 1 },
          ],
        })
        await db.delete(clubProduct).where(eq(clubProduct.id, socks.id))

        expect((await listSaleRecords(CLUB_ID, 24))[0].editableUntil).toBe(null)
        await expect(
          updateSaleRecord(CLUB_ID, created.id, 24, {
            date: "2026-02-01",
            items: [{ clubProductId: grip.id, quantity: 1 }],
          })
        ).rejects.toThrow("errors.sale.productRemoved")
      })
    })

    it("doesn't sell another club's product", async () => {
      const { createSaleRecord } = await import("@/lib/sales.server")
      const theirs = await addNew(CLUB_B_ID, "Towel", { price: 9 })
      await expect(
        createSaleRecord(CLUB_ID, await insertStaff(), {
          date: "2026-02-01",
          items: [{ clubProductId: theirs.id, quantity: 1 }],
        })
      ).rejects.toThrow("errors.sale.insufficientStock")
    })

    it("keeps the catalog product when a club removes it", async () => {
      const { createSaleRecord } = await import("@/lib/sales.server")
      const row = await addNew(CLUB_ID, "Socks", { price: 5 })
      const created = await createSaleRecord(CLUB_ID, await insertStaff(), {
        date: "2026-02-01",
        items: [{ clubProductId: row.id, quantity: 1 }],
      })
      await db.delete(clubProduct).where(eq(clubProduct.id, row.id))

      expect(await db.select().from(product)).toHaveLength(1)
      const [line] = await db
        .select()
        .from(saleItem)
        .where(eq(saleItem.saleId, created.id))
      expect(line).toMatchObject({
        clubProductId: null,
        productId: row.productId,
      })
      // Nor can a product a club carries be deleted from the catalog.
      await addNew(CLUB_B_ID, "Socks")
      await expect(
        db.delete(product).where(eq(product.id, row.productId))
      ).rejects.toThrow()
    })

    it("edits shared fields only for a carried product, without duplicate names", async () => {
      const { updateProductRecord } = await import("@/lib/products.server")
      const water = await addNew(CLUB_ID, "Water", { price: 1 })
      await addNew(CLUB_ID, "Juice", { price: 2 })
      const towel = await addNew(CLUB_B_ID, "Towel", { price: 9 })

      await expect(
        updateProductRecord(ORG, CLUB_ID, water.productId, {
          name: " JUICE ",
          category: "Drinks",
        })
      ).rejects.toThrow("errors.product.duplicateName")
      await expect(
        updateProductRecord(ORG, CLUB_ID, towel.productId, {
          name: "Hijacked",
          category: "Drinks",
        })
      ).rejects.toThrow("errors.product.notInClub")

      const renamed = await updateProductRecord(ORG, CLUB_ID, water.productId, {
        name: "Water (500ml)",
        category: "Drinks",
        cost: null,
        price: 1.2,
      })
      expect(renamed).toMatchObject({ name: "Water (500ml)", price: 1.2 })
    })

    it("lists the catalog with the clubs that carry each product", async () => {
      const { createCatalogProductRecord, listCatalogRows } =
        await import("@/lib/products.server")
      await addNew(CLUB_ID, "Agua", { price: 1 })
      await addNew(CLUB_B_ID, "agua")
      await addNew(CLUB_B_ID, "Grip", { price: 4 })
      await createCatalogProductRecord(ORG, {
        name: "Toalla",
        category: "Accessories",
      })

      const rows = await listCatalogRows(ORG)
      expect(
        rows.map((r) => [r.name, r.clubs.map((c) => c.name).sort()])
      ).toEqual([
        ["Agua", ["Default Club", "Second Club"]],
        ["Grip", ["Second Club"]],
        ["Toalla", []],
      ])
    })

    it("creates and edits catalog products without duplicate names", async () => {
      const { createCatalogProductRecord, updateCatalogProductRecord } =
        await import("@/lib/products.server")
      await addNew(CLUB_B_ID, "Towel", { price: 9 })
      const ball = await createCatalogProductRecord(ORG, {
        name: " Balls ",
        category: "Equipment",
        price: 6,
      })
      expect(ball).toMatchObject({ name: "Balls", price: 6, cost: null })
      await expect(
        createCatalogProductRecord(ORG, { name: "towel", category: "Drinks" })
      ).rejects.toThrow("errors.product.duplicateName")
      await expect(
        updateCatalogProductRecord(ORG, ball.id, {
          name: "TOWEL",
          category: "Equipment",
        })
      ).rejects.toThrow("errors.product.duplicateName")

      // Unlike the stock page, the catalog edits products no club carries.
      const renamed = await updateCatalogProductRecord(ORG, ball.id, {
        name: "Balls (x3)",
        category: "Equipment",
        cost: 3,
        price: 7,
      })
      expect(renamed).toMatchObject({ name: "Balls (x3)", cost: 3, price: 7 })
    })

    it("deletes only catalog products no club carries", async () => {
      const { createSaleRecord } = await import("@/lib/sales.server")
      const { deleteCatalogProductRecord } =
        await import("@/lib/products.server")
      const row = await addNew(CLUB_B_ID, "Socks", { price: 5 })
      const created = await createSaleRecord(CLUB_B_ID, await insertStaff(), {
        date: "2026-02-01",
        items: [{ clubProductId: row.id, quantity: 1 }],
      })

      await expect(
        deleteCatalogProductRecord(ORG, row.productId)
      ).rejects.toThrow("errors.product.inUse")

      await db.delete(clubProduct).where(eq(clubProduct.id, row.id))
      await deleteCatalogProductRecord(ORG, row.productId)
      expect(await db.select().from(product)).toHaveLength(0)
      // Past sales keep their snapshot.
      const [line] = await db
        .select()
        .from(saleItem)
        .where(eq(saleItem.saleId, created.id))
      expect(line).toMatchObject({ productId: null, name: "Socks" })

      await expect(
        deleteCatalogProductRecord(ORG, row.productId)
      ).rejects.toThrow("errors.product.notFound")
    })

    it("bulk-loads rows into the catalog and the club (the AI tool)", async () => {
      const { bulkLoadClubProducts, listClubProductRows } =
        await import("@/lib/products.server")
      await addNew(CLUB_B_ID, "Grip", { price: 4 })

      const result = await bulkLoadClubProducts(ORG, CLUB_ID, [
        {
          name: "grip",
          category: "Accessories",
          price: 4.5,
          stock: 3,
          lowStockThreshold: 1,
        },
        {
          name: "Balls",
          category: "Equipment",
          price: 7,
          stock: 20,
          lowStockThreshold: 5,
        },
      ])
      expect(result).toEqual({ loaded: 2, createdProducts: 1 })

      const rows = await listClubProductRows(ORG, CLUB_ID)
      expect(rows).toEqual([
        expect.objectContaining({
          name: "Balls",
          price: null,
          effectivePrice: 7,
        }),
        // The existing product keeps its default; the club gets an override.
        expect.objectContaining({
          name: "Grip",
          defaultPrice: 4,
          price: 4.5,
          stock: 3,
        }),
      ])

      // Loading again updates the club's rows instead of duplicating them.
      await bulkLoadClubProducts(ORG, CLUB_ID, [
        {
          name: "Balls",
          category: "Equipment",
          price: 7,
          stock: 8,
          lowStockThreshold: 5,
        },
      ])
      const balls = (await listClubProductRows(ORG, CLUB_ID)).find(
        (r) => r.name === "Balls"
      )
      expect(balls?.stock).toBe(8)
    })
  })

  describe("coaches & classes", () => {
    it("supports coach create / list / update / delete", async () => {
      const [created] = await db
        .insert(coach)
        .values({
          name: "Test Coach",
          phone: "+54 9 11 5000 0000",
          birthDate: "1990-01-01",
        })
        .returning()
      expect(created.id).toBeTruthy()

      await db
        .update(coach)
        .set({ phone: "+54 9 11 1111 1111" })
        .where(eq(coach.id, created.id))
      const [updated] = await db
        .select()
        .from(coach)
        .where(eq(coach.id, created.id))
      expect(updated.phone).toBe("+54 9 11 1111 1111")

      await db.delete(coach).where(eq(coach.id, created.id))
      expect(await db.select().from(coach)).toHaveLength(0)
    })

    it("allows a coach without a birth date", async () => {
      const [created] = await db
        .insert(coach)
        .values({
          name: "No Birthday",
          phone: "+54 9 11 5000 0002",
        })
        .returning()
      expect(created.birthDate).toBeNull()
    })

    it("nulls a class's coach when the coach is deleted", async () => {
      const [c] = await db
        .insert(coach)
        .values({
          name: "Temp Coach",
          phone: "+54 9 11 5000 0001",
          birthDate: "1991-02-02",
        })
        .returning()
      const [padel] = await db
        .select()
        .from(activity)
        .where(
          and(eq(activity.clubId, CLUB_ID), eq(activity.templateKey, "padel"))
        )
      const [cls] = await db
        .insert(coachClass)
        .values({
          coachId: c.id,
          spaceId: COURT1_ID,
          activityId: padel.id,
          date: "2026-03-01",
          startTime: "10:00",
          durationMinutes: 90,
          clubId: CLUB_ID,
        })
        .returning()
      expect(cls.coachId).toBe(c.id)

      await db.delete(coach).where(eq(coach.id, c.id))
      const [orphan] = await db
        .select()
        .from(coachClass)
        .where(eq(coachClass.id, cls.id))
      expect(orphan.coachId).toBeNull()

      // Derived status reflects schedule vs. now.
      expect(
        classStatus(
          orphan.date,
          orphan.startTime,
          orphan.durationMinutes,
          new Date("2026-03-01T09:00:00")
        )
      ).toBe("Upcoming")
      expect(
        classStatus(
          orphan.date,
          orphan.startTime,
          orphan.durationMinutes,
          new Date("2026-03-01T12:00:00")
        )
      ).toBe("Completed")
    })
  })

  // Exercises the real club-scoping in spaces.server.ts: every query is filtered
  // by clubId, so one club must never read or mutate another club's rows.
  describe("row-level security", () => {
    // Scoped to the organization instead of a club: clubs, memberships (they
    // have club_id, but are read before a request knows its club), Better
    // Auth's identity tables and the product catalog (see drizzle/CLAUDE.md).
    const ORGANIZATION_SCOPED = [
      "account",
      "bot_usage",
      "club",
      "club_member",
      "coach",
      "coach_activity",
      "conversation",
      "customer",
      "customer_activity_profile",
      "customer_group",
      "customer_group_member",
      "message_campaign",
      "message_template",
      "organization_communications",
      "product",
      "session",
      "telegram_bot",
      "telegram_contact",
      "user",
      "verification",
      "whatsapp_contact",
      "whatsapp_sender",
    ]
    // The tenant root, read by slug before a request has a scope.
    const UNSCOPED = ["organization"]
    const NOT_CLUB_SCOPED = [...ORGANIZATION_SCOPED, ...UNSCOPED]

    async function tablesWithout(column: string) {
      const { rows } = await plain.query<{ table_name: string }>(
        `
        SELECT t.table_name FROM information_schema.tables t
        WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
          AND NOT EXISTS (
            SELECT 1 FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name = t.table_name
              AND c.column_name = $1 AND c.is_nullable = 'NO'
          )
        ORDER BY t.table_name
      `,
        [column]
      )
      return rows.map((r) => r.table_name)
    }

    async function securityOf(tables: { in?: string[]; notIn?: string[] }) {
      const names = (list: string[]) => list.map((t) => `'${t}'`).join(", ")
      const { rows } = await plain.query<{
        relname: string
        relrowsecurity: boolean
        relforcerowsecurity: boolean
        policies: string[]
      }>(`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
          coalesce(array_agg(p.policyname) FILTER (WHERE p.policyname IS NOT NULL), '{}')::text[] AS policies
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
        WHERE c.relkind = 'r'
          ${tables.in ? `AND c.relname IN (${names(tables.in)})` : ""}
          ${tables.notIn ? `AND c.relname NOT IN (${names(tables.notIn)})` : ""}
        GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
      `)
      return rows
    }

    // A connection with no RLS setting, like the app's before a request knows
    // its club.
    let plain: Pool

    beforeAll(() => {
      plain = new Pool({ connectionString: TEST_URL })
    })

    afterAll(async () => {
      await plain.end()
    })

    // Tournaments stand in for any club table: they need nothing else.
    async function tournamentIn(clubId: string, name: string) {
      const [row] = await db
        .insert(tournament)
        .values(tournamentValues(clubId, name))
        .returning()
      return row
    }

    it("runs as a role that RLS applies to", async () => {
      // Superusers and BYPASSRLS roles skip every policy, which would make the
      // tests below pass for the wrong reason (or fail, for the plain ones).
      const { rows } = await plain.query<{
        rolsuper: boolean
        rolbypassrls: boolean
      }>(
        "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"
      )
      expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false })
    })

    it("gives every table a club_id or an organization_id, but the organization", async () => {
      const withoutClub = await tablesWithout("club_id")
      const withoutOrganization = new Set(
        await tablesWithout("organization_id")
      )
      expect(withoutClub.filter((t) => withoutOrganization.has(t))).toEqual(
        UNSCOPED
      )
      // Every organization-scoped table has organization_id, club_member too.
      expect(
        ORGANIZATION_SCOPED.filter((t) => withoutOrganization.has(t))
      ).toEqual([])
    })

    it("enables, forces and has the organization policy on the organization tables", async () => {
      const rows = await securityOf({ in: ORGANIZATION_SCOPED })
      expect(rows.map((r) => r.relname).sort()).toEqual(ORGANIZATION_SCOPED)
      for (const row of rows) {
        expect(row).toEqual({
          relname: row.relname,
          relrowsecurity: true,
          relforcerowsecurity: true,
          policies: ["organization_isolation"],
        })
      }
    })

    it("enables, forces and has the club policy on every club table", async () => {
      const rows = await securityOf({ notIn: NOT_CLUB_SCOPED })
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row).toEqual({
          relname: row.relname,
          relrowsecurity: true,
          relforcerowsecurity: true,
          policies: ["club_isolation"],
        })
      }
    })

    it("checks the club's organization in every club policy", async () => {
      // One expression everywhere (clubIsolation()), with the EXISTS on club.
      const { rows } = await plain.query<{ qual: string; with_check: string }>(
        `SELECT DISTINCT qual, with_check FROM pg_policies
         WHERE schemaname = 'public' AND policyname = 'club_isolation'`
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].qual).toBe(rows[0].with_check)
      expect(rows[0].qual).toMatch(/EXISTS[\s\S]*FROM club/)
    })

    it("shows no club rows without a club", async () => {
      await tournamentIn(CLUB_ID, "Unscoped")
      const { rows } = await plain.query("SELECT id FROM tournament")
      expect(rows).toHaveLength(0)
      await expect(
        plain.query(INSERT_TOURNAMENT, [randomUUID(), CLUB_ID])
      ).rejects.toThrow(/row-level security/)
    })

    it("shows and writes only the scoped club's rows through the app's db", async () => {
      const { db: appDb, createScopedDb } = await import("@/db")
      const { withClubScope } = await import("@/db/tenant")
      const mine = await tournamentIn(CLUB_ID, "Mine")
      const theirs = await tournamentIn(CLUB_B_ID, "Theirs")
      // A db over a connection without the session bypass, as in the app.
      const scopedDb = createScopedDb(new Pool({ connectionString: TEST_URL }))
      try {
        // No club filter in the query: the policy does the scoping.
        const seen = await withClubScope(CLUB_ID, () =>
          scopedDb.select({ id: tournament.id }).from(tournament)
        )
        expect(seen.map((r) => r.id)).toEqual([mine.id])

        const inTx = await withClubScope(CLUB_B_ID, () =>
          scopedDb.transaction((tx) =>
            tx.select({ id: tournament.id }).from(tournament)
          )
        )
        expect(inTx.map((r) => r.id)).toEqual([theirs.id])

        // Writing another club's row, or touching one, is refused or a no-op.
        await expect(
          withClubScope(CLUB_ID, () =>
            scopedDb
              .insert(tournament)
              .values(tournamentValues(CLUB_B_ID, "Smuggled"))
          )
        ).rejects.toThrow()
        const updated = await withClubScope(CLUB_ID, () =>
          scopedDb
            .update(tournament)
            .set({ name: "Hijacked" })
            .where(eq(tournament.id, theirs.id))
            .returning()
        )
        expect(updated).toHaveLength(0)
      } finally {
        await scopedDb.$client.end()
      }
      // The shared app db runs with the process bypass in this suite.
      expect(
        (await appDb.select({ id: tournament.id }).from(tournament)).length
      ).toBeGreaterThanOrEqual(2)
    })
  })

  describe("organizations", () => {
    // A second organization with its own club, next to the default one.
    const ORG_B_ID = "00000000-0000-0000-0000-00000000a0b2"
    const ORG_B_CLUB_ID = "00000000-0000-0000-0000-0000000000c3"

    beforeAll(async () => {
      await db
        .insert(schema.organization)
        .values({ id: ORG_B_ID, slug: "other", name: "Other" })
        .onConflictDoNothing()
      await db
        .insert(club)
        .values({
          id: ORG_B_CLUB_ID,
          organizationId: ORG_B_ID,
          name: "Other Club",
          slug: "default",
        })
        .onConflictDoNothing()
    })

    afterAll(async () => {
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, ORG_B_ID))
    })

    function userIn(organizationId: string, email: string) {
      return {
        id: randomUUID(),
        organizationId,
        name: "Org User",
        email,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    }

    it("puts the existing data in the default organization", async () => {
      const [row] = await db
        .select()
        .from(schema.organization)
        .where(eq(schema.organization.id, DEFAULT_ORGANIZATION_ID))
      expect(row).toMatchObject({ slug: "default", status: "active" })
      const [defaultClub] = await db
        .select({ organizationId: club.organizationId })
        .from(club)
        .where(eq(club.id, CLUB_ID))
      expect(defaultClub.organizationId).toBe(DEFAULT_ORGANIZATION_ID)
    })

    it("keeps emails and club slugs unique per organization only", async () => {
      await db
        .insert(user)
        .values([
          userIn(DEFAULT_ORGANIZATION_ID, "same@test.dev"),
          userIn(ORG_B_ID, "same@test.dev"),
        ])
      await expect(
        db.insert(user).values(userIn(ORG_B_ID, "same@test.dev"))
      ).rejects.toThrow()
      // ORG_B's club reuses the default club's slug.
      expect(
        await db
          .select({ id: club.id })
          .from(club)
          .where(eq(club.slug, "default"))
      ).toHaveLength(2)
    })

    it("shows and writes only the scoped organization's rows through the app's db", async () => {
      const { createScopedDb } = await import("@/db")
      const { withOrganizationScope } = await import("@/db/tenant")
      const mine = userIn(DEFAULT_ORGANIZATION_ID, "mine@test.dev")
      const theirs = userIn(ORG_B_ID, "theirs@test.dev")
      await db.insert(user).values([mine, theirs])
      const scopedDb = createScopedDb(new Pool({ connectionString: TEST_URL }))
      try {
        const users = await withOrganizationScope(ORG_B_ID, () =>
          scopedDb.select({ id: user.id }).from(user)
        )
        expect(users.map((r) => r.id)).toEqual([theirs.id])
        const clubs = await withOrganizationScope(ORG_B_ID, () =>
          scopedDb.select({ id: club.id }).from(club)
        )
        expect(clubs.map((r) => r.id)).toEqual([ORG_B_CLUB_ID])

        // An insert that names no organization lands in the scoped one.
        const [created] = await withOrganizationScope(ORG_B_ID, () =>
          scopedDb
            .insert(user)
            .values({
              ...userIn(ORG_B_ID, "new@test.dev"),
              organizationId: undefined,
            })
            .returning({ organizationId: user.organizationId })
        )
        expect(created.organizationId).toBe(ORG_B_ID)

        // Another organization's rows can't be written or touched.
        await expect(
          withOrganizationScope(ORG_B_ID, () =>
            scopedDb
              .insert(user)
              .values(userIn(DEFAULT_ORGANIZATION_ID, "x@test.dev"))
          )
        ).rejects.toThrow()
        const updated = await withOrganizationScope(ORG_B_ID, () =>
          scopedDb
            .update(user)
            .set({ name: "Hijacked" })
            .where(eq(user.id, mine.id))
            .returning()
        )
        expect(updated).toHaveLength(0)
      } finally {
        await scopedDb.$client.end()
      }
    })

    it("refuses an insert outside any scope, even on a reused connection", async () => {
      const plain = new Pool({ connectionString: TEST_URL, max: 1 })
      // The policy or the NOT NULL, whichever Postgres checks first; never the
      // FK, which is what stops '' without the nullif in the default.
      const REFUSED =
        /row-level security|null value in column "organization_id"/
      const insert = () =>
        plain.query(
          `INSERT INTO "user" (id, name, email, email_verified, updated_at) VALUES ($1, 'X', $2, false, now())`,
          [randomUUID(), `${randomUUID()}@test.dev`]
        )
      try {
        await expect(insert()).rejects.toThrow(REFUSED)
        // A transaction-local setting leaves '' behind on the connection.
        await plain.query(
          `BEGIN; SELECT set_config('app.organization_id', '${ORG_B_ID}', true); COMMIT`
        )
        await expect(insert()).rejects.toThrow(REFUSED)
      } finally {
        await plain.end()
      }
    })

    it("only enters a club of the current organization", async () => {
      const { withClubScope, withOrganizationScope } =
        await import("@/db/tenant")
      const { db: appDb } = await import("@/db")
      const seen = await withOrganizationScope(ORG_B_ID, () =>
        withClubScope(ORG_B_CLUB_ID, () =>
          appDb.execute<{ org: string; club: string }>(
            sql`select current_setting('app.organization_id', true) as org, current_setting('app.club_id', true) as club`
          )
        )
      )
      expect(seen.rows[0]).toEqual({ org: ORG_B_ID, club: ORG_B_CLUB_ID })
      await expect(
        withOrganizationScope(ORG_B_ID, () =>
          withClubScope(CLUB_ID, async () => "entered")
        )
      ).rejects.toThrow(/not found/)
    })

    // Every table with club data, read straight from the catalog so a new one
    // is covered too. club_member has club_id but the organization's policy.
    async function clubTables(client: Pick<Pool, "query">) {
      const { rows } = await client.query<{ table_name: string }>(`
        SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema = 'public' AND c.column_name = 'club_id'
          AND t.table_type = 'BASE TABLE' AND c.table_name <> 'club_member'
        ORDER BY c.table_name
      `)
      return rows.map((r) => r.table_name)
    }

    it("hides every club table's rows when the club belongs to another organization", async () => {
      // The default club has data in every table the suite has filled; a
      // tournament makes sure at least one row is there.
      await db.insert(tournament).values(tournamentValues(CLUB_ID, "Default"))
      // A connection without the bypass, like the app's.
      const plain = new Pool({ connectionString: TEST_URL, max: 1 })
      const client = await plain.connect()
      // Row counts per table, in one query, as `organizationId` naming the
      // default organization's club.
      const countsIn = async (
        organizationId: string | null,
        tables: string[]
      ) => {
        await client.query("BEGIN")
        try {
          await client.query(
            "SELECT set_config('app.organization_id', $1, true), set_config('app.club_id', $2, true)",
            [organizationId ?? "", CLUB_ID]
          )
          const { rows } = await client.query<{ t: string; n: number }>(
            tables
              .map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM "${t}"`)
              .join(" UNION ALL ")
          )
          return Object.fromEntries(rows.map((r) => [r.t, r.n]))
        } finally {
          await client.query("ROLLBACK")
        }
      }
      try {
        const tables = await clubTables(client)
        expect(tables.length).toBeGreaterThan(10)
        const none = Object.fromEntries(tables.map((t) => [t, 0]))
        // Sanity: the club's own organization sees its tournament.
        const own = await countsIn(DEFAULT_ORGANIZATION_ID, tables)
        expect(own.tournament).toBeGreaterThan(0)
        // Another organization naming this club, or no organization at all.
        expect(await countsIn(ORG_B_ID, tables)).toEqual(none)
        expect(await countsIn(null, tables)).toEqual(none)

        // Nor can it write there.
        await client.query("BEGIN")
        try {
          await client.query(
            "SELECT set_config('app.organization_id', $1, true), set_config('app.club_id', $2, true)",
            [ORG_B_ID, CLUB_ID]
          )
          await expect(
            client.query(INSERT_TOURNAMENT, [randomUUID(), CLUB_ID])
          ).rejects.toThrow(/row-level security/)
        } finally {
          await client.query("ROLLBACK")
        }
      } finally {
        client.release()
        await plain.end()
      }
    })

    it("never makes another organization's club active, even if a cookie or a membership names it", async () => {
      const { listAccessibleClubIds } =
        await import("@/lib/club-members.server")
      const { withOrganizationScope } = await import("@/db/tenant")
      const { chooseActiveClub } = await import("@/lib/active-club")
      const manager = userIn(ORG_B_ID, `${randomUUID()}@test.dev`)
      await db.insert(user).values({ ...manager, role: "Manager" })
      // A membership row that points across organizations (it can't be made
      // through the app) still doesn't reach the club: clubs are read under
      // the organization's policy.
      await db.insert(clubMember).values([
        { userId: manager.id, clubId: ORG_B_CLUB_ID, organizationId: ORG_B_ID },
        { userId: manager.id, clubId: CLUB_ID, organizationId: ORG_B_ID },
      ])
      for (const someone of [
        { id: manager.id, role: "Manager" },
        { id: randomUUID(), role: "Owner" },
      ]) {
        const ids = await withOrganizationScope(ORG_B_ID, () =>
          listAccessibleClubIds(someone)
        )
        expect(ids).toEqual([ORG_B_CLUB_ID])
        // The active_club_id cookie naming the default organization's club.
        expect(chooseActiveClub(ids, CLUB_ID)).toBe(ORG_B_CLUB_ID)
      }
    })

    it("keeps each organization's product catalog to itself", async () => {
      const { withClubScope, withOrganizationScope } =
        await import("@/db/tenant")
      const { addClubProductRecord, searchCatalog } =
        await import("@/lib/products.server")
      const inOrgB = <T>(fn: () => Promise<T>) =>
        withOrganizationScope(ORG_B_ID, () => withClubScope(ORG_B_CLUB_ID, fn))
      const mine = await addClubProductRecord(
        DEFAULT_ORGANIZATION_ID,
        CLUB_ID,
        {
          product: { name: "Agua", category: "Drinks", price: 1 },
          stock: 1,
          lowStockThreshold: 1,
        }
      )

      // The other organization doesn't see it, even without its own filter.
      expect(
        await inOrgB(() => searchCatalog(ORG_B_ID, ORG_B_CLUB_ID, ""))
      ).toEqual([])
      const { db: appDb } = await import("@/db")
      expect(
        await inOrgB(() => appDb.select({ id: product.id }).from(product))
      ).toEqual([])

      // A product with the same name there is a separate row.
      const theirs = await inOrgB(() =>
        addClubProductRecord(ORG_B_ID, ORG_B_CLUB_ID, {
          product: { name: "Agua", category: "Drinks", price: 2 },
          stock: 1,
          lowStockThreshold: 1,
        })
      )
      expect(theirs.productId).not.toBe(mine.productId)

      // Naming the first organization's product id fails, though the FK
      // alone would accept it.
      await expect(
        inOrgB(() =>
          addClubProductRecord(ORG_B_ID, ORG_B_CLUB_ID, {
            productId: mine.productId,
            stock: 1,
            lowStockThreshold: 1,
          })
        )
      ).rejects.toThrow("errors.product.notFound")

      await db.delete(clubProduct)
      await db.delete(product)
    })

    it("deletes an organization with its products and its clubs' rows", async () => {
      const orgId = randomUUID()
      const clubId = randomUUID()
      await db
        .insert(schema.organization)
        .values({ id: orgId, slug: "gone", name: "Gone" })
      await db.insert(club).values({
        id: clubId,
        organizationId: orgId,
        name: "Gone",
        slug: "gone",
      })
      const [p] = await db
        .insert(product)
        .values({ organizationId: orgId, name: "Gone", category: "Drinks" })
        .returning()
      await db
        .insert(clubProduct)
        .values({ clubId, productId: p.id, stock: 1, lowStockThreshold: 1 })

      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, orgId))
      expect(
        await db.select().from(product).where(eq(product.id, p.id))
      ).toHaveLength(0)
    })
  })

  describe("club access (club-members.server, users.server)", () => {
    const OTHER_ORG_ID = "00000000-0000-0000-0000-00000000a0c3"
    const OTHER_ORG_CLUB_ID = "00000000-0000-0000-0000-0000000000c4"
    const INACTIVE_CLUB_ID = "00000000-0000-0000-0000-0000000000c5"

    beforeAll(async () => {
      await db
        .insert(schema.organization)
        .values({ id: OTHER_ORG_ID, slug: "elsewhere", name: "Elsewhere" })
        .onConflictDoNothing()
      await db
        .insert(club)
        .values([
          {
            id: OTHER_ORG_CLUB_ID,
            organizationId: OTHER_ORG_ID,
            name: "Elsewhere Club",
            slug: "elsewhere",
          },
          {
            id: INACTIVE_CLUB_ID,
            name: "Closed Club",
            slug: "closed",
            status: "inactive",
          },
        ])
        .onConflictDoNothing()
    })

    afterAll(async () => {
      await db.delete(club).where(eq(club.id, INACTIVE_CLUB_ID))
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, OTHER_ORG_ID))
    })

    // In the default organization's scope, as a request on its host would be.
    async function inDefaultOrganization<T>(fn: () => Promise<T>) {
      const { withOrganizationScope } = await import("@/db/tenant")
      return withOrganizationScope(DEFAULT_ORGANIZATION_ID, fn)
    }

    it("gives Owner and Admin every active club of their organization", async () => {
      const { listAccessibleClubIds } =
        await import("@/lib/club-members.server")
      for (const role of ["Owner", "Admin"]) {
        const ids = await inDefaultOrganization(() =>
          listAccessibleClubIds({ id: randomUUID(), role })
        )
        expect(ids).toContain(CLUB_ID)
        expect(ids).toContain(CLUB_B_ID)
        expect(ids).not.toContain(INACTIVE_CLUB_ID)
        expect(ids).not.toContain(OTHER_ORG_CLUB_ID)
      }
    })

    it("gives the other roles only their assigned clubs", async () => {
      const { listAccessibleClubIds, setMemberships } =
        await import("@/lib/club-members.server")
      const id = randomUUID()
      await db.insert(user).values({
        id,
        name: "Manager",
        email: "manager@test.dev",
        emailVerified: true,
        role: "Manager",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await setMemberships(id, [CLUB_B_ID])
      expect(
        await inDefaultOrganization(() =>
          listAccessibleClubIds({ id, role: "Manager" })
        )
      ).toEqual([CLUB_B_ID])
    })

    it("assigns clubs only to the roles below Admin", async () => {
      const { createUserRecord, updateUserRecord } =
        await import("@/lib/users.server")
      const admin = await inDefaultOrganization(() =>
        createUserRecord({
          name: "Admin",
          email: "admin-clubs@test.dev",
          role: "Admin",
          password: "secret-password",
          clubIds: [CLUB_ID],
        })
      )
      expect(admin.clubs).toEqual([])

      // Demoted, they need a club again.
      await expect(
        inDefaultOrganization(() =>
          updateUserRecord({ id: admin.id, role: "Manager" })
        )
      ).rejects.toThrow(/at least one club/)
      const manager = await inDefaultOrganization(() =>
        updateUserRecord({
          id: admin.id,
          role: "Manager",
          clubIds: [CLUB_B_ID],
        })
      )
      expect(manager.clubs.map((c) => c.id)).toEqual([CLUB_B_ID])

      // Promoted, their memberships go.
      const owner = await inDefaultOrganization(() =>
        updateUserRecord({ id: admin.id, role: "Owner" })
      )
      expect(owner.clubs).toEqual([])
    })

    it("refuses another organization's club", async () => {
      const { createUserRecord } = await import("@/lib/users.server")
      await expect(
        inDefaultOrganization(() =>
          createUserRecord({
            name: "Smuggled",
            email: "smuggled-club@test.dev",
            role: "Manager",
            password: "secret-password",
            clubIds: [OTHER_ORG_CLUB_ID],
          })
        )
      ).rejects.toThrow(/not found/)
    })
  })

  describe("Player users (user-links.server, users.server)", () => {
    const OTHER_ORG_ID = "00000000-0000-0000-0000-00000000a0c6"
    const person = {
      email: "player@test.dev",
      phone: "600 111 222",
      gender: "Female" as const,
    }

    beforeAll(async () => {
      await db
        .insert(schema.organization)
        .values({ id: OTHER_ORG_ID, slug: "players-elsewhere", name: "Else" })
        .onConflictDoNothing()
    })

    afterAll(async () => {
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, OTHER_ORG_ID))
    })

    async function inDefaultOrganization<T>(fn: () => Promise<T>) {
      const { withOrganizationScope } = await import("@/db/tenant")
      return withOrganizationScope(DEFAULT_ORGANIZATION_ID, fn)
    }

    async function newCustomer(fullName: string, organizationId?: string) {
      const [row] = await db
        .insert(customer)
        .values({ ...person, fullName, organizationId })
        .returning({ id: customer.id })
      return row.id
    }

    function newPlayer(email: string, customerId?: string | null) {
      return import("@/lib/users.server").then(({ createUserRecord }) =>
        inDefaultOrganization(() =>
          createUserRecord({
            name: "Player",
            email,
            role: "Player",
            password: "secret-password",
            clubIds: [CLUB_ID],
            customerId,
          })
        )
      )
    }

    it("links a Player to one customer, without clubs", async () => {
      const customerId = await newCustomer("Paula Player")
      const created = await newPlayer("paula@test.dev", customerId)
      expect(created).toMatchObject({ role: "Player", customerId, clubs: [] })

      const { listCustomerRecords } = await import("@/lib/customers.server")
      const listed = await listCustomerRecords(CLUB_ID)
      expect(listed.find((c) => c.id === customerId)?.hasAccount).toBe(true)
    })

    it("refuses a Player without a customer, or with a taken one", async () => {
      await expect(newPlayer("nobody@test.dev")).rejects.toThrow(
        /needs a customerId/
      )
      const customerId = await newCustomer("Taken Player")
      await newPlayer("first@test.dev", customerId)
      await expect(newPlayer("second@test.dev", customerId)).rejects.toThrow(
        /already exists/
      )
    })

    it("refuses another organization's customer", async () => {
      const customerId = await newCustomer("Foreign Player", OTHER_ORG_ID)
      await expect(newPlayer("foreign@test.dev", customerId)).rejects.toThrow(
        /not found/
      )
    })

    it("unlinks the customer when the role changes", async () => {
      const { updateUserRecord } = await import("@/lib/users.server")
      const customerId = await newCustomer("Promoted Player")
      const player = await newPlayer("promoted@test.dev", customerId)
      const manager = await inDefaultOrganization(() =>
        updateUserRecord({
          id: player.id,
          role: "Manager",
          clubIds: [CLUB_ID],
        })
      )
      expect(manager).toMatchObject({ customerId: null })
      expect(manager.clubs.map((c) => c.id)).toEqual([CLUB_ID])
    })

    it("keeps the login, unlinked, when the customer is deleted", async () => {
      const customerId = await newCustomer("Deleted Player")
      const player = await newPlayer("deleted@test.dev", customerId)
      await db.delete(customer).where(eq(customer.id, customerId))
      const [row] = await db
        .select({ customerId: user.customerId })
        .from(user)
        .where(eq(user.id, player.id))
      expect(row.customerId).toBeNull()
    })

    it("lists a Player's upcoming bookings and classes in every club", async () => {
      const { listPlayerSchedule } = await import("@/lib/player-portal.server")
      const { todayInZone } = await import("@/lib/tz")
      const { addDays } = await import("@/lib/recurrence")
      const today = todayInZone(DEFAULT_RESERVATION_SETTINGS.timezone)
      const mine = await newCustomer("Schedule Player")
      const other = await newCustomer("Someone Else")
      const booking = {
        customerName: "Schedule Player",
        bookedBy: "Front Desk",
        startTime: "18:00",
        durationMinutes: 90,
        paymentStatus: "unpaid" as const,
      }
      await db.insert(reservation).values([
        {
          ...booking,
          spaceId: COURT1_ID,
          clubId: CLUB_ID,
          customerId: mine,
          date: addDays(today, 1),
        },
        {
          ...booking,
          spaceId: COURT_B_ID,
          clubId: CLUB_B_ID,
          customerId: mine,
          date: addDays(today, 2),
        },
        // Past, past the horizon, and someone else's: left out.
        {
          ...booking,
          spaceId: COURT1_ID,
          clubId: CLUB_ID,
          customerId: mine,
          date: addDays(today, -1),
        },
        {
          ...booking,
          spaceId: COURT1_ID,
          clubId: CLUB_ID,
          customerId: mine,
          date: addDays(today, 61),
        },
        {
          ...booking,
          spaceId: COURT2_ID,
          clubId: CLUB_ID,
          customerId: other,
          date: addDays(today, 1),
        },
      ])
      const [padel] = await db
        .select()
        .from(activity)
        .where(
          and(eq(activity.clubId, CLUB_ID), eq(activity.templateKey, "padel"))
        )
      const [teacher] = await db
        .insert(coach)
        .values({ name: "Schedule Coach", phone: "600 999 000" })
        .returning()
      const [lesson] = await db
        .insert(coachClass)
        .values({
          coachId: teacher.id,
          spaceId: COURT2_ID,
          activityId: padel.id,
          date: addDays(today, 3),
          startTime: "10:00",
          durationMinutes: 60,
          clubId: CLUB_ID,
        })
        .returning()
      await db.insert(coachClassAttendee).values({
        coachClassId: lesson.id,
        customerId: mine,
        clubId: CLUB_ID,
      })

      const schedule = await inDefaultOrganization(() =>
        listPlayerSchedule(mine)
      )
      expect(
        schedule
          .map((i) => [i.kind, i.date, i.clubName, i.coachName])
          .sort((a, b) => String(a[1]).localeCompare(String(b[1])))
      ).toEqual([
        ["reservation", addDays(today, 1), "Default Club", null],
        ["reservation", addDays(today, 2), "Second Club", null],
        ["class", addDays(today, 3), "Default Club", "Schedule Coach"],
      ])
    })

    it("saves a Player's contact details and sign-in email", async () => {
      const { updatePlayerProfile } = await import("@/lib/player-portal.server")
      const customerId = await newCustomer("Profile Player")
      const player = await newPlayer("profile@test.dev", customerId)
      await newPlayer("taken@test.dev", await newCustomer("Taken Email"))

      await expect(
        inDefaultOrganization(() =>
          updatePlayerProfile(player.id, customerId, {
            email: "taken@test.dev",
            phone: "600 333 444",
            birthDate: null,
          })
        )
      ).rejects.toThrow("errors.user.emailExists")

      await inDefaultOrganization(() =>
        updatePlayerProfile(player.id, customerId, {
          email: "new-profile@test.dev",
          phone: "600 333 444",
          birthDate: "1990-05-04",
        })
      )
      const [saved] = await db
        .select()
        .from(customer)
        .where(eq(customer.id, customerId))
      expect(saved).toMatchObject({
        email: "new-profile@test.dev",
        phone: "600 333 444",
        birthDate: "1990-05-04",
      })
      const [login] = await db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, player.id))
      expect(login.email).toBe("new-profile@test.dev")
    })

    it("only lets Players link a customer, in the database too", async () => {
      const customerId = await newCustomer("Staff Link")
      await expect(
        db.insert(user).values({
          id: randomUUID(),
          name: "Linked Manager",
          email: "linked-manager@test.dev",
          emailVerified: true,
          role: "Manager",
          customerId,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      ).rejects.toThrow()
    })
  })

  describe("Coach users (user-links.server, users.server)", () => {
    const OTHER_ORG_ID = "00000000-0000-0000-0000-00000000a0c7"

    beforeAll(async () => {
      await db
        .insert(schema.organization)
        .values({ id: OTHER_ORG_ID, slug: "coaches-elsewhere", name: "Else" })
        .onConflictDoNothing()
    })

    afterAll(async () => {
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, OTHER_ORG_ID))
    })

    async function inDefaultOrganization<T>(fn: () => Promise<T>) {
      const { withOrganizationScope } = await import("@/db/tenant")
      return withOrganizationScope(DEFAULT_ORGANIZATION_ID, fn)
    }

    async function newCoach(name: string, organizationId?: string) {
      const [row] = await db
        .insert(coach)
        .values({ name, phone: uniquePhone(), organizationId })
        .returning({ id: coach.id })
      return row.id
    }

    function newCoachUser(email: string, coachId?: string | null) {
      return import("@/lib/users.server").then(({ createUserRecord }) =>
        inDefaultOrganization(() =>
          createUserRecord({
            name: "Coach",
            email,
            role: "Coach",
            password: "secret-password",
            clubIds: [CLUB_ID],
            coachId,
          })
        )
      )
    }

    it("links a Coach to one coach, keeping their clubs", async () => {
      const coachId = await newCoach("Carla Coach")
      const created = await newCoachUser("carla@test.dev", coachId)
      expect(created).toMatchObject({ role: "Coach", coachId })
      expect(created.clubs.map((c) => c.id)).toEqual([CLUB_ID])

      const { listCoachRecords } = await import("@/lib/coaches.server")
      const listed = await inDefaultOrganization(() => listCoachRecords())
      expect(listed.find((c) => c.id === coachId)?.hasAccount).toBe(true)
    })

    it("allows a Coach without a coach, but refuses a taken one", async () => {
      const unlinked = await newCoachUser("unlinked-coach@test.dev")
      expect(unlinked.coachId).toBeNull()
      const coachId = await newCoach("Taken Coach")
      await newCoachUser("first-coach@test.dev", coachId)
      await expect(
        newCoachUser("second-coach@test.dev", coachId)
      ).rejects.toThrow(/already exists/)
    })

    it("refuses another organization's coach", async () => {
      const coachId = await newCoach("Foreign Coach", OTHER_ORG_ID)
      await expect(
        newCoachUser("foreign-coach@test.dev", coachId)
      ).rejects.toThrow(/Coach not found/)
    })

    it("ignores a coach for other roles and unlinks on a role change", async () => {
      const { createUserRecord, updateUserRecord } =
        await import("@/lib/users.server")
      const coachId = await newCoach("Role Coach")
      const manager = await inDefaultOrganization(() =>
        createUserRecord({
          name: "Manager",
          email: "coach-manager@test.dev",
          role: "Manager",
          password: "secret-password",
          clubIds: [CLUB_ID],
          coachId,
        })
      )
      expect(manager.coachId).toBeNull()

      const linked = await newCoachUser("demoted-coach@test.dev", coachId)
      const demoted = await inDefaultOrganization(() =>
        updateUserRecord({ id: linked.id, role: "Manager" })
      )
      expect(demoted.coachId).toBeNull()
    })

    it("keeps the login, unlinked, when the coach is deleted", async () => {
      const coachId = await newCoach("Deleted Coach")
      const created = await newCoachUser("deleted-coach@test.dev", coachId)
      await db.delete(coach).where(eq(coach.id, coachId))
      const [row] = await db
        .select({ coachId: user.coachId })
        .from(user)
        .where(eq(user.id, created.id))
      expect(row.coachId).toBeNull()
    })

    it("links an Admin who also coaches, who keeps every class", async () => {
      const { createUserRecord, updateUserRecord } =
        await import("@/lib/users.server")
      const coachId = await newCoach("Admin Coach")
      const admin = await inDefaultOrganization(() =>
        createUserRecord({
          name: "Admin Coach",
          email: "admin-coach@test.dev",
          role: "Admin",
          password: "secret-password",
          clubIds: [],
          coachId,
        })
      )
      expect(admin).toMatchObject({ role: "Admin", coachId })

      // Becoming a Manager, who can't be a coach's login, unlinks it.
      const manager = await inDefaultOrganization(() =>
        updateUserRecord({ id: admin.id, role: "Manager", clubIds: [CLUB_ID] })
      )
      expect(manager.coachId).toBeNull()
    })

    it("only lets Coaches and Admins link a coach, in the database too", async () => {
      const coachId = await newCoach("Staff Coach Link")
      await expect(
        db.insert(user).values({
          id: randomUUID(),
          name: "Linked Front Desk",
          email: "linked-front-desk@test.dev",
          emailVerified: true,
          role: "Front Desk",
          coachId,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      ).rejects.toThrow()
    })
  })

  describe("platform organizations (organizations.server)", () => {
    const SLUGS = ["acme", "acme-two"]

    afterAll(async () => {
      for (const slug of SLUGS) {
        await db
          .delete(schema.organization)
          .where(eq(schema.organization.slug, slug))
      }
    })

    it("creates an organization with its first Owner, apart from the others", async () => {
      const { createOrganizationRecord } =
        await import("@/lib/organization-provisioning.server")
      const { inOrganization } = await import("@/lib/organizations.server")
      const { listUserRecords } = await import("@/lib/users.server")
      const { listClubRecords, createClubRecord, getClubRecord } =
        await import("@/lib/clubs.server")
      // The same email as a user of the default organization.
      await db.insert(user).values({
        id: randomUUID(),
        name: "Elsewhere",
        email: "owner@acme.test",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })

      const { organization, owner } = await createOrganizationRecord({
        slug: "acme",
        name: "Acme",
        owner: {
          name: "Acme Owner",
          email: "owner@acme.test",
          password: "secret-password",
        },
      })
      expect(organization).toMatchObject({ slug: "acme", status: "active" })
      expect(owner).toMatchObject({ role: "Owner", clubs: [] })

      // Its users and clubs are its own.
      const users = await inOrganization(organization.id, () =>
        listUserRecords()
      )
      expect(users.map((u) => u.id)).toEqual([owner.id])
      expect(
        await inOrganization(organization.id, () => listClubRecords())
      ).toEqual([])
      const created = await inOrganization(organization.id, () =>
        createClubRecord({ name: "Acme Centro", status: "active" })
      )
      expect(
        (await inOrganization(organization.id, () => listClubRecords())).map(
          (c) => c.id
        )
      ).toEqual([created.id])
      // Another organization's club isn't found from here.
      expect(
        await inOrganization(organization.id, () => getClubRecord(CLUB_ID))
      ).toBeNull()
    })

    it("refuses a taken slug, on create and on rename", async () => {
      const { createOrganizationRecord } =
        await import("@/lib/organization-provisioning.server")
      const { updateOrganizationRecord } =
        await import("@/lib/organizations.server")
      const owner = {
        name: "Owner",
        email: "owner@two.test",
        password: "secret-password",
      }
      await expect(
        createOrganizationRecord({ slug: "default", name: "Dup", owner })
      ).rejects.toThrow(/already exists/)
      const { organization } = await createOrganizationRecord({
        slug: "acme-two",
        name: "Two",
        owner,
      })
      await expect(
        updateOrganizationRecord(organization.id, { slug: "default" })
      ).rejects.toThrow(/already exists/)
      expect(
        await updateOrganizationRecord(organization.id, { name: "Dos" })
      ).toMatchObject({ slug: "acme-two", name: "Dos" })
    })

    it("refuses an unknown organization", async () => {
      const { inOrganization } = await import("@/lib/organizations.server")
      await expect(
        inOrganization(randomUUID(), async () => "entered")
      ).rejects.toThrow(/not found/)
    })
  })

  describe("tenant isolation (spaces.server)", () => {
    // Loaded dynamically (not a static import) so the app's `@/db` connects only
    // after DATABASE_URL is pointed at the test database above.
    const loadSpaces = () => import("@/lib/spaces.server")
    let spaces: Awaited<ReturnType<typeof loadSpaces>>

    beforeAll(async () => {
      spaces = await loadSpaces()
    })

    it("lists only the requested club's courts", async () => {
      const a = await spaces.listSpaceRecords(CLUB_ID)
      const aIds = a.map((c) => c.id)
      expect(aIds).toEqual(expect.arrayContaining([COURT1_ID, COURT2_ID]))
      // Club A must never see the other club's court.
      expect(aIds).not.toContain(COURT_B_ID)

      // Club B sees exactly its own court — none of club A's leak through.
      const b = await spaces.listSpaceRecords(CLUB_B_ID)
      expect(b.map((c) => c.id)).toEqual([COURT_B_ID])
    })

    it("refuses to update another club's court", async () => {
      await expect(
        spaces.updateSpaceRecord(CLUB_B_ID, {
          id: COURT1_ID,
          name: "Hijacked",
        })
      ).rejects.toThrow("Space not found.")

      const [row] = await db.select().from(space).where(eq(space.id, COURT1_ID))
      expect(row.name).toBe("Court 1")
    })

    it("does not delete another club's court", async () => {
      await spaces.deleteSpaceRecord(CLUB_B_ID, COURT1_ID)
      const rows = await db.select().from(space).where(eq(space.id, COURT1_ID))
      expect(rows).toHaveLength(1)
    })

    it("treats another club's court as not bookable", async () => {
      await expect(
        spaces.assertSpaceBookable(CLUB_B_ID, COURT1_ID, "bookings")
      ).rejects.toThrow()
      // Sanity: the court is bookable within its own club.
      await expect(
        spaces.assertSpaceBookable(CLUB_ID, COURT1_ID, "bookings")
      ).resolves.toMatchObject({ templateKey: "padel" })
    })
  })

  describe("classes (classes, class-series, class-attendees)", () => {
    const loadClasses = async () => ({
      ...(await import("@/lib/classes.server")),
      ...(await import("@/lib/class-series.server")),
      ...(await import("@/lib/class-series-edit.server")),
      ...(await import("@/lib/class-attendees.server")),
    })
    const loadSpaces = () => import("@/lib/spaces.server")
    let classes: Awaited<ReturnType<typeof loadClasses>>
    let spaces: Awaited<ReturnType<typeof loadSpaces>>

    beforeAll(async () => {
      classes = await loadClasses()
      spaces = await loadSpaces()
    })

    // A throwaway club with padel (no class capacity by default), pilates
    // (8 by default, inserted directly), a court, a
    // studio and a coach. Deleting the club cascades.
    async function clubWithClasses() {
      const clubId = randomUUID()
      await db
        .insert(club)
        .values({ id: clubId, name: `Club ${clubId}`, slug: `club-${clubId}` })
      const [padel, pilates] = await db
        .insert(activity)
        .values([
          { clubId, templateKey: "padel", sortOrder: 0 },
          { clubId, templateKey: "pilates", sortOrder: 1 },
        ])
        .returning()
      await spaces.seedDefaultSpaces(clubId)
      const list = await spaces.listSpaceRecords(clubId)
      const court = list.find((s) => s.activityId === padel.id)
      const studio = list.find((s) => s.activityId === pilates.id)
      if (!court || !studio) throw new Error("Default spaces missing.")
      // Coaches are the organization's, so each fixture gets its own phone.
      const [c] = await db
        .insert(coach)
        .values({
          name: "Class Coach",
          phone: uniquePhone(),
          birthDate: "1990-01-01",
        })
        .returning()
      await db.insert(coachActivity).values([
        { coachId: c.id, templateKey: "padel" },
        { coachId: c.id, templateKey: "pilates" },
      ])
      const base = {
        coachId: c.id,
        date: "2026-03-02",
        startTime: "10:00",
        durationMinutes: 60,
      }
      return { clubId, padel, pilates, court, studio, base }
    }

    it("is for its space's activity, with that activity's capacity", async () => {
      const { clubId, padel, pilates, court, studio, base } =
        await clubWithClasses()

      const lesson = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: court.id,
      })
      expect(lesson).toMatchObject({ activityId: padel.id, capacity: null })

      // Later: the coach can't teach both at once.
      const pilatesClass = await classes.createClassRecord(clubId, {
        ...base,
        startTime: "11:00",
        spaceId: studio.id,
      })
      expect(pilatesClass).toMatchObject({
        activityId: pilates.id,
        capacity: 8,
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("keeps an explicit capacity, or no limit", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      const small = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
        capacity: 4,
      })
      expect(small.capacity).toBe(4)
      const open = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
        startTime: "12:00",
        capacity: null,
      })
      expect(open.capacity).toBeNull()
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("follows its space to another activity, keeping its capacity", async () => {
      const { clubId, padel, court, studio, base } = await clubWithClasses()
      const created = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
      })
      const moved = await classes.updateClassRecord(clubId, {
        ...base,
        id: created.id,
        spaceId: court.id,
      })
      expect(moved).toMatchObject({ activityId: padel.id, capacity: 8 })
      await db.delete(club).where(eq(club.id, clubId))
    })

    // Customers of the club, inserted directly.
    // Customers are the organization's; clubId only documents the caller.
    async function customers(
      _clubId: string,
      n: number,
      organizationId = DEFAULT_ORGANIZATION_ID
    ): Promise<string[]> {
      const rows = await db
        .insert(customer)
        .values(
          Array.from({ length: n }, (_, i) => ({
            fullName: `Customer ${i + 1}`,
            email: `c${i + 1}@example.com`,
            phone: uniquePhone(),
            gender: "Female" as const,
            organizationId,
          }))
        )
        .returning()
      return rows.map((r) => r.id)
    }

    it("signs customers up until the class is full", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      const cls = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
        capacity: 2,
      })
      const [a, b, c] = await customers(clubId, 3)
      await classes.addAttendeeRecord(clubId, cls.id, a)
      await classes.addAttendeeRecord(clubId, cls.id, b)
      // Signing up again is a no-op, not a second place.
      await classes.addAttendeeRecord(clubId, cls.id, a)
      await expect(
        classes.addAttendeeRecord(clubId, cls.id, c)
      ).rejects.toThrow("errors.class.full")
      expect(
        (await classes.listAttendeeRecords(clubId, cls.id)).map(
          (r) => r.customerId
        )
      ).toEqual([a, b])

      // Removing someone frees a place.
      await classes.removeAttendeeRecord(clubId, cls.id, a)
      await classes.addAttendeeRecord(clubId, cls.id, c)
      expect(await classes.listAttendeeRecords(clubId, cls.id)).toHaveLength(2)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("makes someone signing up a customer of the class's activity", async () => {
      const { clubId, pilates, studio, base } = await clubWithClasses()
      const cls = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
      })
      const [a] = await customers(clubId, 1)
      await classes.addAttendeeRecord(clubId, cls.id, a)
      const profiles = await db
        .select()
        .from(customerActivityProfile)
        .where(eq(customerActivityProfile.customerId, a))
      expect(profiles.map((p) => p.templateKey)).toEqual([pilates.templateKey])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("never gives the last place twice", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      const cls = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
        capacity: 1,
      })
      const [first, second] = await customers(clubId, 2)

      // Another sign-up holds the class row and takes the last place, but
      // hasn't committed yet.
      const other = await pool.connect()
      await other.query("BEGIN")
      await other.query("SELECT id FROM coach_class WHERE id = $1 FOR UPDATE", [
        cls.id,
      ])
      await other.query(
        "INSERT INTO coach_class_attendee (coach_class_id, customer_id, club_id, created_at) VALUES ($1, $2, $3, now())",
        [cls.id, first, clubId]
      )

      // This one has to wait for that lock, then sees the class full. Without
      // the lock it would count 0 attendees and take the place too.
      const pending = classes.addAttendeeRecord(clubId, cls.id, second).then(
        () => "added",
        (err: unknown) => String(err)
      )
      await new Promise((resolve) => setTimeout(resolve, 300))
      await other.query("COMMIT")
      other.release()

      expect(await pending).toContain("errors.class.full")
      expect(await classes.listAttendeeRecords(clubId, cls.id)).toHaveLength(1)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("has no limit without a capacity", async () => {
      const { clubId, court, base } = await clubWithClasses()
      const lesson = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: court.id,
      })
      for (const id of await customers(clubId, 3)) {
        await classes.addAttendeeRecord(clubId, lesson.id, id)
      }
      expect(await classes.listAttendeeRecords(clubId, lesson.id)).toHaveLength(
        3
      )
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("won't lower the capacity below who's signed up", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      const cls = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
        capacity: 3,
      })
      for (const id of await customers(clubId, 2)) {
        await classes.addAttendeeRecord(clubId, cls.id, id)
      }
      const edit = { ...base, id: cls.id, spaceId: studio.id }
      await expect(
        classes.updateClassRecord(clubId, { ...edit, capacity: 1 })
      ).rejects.toThrow("errors.class.capacityBelowAttendees")
      expect(
        await classes.updateClassRecord(clubId, { ...edit, capacity: 2 })
      ).toMatchObject({ capacity: 2 })
      expect(
        await classes.updateClassRecord(clubId, { ...edit, capacity: null })
      ).toMatchObject({ capacity: null })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("keeps attendees within the club's class and organization", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      const other = await clubWithClasses()
      const cls = await classes.createClassRecord(clubId, {
        ...base,
        spaceId: studio.id,
      })
      const [mine] = await customers(clubId, 1)
      const outsiderOrg = randomUUID()
      await db.insert(schema.organization).values({
        id: outsiderOrg,
        slug: `outsider-${outsiderOrg}`,
        name: "Outsider",
      })
      const [outsider] = await customers(clubId, 1, outsiderOrg)

      await expect(
        classes.addAttendeeRecord(clubId, cls.id, outsider)
      ).rejects.toThrow("errors.customer.notFound")
      await expect(
        classes.addAttendeeRecord(other.clubId, cls.id, mine)
      ).rejects.toThrow("errors.class.notFound")
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, outsiderOrg))

      await classes.addAttendeeRecord(clubId, cls.id, mine)
      expect(await classes.listAttendeeRecords(other.clubId, cls.id)).toEqual(
        []
      )
      await classes.removeAttendeeRecord(other.clubId, cls.id, mine)
      expect(await classes.listAttendeeRecords(clubId, cls.id)).toHaveLength(1)
      await db.delete(club).where(eq(club.id, clubId))
      await db.delete(club).where(eq(club.id, other.clubId))
    })

    it("can't overlap a reservation or another class on its space", async () => {
      const { clubId, court, base } = await clubWithClasses()
      await db.insert(reservation).values({
        spaceId: court.id,
        customerName: "Ana",
        bookedBy: "Admin",
        date: base.date,
        startTime: "10:00",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId,
      })
      const at = (startTime: string) => ({
        ...base,
        spaceId: court.id,
        startTime,
      })

      await expect(
        classes.createClassRecord(clubId, at("10:30"))
      ).rejects.toThrow("errors.reservation.conflict")
      // Back to back is fine.
      const lesson = await classes.createClassRecord(clubId, at("11:00"))
      await expect(
        classes.createClassRecord(clubId, at("11:30"))
      ).rejects.toThrow("errors.space.classConflict")
      // Editing a class doesn't conflict with itself.
      await expect(
        classes.updateClassRecord(clubId, { ...at("11:00"), id: lesson.id })
      ).resolves.toMatchObject({ id: lesson.id })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("keeps reservations off a space while a class is on", async () => {
      const { clubId, court, base } = await clubWithClasses()
      await classes.createClassRecord(clubId, {
        ...base,
        spaceId: court.id,
        startTime: "12:00",
      })
      const slot = {
        spaceId: court.id,
        date: base.date,
        startTime: "12:30",
        durationMinutes: 90,
      }
      const isFree = (at: typeof slot) =>
        db.transaction((tx) => spaces.assertSpaceFree(tx, clubId, at))
      await expect(isFree(slot)).rejects.toThrow("errors.space.classConflict")
      // Another space, or another day, is free.
      const [otherCourt] = (await spaces.listSpaceRecords(clubId)).filter(
        (s) => s.activityId === court.activityId && s.id !== court.id
      )
      await expect(
        isFree({ ...slot, spaceId: otherCourt.id })
      ).resolves.toBeUndefined()
      await expect(
        isFree({ ...slot, date: "2026-03-03" })
      ).resolves.toBeUndefined()
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("rejects a coach who doesn't teach the activity", async () => {
      const { clubId, studio, base } = await clubWithClasses()
      await db
        .delete(coachActivity)
        .where(
          and(
            eq(coachActivity.coachId, base.coachId),
            eq(coachActivity.templateKey, "pilates")
          )
        )
      await expect(
        classes.createClassRecord(clubId, { ...base, spaceId: studio.id })
      ).rejects.toThrow("errors.coach.wrongActivity")
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("rejects a space whose activity has no classes", async () => {
      const { clubId, pilates, studio, base } = await clubWithClasses()
      await db
        .update(activity)
        .set({ active: false })
        .where(eq(activity.id, pilates.id))
      await expect(
        classes.createClassRecord(clubId, { ...base, spaceId: studio.id })
      ).rejects.toThrow("errors.space.wrongActivity")
      await db.delete(club).where(eq(club.id, clubId))
    })

    // Class series (recurring classes). `today` is pinned, so the 12-month
    // horizon is 2027-03-01.
    const TODAY = "2026-03-01"

    function weeklyRule(
      overrides: Partial<RecurrenceRule> = {}
    ): RecurrenceRule {
      return {
        frequency: "weekly",
        interval: 1,
        weekdays: [1],
        monthlyBy: null,
        startDate: "2026-03-02", // a Monday
        until: null,
        count: null,
        exdates: [],
        ...overrides,
      }
    }

    function seriesInput(
      fixture: Awaited<ReturnType<typeof clubWithClasses>>,
      rule: RecurrenceRule
    ) {
      const { date: _date, ...fields } = fixture.base
      return { ...fields, spaceId: fixture.studio.id, rule }
    }

    async function seriesClasses(seriesId: string) {
      return db
        .select()
        .from(coachClass)
        .where(eq(coachClass.seriesId, seriesId))
        .orderBy(coachClass.date)
    }

    async function bookStudio(clubId: string, spaceId: string, date: string) {
      await db.insert(reservation).values({
        spaceId,
        customerName: "Booked Customer",
        bookedBy: "Front Desk",
        date,
        startTime: "10:30",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId,
      })
    }

    it("creates one class per date of a series", async () => {
      const fixture = await clubWithClasses()
      const { clubId, pilates } = fixture
      const series = await classes.createClassSeriesRecord(
        clubId,
        seriesInput(fixture, weeklyRule({ weekdays: [1, 3], count: 4 })),
        TODAY
      )
      expect(series).toMatchObject({
        activityId: pilates.id,
        capacity: 8,
        generatedUntil: "2027-03-01",
      })
      const created = await seriesClasses(series.id)
      expect(created.map((c) => [c.date, c.seriesDate])).toEqual([
        ["2026-03-02", "2026-03-02"],
        ["2026-03-04", "2026-03-04"],
        ["2026-03-09", "2026-03-09"],
        ["2026-03-11", "2026-03-11"],
      ])
      expect(created.every((c) => c.capacity === 8)).toBe(true)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses a series over a taken date, then skips it", async () => {
      const fixture = await clubWithClasses()
      const { clubId, studio } = fixture
      await bookStudio(clubId, studio.id, "2026-03-09")
      await classes.createClassRecord(clubId, {
        ...fixture.base,
        spaceId: studio.id,
        date: "2026-03-23",
      })
      const input = seriesInput(fixture, weeklyRule({ count: 4 }))
      await expect(
        classes.createClassSeriesRecord(clubId, input, TODAY)
      ).rejects.toMatchObject({
        code: "errors.class.seriesConflicts",
        params: {
          dates: "2026-03-09, 2026-03-23",
          all: "2026-03-09,2026-03-23",
        },
      })
      expect(
        await db
          .select()
          .from(classSeries)
          .where(eq(classSeries.clubId, clubId))
      ).toEqual([])

      const series = await classes.createClassSeriesRecord(
        clubId,
        {
          ...input,
          rule: { ...input.rule, exdates: ["2026-03-09", "2026-03-23"] },
        },
        TODAY
      )
      expect(series.exdates).toEqual(["2026-03-09", "2026-03-23"])
      expect((await seriesClasses(series.id)).map((c) => c.date)).toEqual([
        "2026-03-02",
        "2026-03-16",
      ])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("names the first conflicts and counts the rest", async () => {
      const fixture = await clubWithClasses()
      const { clubId, studio } = fixture
      for (const date of [
        "2026-03-02",
        "2026-03-09",
        "2026-03-16",
        "2026-03-23",
        "2026-03-30",
      ]) {
        await bookStudio(clubId, studio.id, date)
      }
      await expect(
        classes.createClassSeriesRecord(
          clubId,
          seriesInput(fixture, weeklyRule({ count: 6 })),
          TODAY
        )
      ).rejects.toMatchObject({
        code: "errors.class.seriesConflictsMore",
        params: { dates: "2026-03-02, 2026-03-09, 2026-03-16", count: 2 },
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses a series with no dates in the next 12 months", async () => {
      const fixture = await clubWithClasses()
      await expect(
        classes.createClassSeriesRecord(
          fixture.clubId,
          seriesInput(fixture, weeklyRule({ startDate: "2027-06-07" })),
          TODAY
        )
      ).rejects.toMatchObject({ code: "errors.class.seriesEmpty" })
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("fills a never-ending series ahead, skipping taken dates", async () => {
      const fixture = await clubWithClasses()
      const { clubId, studio } = fixture
      const series = await classes.createClassSeriesRecord(
        clubId,
        seriesInput(fixture, weeklyRule()),
        TODAY
      )
      // Every Monday from 2026-03-02 to 2027-03-01.
      expect(await seriesClasses(series.id)).toHaveLength(53)

      await bookStudio(clubId, studio.id, "2027-03-15")
      await classes.fillSeriesAhead(clubId, "2026-03-20")
      await classes.fillSeriesAhead(clubId, "2026-03-20")
      const filled = await seriesClasses(series.id)
      expect(filled.slice(-2).map((c) => c.date)).toEqual([
        "2027-03-01",
        "2027-03-08",
      ])
      expect(filled).toHaveLength(54)
      const [updated] = await db
        .select()
        .from(classSeries)
        .where(eq(classSeries.id, series.id))
      expect(updated).toMatchObject({
        generatedUntil: "2027-03-20",
        exdates: ["2027-03-15"],
      })

      // The skipped date doesn't come back once the space is free again.
      await db.delete(reservation).where(eq(reservation.clubId, clubId))
      await classes.fillSeriesAhead(clubId, "2026-03-30")
      expect(
        (await seriesClasses(series.id)).slice(-4).map((c) => c.date)
      ).toEqual(["2027-03-01", "2027-03-08", "2027-03-22", "2027-03-29"])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("stops filling a series at its end", async () => {
      const fixture = await clubWithClasses()
      const series = await classes.createClassSeriesRecord(
        fixture.clubId,
        seriesInput(fixture, weeklyRule({ until: "2027-03-31" })),
        TODAY
      )
      await classes.fillSeriesAhead(fixture.clubId, "2026-09-01")
      const filled = await seriesClasses(series.id)
      expect(filled.at(-1)?.date).toBe("2027-03-29")
      expect(filled).toHaveLength(57)
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    // Editing and deleting with a scope. By NOW the classes of 2 and 9 March
    // have ended.
    const NOW = { date: "2026-03-10", time: "12:00" }

    async function weeklySeries(overrides: Partial<RecurrenceRule> = {}) {
      const fixture = await clubWithClasses()
      const series = await classes.createClassSeriesRecord(
        fixture.clubId,
        seriesInput(fixture, weeklyRule(overrides)),
        TODAY
      )
      const created = await seriesClasses(series.id)
      return { ...fixture, series, created }
    }

    async function seriesRow(id: string) {
      const rows = await db
        .select()
        .from(classSeries)
        .where(eq(classSeries.id, id))
      return rows.at(0)
    }

    function editOf(
      fixture: Awaited<ReturnType<typeof weeklySeries>>,
      classIndex: number,
      overrides: Partial<ClassSeriesEdit> = {}
    ): ClassSeriesEdit {
      const cls = fixture.created[classIndex]
      return {
        id: cls.id,
        scope: "following",
        coachId: fixture.base.coachId,
        spaceId: fixture.studio.id,
        date: cls.date,
        startTime: cls.startTime,
        durationMinutes: cls.durationMinutes,
        capacity: cls.capacity,
        rule: seriesRuleOf(fixture.series),
        confirmed: false,
        ...overrides,
      }
    }

    function seriesRuleOf(row: schema.ClassSeries): RecurrenceRule {
      return {
        frequency: row.frequency,
        interval: row.repeatInterval,
        weekdays: row.weekdays,
        monthlyBy: row.monthlyBy,
        startDate: row.startDate,
        until: row.until,
        count: row.occurrenceCount,
        exdates: row.exdates,
      }
    }

    it("limits a Coach's writes to its own coach's classes", async () => {
      const { assertAssignsOwnCoach, assertOwnsClasses } =
        await import("@/lib/class-access.server")
      const fixture = await weeklySeries({ count: 4 })
      const own = fixture.base.coachId
      const [other] = await db
        .insert(coach)
        .values({ name: "Other Coach", phone: uniquePhone() })
        .returning()
      const writer = { clubId: fixture.clubId, ownCoachId: own }
      const [first, second, third] = fixture.created

      expect(() => assertAssignsOwnCoach(writer, own)).not.toThrow()
      expect(() => assertAssignsOwnCoach(writer, other.id)).toThrow(
        "errors.class.notOwn"
      )
      await expect(
        assertOwnsClasses(writer, first.id, "all", TODAY)
      ).resolves.toBeUndefined()

      // One later class given to another coach: that class and any scope
      // reaching it are refused; earlier classes on their own aren't.
      await db
        .update(coachClass)
        .set({ coachId: other.id })
        .where(eq(coachClass.id, third.id))
      await expect(
        assertOwnsClasses(writer, third.id, "this", TODAY)
      ).rejects.toThrow("errors.class.notOwn")
      await expect(
        assertOwnsClasses(writer, second.id, "this", TODAY)
      ).resolves.toBeUndefined()
      await expect(
        assertOwnsClasses(writer, second.id, "following", TODAY)
      ).rejects.toThrow("errors.class.notOwn")
      await expect(
        assertOwnsClasses(writer, first.id, "all", TODAY)
      ).rejects.toThrow("errors.class.notOwn")

      // Staff with every coach's classes pass.
      await expect(
        assertOwnsClasses(
          { clubId: fixture.clubId, ownCoachId: null },
          third.id,
          "all",
          TODAY
        )
      ).resolves.toBeUndefined()
      await db.delete(club).where(eq(club.id, fixture.clubId))
      await db.delete(coach).where(eq(coach.id, other.id))
    })

    it("deletes one class of a series for good", async () => {
      const fixture = await weeklySeries({ count: 4 })
      await classes.deleteClassRecord(
        fixture.clubId,
        fixture.created[1].id,
        "this"
      )
      expect((await seriesRow(fixture.series.id))?.exdates).toEqual([
        "2026-03-09",
      ])
      await db
        .update(classSeries)
        .set({ generatedUntil: "2026-03-01" })
        .where(eq(classSeries.id, fixture.series.id))
      await classes.fillSeriesAhead(fixture.clubId, TODAY)
      expect(
        (await seriesClasses(fixture.series.id)).map((c) => c.date)
      ).toEqual(["2026-03-02", "2026-03-16", "2026-03-23"])
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("deletes this and following classes, ending the series", async () => {
      const fixture = await weeklySeries()
      await classes.deleteClassRecord(
        fixture.clubId,
        fixture.created[2].id,
        "following"
      )
      expect(
        (await seriesClasses(fixture.series.id)).map((c) => c.date)
      ).toEqual(["2026-03-02", "2026-03-09"])
      expect(await seriesRow(fixture.series.id)).toMatchObject({
        until: "2026-03-15",
        occurrenceCount: null,
      })

      // From the first class, nothing is left: the series goes too.
      await classes.deleteClassRecord(
        fixture.clubId,
        fixture.created[0].id,
        "following"
      )
      expect(await seriesRow(fixture.series.id)).toBeUndefined()
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("deletes all classes that haven't ended, keeping the history", async () => {
      const fixture = await weeklySeries()
      await classes.deleteClassRecord(
        fixture.clubId,
        fixture.created[5].id,
        "all",
        NOW
      )
      expect(
        (await seriesClasses(fixture.series.id)).map((c) => c.date)
      ).toEqual(["2026-03-02", "2026-03-09"])
      expect((await seriesRow(fixture.series.id))?.until).toBe("2026-03-09")
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("edits this and following classes in place, keeping attendees", async () => {
      const fixture = await weeklySeries({ count: 4 })
      const [customerId] = await customers(fixture.clubId, 1)
      await classes.addAttendeeRecord(
        fixture.clubId,
        fixture.created[2].id,
        customerId
      )
      const result = await classes.updateClassSeriesRecord(
        fixture.clubId,
        editOf(fixture, 2, { startTime: "18:00", capacity: 5 }),
        NOW
      )
      expect(result).toEqual({ saved: true })
      const after = await seriesClasses(fixture.series.id)
      expect(after.map((c) => [c.date, c.startTime, c.capacity])).toEqual([
        ["2026-03-02", "10:00", 8],
        ["2026-03-09", "10:00", 8],
        ["2026-03-16", "18:00", 5],
        ["2026-03-23", "18:00", 5],
      ])
      expect(after[2].id).toBe(fixture.created[2].id)
      expect(
        await classes.listAttendeeRecords(fixture.clubId, after[2].id)
      ).toHaveLength(1)
      expect((await seriesRow(fixture.series.id))?.startTime).toBe("18:00")
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("refuses an edit over a taken date or below the sign-ups", async () => {
      const fixture = await weeklySeries({ count: 4 })
      await db.insert(reservation).values({
        spaceId: fixture.studio.id,
        customerName: "Booked Customer",
        bookedBy: "Front Desk",
        date: "2026-03-23",
        startTime: "18:00",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId: fixture.clubId,
      })
      await expect(
        classes.updateClassSeriesRecord(
          fixture.clubId,
          editOf(fixture, 2, { startTime: "18:00" }),
          NOW
        )
      ).rejects.toMatchObject({
        code: "errors.class.seriesConflicts",
        params: { all: "2026-03-23" },
      })

      const [a, b] = await customers(fixture.clubId, 2)
      await classes.addAttendeeRecord(fixture.clubId, fixture.created[3].id, a)
      await classes.addAttendeeRecord(fixture.clubId, fixture.created[3].id, b)
      await expect(
        classes.updateClassSeriesRecord(
          fixture.clubId,
          editOf(fixture, 2, { capacity: 1 }),
          NOW
        )
      ).rejects.toMatchObject({
        code: "errors.class.capacityBelowAttendees",
        userMessage: expect.stringContaining("Ya hay 2 clientes inscriptos"),
      })
      const unchanged = await seriesClasses(fixture.series.id)
      expect(unchanged.every((c) => c.startTime === "10:00")).toBe(true)
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("splits the series on a rule change, after confirming removals", async () => {
      const fixture = await weeklySeries({ count: 6 })
      const [customerId] = await customers(fixture.clubId, 1)
      // 23 March survives "every 2 weeks" from 9 March; 16 March doesn't.
      await classes.addAttendeeRecord(
        fixture.clubId,
        fixture.created[2].id,
        customerId
      )
      await classes.addAttendeeRecord(
        fixture.clubId,
        fixture.created[3].id,
        customerId
      )
      const edit = editOf(fixture, 1, {
        rule: { ...seriesRuleOf(fixture.series), interval: 2, count: 3 },
      })
      expect(
        await classes.updateClassSeriesRecord(fixture.clubId, edit, NOW)
      ).toEqual({ saved: false, removedClasses: 2, removedSignUps: 1 })
      expect(await seriesClasses(fixture.series.id)).toHaveLength(6)

      expect(
        await classes.updateClassSeriesRecord(
          fixture.clubId,
          { ...edit, confirmed: true },
          NOW
        )
      ).toEqual({ saved: true })
      expect(await seriesRow(fixture.series.id)).toMatchObject({
        until: "2026-03-08",
        occurrenceCount: null,
      })
      expect(
        (await seriesClasses(fixture.series.id)).map((c) => c.date)
      ).toEqual(["2026-03-02"])
      const [next] = await db
        .select()
        .from(classSeries)
        .where(
          and(
            eq(classSeries.clubId, fixture.clubId),
            eq(classSeries.startDate, "2026-03-09")
          )
        )
      expect(next).toMatchObject({ repeatInterval: 2, occurrenceCount: 3 })
      const moved = await seriesClasses(next.id)
      expect(moved.map((c) => c.date)).toEqual([
        "2026-03-09",
        "2026-03-23",
        "2026-04-06",
      ])
      // The surviving class is the same row, with its attendee.
      expect(moved[1].id).toBe(fixture.created[3].id)
      expect(
        await classes.listAttendeeRecords(fixture.clubId, moved[1].id)
      ).toHaveLength(1)
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("moves all classes to another day, keeping attendees and history", async () => {
      const fixture = await weeklySeries({ count: 4 })
      const [customerId] = await customers(fixture.clubId, 1)
      await classes.addAttendeeRecord(
        fixture.clubId,
        fixture.created[3].id,
        customerId
      )
      // Edit the 23 March class, moving it to Tuesday with "all events".
      const result = await classes.updateClassSeriesRecord(
        fixture.clubId,
        editOf(fixture, 3, {
          scope: "all",
          date: "2026-03-24",
          rule: { ...seriesRuleOf(fixture.series), weekdays: [2] },
        }),
        NOW
      )
      expect(result).toEqual({ saved: true })
      // The ended classes stay in the old series, unchanged.
      expect(
        (await seriesClasses(fixture.series.id)).map((c) => c.date)
      ).toEqual(["2026-03-02", "2026-03-09"])
      const [next] = await db
        .select()
        .from(classSeries)
        .where(
          and(
            eq(classSeries.clubId, fixture.clubId),
            eq(classSeries.startDate, "2026-03-17")
          )
        )
      const moved = await seriesClasses(next.id)
      // `count` now counts from the new start: four more Tuesdays.
      expect(moved.map((c) => [c.date, c.seriesDate])).toEqual([
        ["2026-03-17", "2026-03-17"],
        ["2026-03-24", "2026-03-24"],
        ["2026-03-31", "2026-03-31"],
        ["2026-04-07", "2026-04-07"],
      ])
      expect(moved[1].id).toBe(fixture.created[3].id)
      expect(
        await classes.listAttendeeRecords(fixture.clubId, moved[1].id)
      ).toHaveLength(1)
      await db.delete(club).where(eq(club.id, fixture.clubId))
    })

    it("signs a customer up to the following classes, skipping full ones", async () => {
      const fixture = await weeklySeries({ count: 4 })
      const { clubId, created } = fixture
      const [ana, ben] = await customers(clubId, 2)
      await db
        .update(coachClass)
        .set({ capacity: 1 })
        .where(eq(coachClass.id, created[2].id))
      await classes.addAttendeeRecord(clubId, created[2].id, ben)

      expect(
        await classes.addSeriesAttendeeRecord(clubId, created[1].id, ana)
      ).toEqual({ classes: 2, full: ["2026-03-16"] })
      const signedUp = async (classId: string) =>
        (await classes.listAttendeeRecords(clubId, classId)).map(
          (a) => a.customerId
        )
      expect(await signedUp(created[0].id)).toEqual([])
      expect(await signedUp(created[1].id)).toEqual([ana])
      expect(await signedUp(created[2].id)).toEqual([ben])
      expect(await signedUp(created[3].id)).toEqual([ana])

      // Signing up again changes nothing; removing takes them off from there.
      await classes.addSeriesAttendeeRecord(clubId, created[1].id, ana)
      expect(await signedUp(created[3].id)).toEqual([ana])
      await classes.removeSeriesAttendeeRecord(clubId, created[3].id, ana)
      expect(await signedUp(created[1].id)).toEqual([ana])
      expect(await signedUp(created[3].id)).toEqual([])
      await db.delete(club).where(eq(club.id, clubId))
    })
  })

  describe("organization coaches (coaches.server, coach-availability.server)", () => {
    const loadModules = async () => ({
      ...(await import("@/lib/coaches.server")),
      ...(await import("@/lib/coach-availability.server")),
      ...(await import("@/lib/classes.server")),
      ...(await import("@/lib/class-series.server")),
      ...(await import("@/lib/class-series-edit.server")),
      ...(await import("@/db/tenant")),
      // The app's connection, which applies withOrganizationScope (the
      // suite's own pool sets the default organization for the session).
      appDb: (await import("@/db")).db,
    })
    let m: Awaited<ReturnType<typeof loadModules>>
    // A second organization, for what must stay apart.
    const ORG_C_ID = "00000000-0000-0000-0000-00000000a0c3"
    const ORG_C_CLUB_ID = "00000000-0000-0000-0000-0000000000c4"

    beforeAll(async () => {
      m = await loadModules()
      await db
        .insert(schema.organization)
        .values({ id: ORG_C_ID, slug: "coaches-other", name: "Other" })
        .onConflictDoNothing()
      await db
        .insert(club)
        .values({
          id: ORG_C_CLUB_ID,
          organizationId: ORG_C_ID,
          name: "Org C Club",
          slug: "default",
        })
        .onConflictDoNothing()
    })

    afterAll(async () => {
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, ORG_C_ID))
    })

    const person = { name: "Coach", phone: "+54 9 11 5000 0003" }

    // A throwaway club of the default organization with the given activities
    // and their default spaces. Deleting the club cascades; its coaches stay.
    async function clubWith(...templateKeys: string[]) {
      const clubId = randomUUID()
      await db.insert(club).values({
        id: clubId,
        name: `Club ${clubId.slice(0, 8)}`,
        slug: `club-${clubId}`,
      })
      const rows = await db
        .insert(activity)
        .values(
          templateKeys.map((templateKey, sortOrder) => ({
            clubId,
            templateKey,
            sortOrder,
          }))
        )
        .returning()
      const { seedDefaultSpaces, listSpaceRecords } =
        await import("@/lib/spaces.server")
      await seedDefaultSpaces(clubId)
      const spaces = await listSpaceRecords(clubId)
      const spaceOf = (key: string) => {
        const id = rows.find((r) => r.templateKey === key)?.id
        const found = spaces.find((s) => s.activityId === id)
        if (!found) throw new Error(`No ${key} space.`)
        return found.id
      }
      return { clubId, spaceOf }
    }

    const dropClub = (clubId: string) =>
      db.delete(club).where(eq(club.id, clubId))

    it("gives a new coach the club's only activity with classes", async () => {
      const { clubId } = await clubWith("padel")
      const created = await m.createCoachRecord(clubId, person)
      expect(created.templateKeys).toEqual(["padel"])
      expect(created).not.toHaveProperty("clubId")
      await dropClub(clubId)
    })

    it("needs the activities when the club has several", async () => {
      const { clubId } = await clubWith("padel", "pilates")
      await expect(m.createCoachRecord(clubId, person)).rejects.toThrow(
        "errors.coach.activityRequired"
      )
      await expect(
        m.createCoachRecord(clubId, { ...person, templateKeys: [] })
      ).rejects.toThrow("errors.coach.activityRequired")
      const created = await m.createCoachRecord(clubId, {
        ...person,
        templateKeys: ["pilates"],
      })
      const [listed] = await m.listCoachRecords()
      expect(listed).toMatchObject({
        id: created.id,
        templateKeys: ["pilates"],
      })
      await dropClub(clubId)
    })

    it("rejects an activity the club doesn't run", async () => {
      const { clubId } = await clubWith("padel")
      await expect(
        m.createCoachRecord(clubId, { ...person, templateKeys: ["pilates"] })
      ).rejects.toThrow("errors.activity.notFound")
      expect(await m.listCoachRecords()).toEqual([])
      await dropClub(clubId)
    })

    it("lists the organization's coaches in every club, and outlives a club", async () => {
      const a = await clubWith("padel")
      const created = await m.createCoachRecord(a.clubId, person)
      await dropClub(a.clubId)
      expect((await m.listCoachRecords()).map((c) => c.id)).toEqual([
        created.id,
      ])
      // Not in another organization.
      const seen = await m.withOrganizationScope(ORG_C_ID, () =>
        m.listCoachRecords()
      )
      expect(seen).toEqual([])
    })

    it("keeps templates the editing club doesn't run", async () => {
      const both = await clubWith("padel", "pilates")
      const padelOnly = await clubWith("padel")
      const created = await m.createCoachRecord(both.clubId, {
        ...person,
        templateKeys: ["padel", "pilates"],
      })
      const updated = await m.updateCoachRecord(padelOnly.clubId, {
        ...person,
        id: created.id,
        templateKeys: ["padel"],
      })
      expect(updated?.templateKeys).toEqual(["padel", "pilates"])

      // Leaving templates out keeps them; the club that runs both can drop one.
      const renamed = await m.updateCoachRecord(both.clubId, {
        ...person,
        name: "Renamed",
        id: created.id,
      })
      expect(renamed?.templateKeys).toHaveLength(2)
      const dropped = await m.updateCoachRecord(both.clubId, {
        ...person,
        id: created.id,
        templateKeys: ["pilates"],
      })
      expect(dropped?.templateKeys).toEqual(["pilates"])
      await dropClub(both.clubId)
      await dropClub(padelOnly.clubId)
    })

    it("identifies a coach by the phone's digits", async () => {
      const { clubId } = await clubWith("padel")
      const first = await m.createCoachRecord(clubId, person)
      await expect(
        m.createCoachRecord(clubId, { name: "Other", phone: "549115000-0003" })
      ).rejects.toThrow("errors.coach.phoneTaken")
      const second = await m.createCoachRecord(clubId, {
        name: "Second",
        phone: "+54 9 11 5000 0004",
      })
      await expect(
        m.updateCoachRecord(clubId, { ...person, id: second.id })
      ).rejects.toThrow("errors.coach.phoneTaken")
      // Its own phone, written differently, is fine.
      await expect(
        m.updateCoachRecord(clubId, {
          ...person,
          phone: "5491150000003",
          id: first.id,
        })
      ).resolves.toMatchObject({ id: first.id })
      await expect(
        m.createCoachRecord(clubId, { name: "No digits", phone: "-" })
      ).rejects.toThrow("errors.coach.phoneInvalid")
      // The index backs the check up: same digits, another format.
      await expect(
        db.insert(coach).values({ name: "Dup", phone: "+549 1150000004" })
      ).rejects.toThrow()
      await dropClub(clubId)
    })

    it("doesn't reach another organization's coach", async () => {
      const { clubId, spaceOf } = await clubWith("padel")
      const theirs = await m.withOrganizationScope(ORG_C_ID, async () => {
        const [row] = await m.appDb
          .insert(coach)
          .values({ name: "Theirs", phone: person.phone })
          .returning()
        return row
      })
      // Same phone in another organization is another person.
      const mine = await m.createCoachRecord(clubId, person)
      expect(mine.id).not.toBe(theirs.id)
      // Scoped like a request, so row-level security applies too.
      await m.withClubScope(clubId, async () => {
        await expect(m.requireOrganizationCoach(theirs.id)).rejects.toThrow(
          "errors.coach.notFound"
        )
        expect(
          await m.updateCoachRecord(clubId, {
            name: "Hijacked",
            phone: "+54 9 11 5000 0099",
            id: theirs.id,
          })
        ).toBeUndefined()
      })
      await expect(
        m.createClassRecord(clubId, {
          coachId: theirs.id,
          spaceId: spaceOf("padel"),
          date: "2026-04-01",
          startTime: "10:00",
          durationMinutes: 60,
        })
      ).rejects.toThrow("errors.coach.notFound")
      await dropClub(clubId)
    })

    it("reads the coach's classes in every club of the organization only", async () => {
      const a = await clubWith("padel")
      const b = await clubWith("padel")
      const coachRow = await m.createCoachRecord(a.clubId, person)
      const slot = {
        coachId: coachRow.id,
        date: "2026-04-02",
        startTime: "10:00",
        durationMinutes: 60,
      }
      const inB = await m.createClassRecord(b.clubId, {
        ...slot,
        spaceId: b.spaceOf("padel"),
      })
      const busyIn = (organizationId: string) =>
        m.withOrganizationScope(organizationId, () =>
          m.appDb.execute<{ class_id: string }>(
            sql`select class_id from coach_busy_slots(${coachRow.id}, '2026-04-01', '2026-04-30')`
          )
        )
      expect((await busyIn(DEFAULT_ORGANIZATION_ID)).rows).toEqual([
        { class_id: inB.id },
      ])
      expect((await busyIn(ORG_C_ID)).rows).toEqual([])
      // No organization: nothing, even though the function lifts RLS, and
      // the bypass ends with the call.
      const plain = new Pool({ connectionString: TEST_URL })
      const client = await plain.connect()
      try {
        const { rows } = await client.query(
          "select class_id from coach_busy_slots($1, '2026-04-01', '2026-04-30')",
          [coachRow.id]
        )
        expect(rows).toEqual([])
        const after = await client.query<{ bypass: string | null }>(
          "select current_setting('app.bypass_rls', true) as bypass"
        )
        expect(after.rows[0].bypass ?? "").not.toBe("on")
        const visible = await client.query("select id from coach_class")
        expect(visible.rows).toEqual([])
      } finally {
        client.release()
        await plain.end()
      }
      await dropClub(a.clubId)
      await dropClub(b.clubId)
    })

    it("won't give a coach two classes at once, in any club", async () => {
      const a = await clubWith("padel")
      const b = await clubWith("padel")
      const coachRow = await m.createCoachRecord(a.clubId, person)
      const slot = {
        coachId: coachRow.id,
        date: "2026-04-03",
        startTime: "10:00",
        durationMinutes: 60,
      }
      const inB = await m.createClassRecord(b.clubId, {
        ...slot,
        spaceId: b.spaceOf("padel"),
      })
      const clash = m.createClassRecord(a.clubId, {
        ...slot,
        startTime: "10:30",
        spaceId: a.spaceOf("padel"),
      })
      await expect(clash).rejects.toThrow("errors.coach.busy")
      await expect(clash).rejects.toMatchObject({
        message: expect.stringContaining(
          `en Club ${b.clubId.slice(0, 8)} el 2026-04-03 a las 10:00`
        ),
      })
      // Back to back is fine.
      await expect(
        m.createClassRecord(a.clubId, {
          ...slot,
          startTime: "11:00",
          spaceId: a.spaceOf("padel"),
        })
      ).resolves.toMatchObject({ coachId: coachRow.id })
      // Editing the class itself doesn't clash with itself.
      await expect(
        m.updateClassRecord(b.clubId, {
          ...slot,
          id: inB.id,
          startTime: "09:30",
          spaceId: b.spaceOf("padel"),
        })
      ).resolves.toMatchObject({ startTime: "09:30" })
      // A series in club A that meets club B's class is refused.
      const rule: RecurrenceRule = {
        frequency: "weekly",
        interval: 1,
        weekdays: [5],
        monthlyBy: null,
        startDate: "2026-03-27",
        until: null,
        count: 3,
        exdates: [],
      }
      await expect(
        m.createClassSeriesRecord(
          a.clubId,
          {
            coachId: coachRow.id,
            spaceId: a.spaceOf("padel"),
            startTime: "09:00",
            durationMinutes: 60,
            rule,
          },
          "2026-03-01"
        )
      ).rejects.toThrow("errors.coach.busy")
      await dropClub(a.clubId)
      await dropClub(b.clubId)
    })

    it("counts the classes deleting a coach leaves without one, per club", async () => {
      const a = await clubWith("padel")
      const b = await clubWith("padel")
      const coachRow = await m.createCoachRecord(a.clubId, person)
      for (const [where, day] of [
        [a, "2026-05-01"],
        [b, "2026-05-02"],
        [b, "2026-05-03"],
      ] as const) {
        await m.createClassRecord(where.clubId, {
          coachId: coachRow.id,
          spaceId: where.spaceOf("padel"),
          date: day,
          startTime: "10:00",
          durationMinutes: 60,
        })
      }
      const counts = await m.coachClassesByClub(coachRow.id)
      expect(
        Object.fromEntries(counts.map((c) => [c.clubId, c.classes]))
      ).toEqual({ [a.clubId]: 1, [b.clubId]: 2 })
      await m.deleteCoachRecord(coachRow.id)
      const orphans = await db
        .select({ coachId: coachClass.coachId })
        .from(coachClass)
        .where(inArray(coachClass.clubId, [a.clubId, b.clubId]))
      expect(orphans).toHaveLength(3)
      expect(orphans.every((o) => o.coachId === null)).toBe(true)
      await dropClub(a.clubId)
      await dropClub(b.clubId)
    })
  })

  describe("space types (spaces.server)", () => {
    const loadSpaces = () => import("@/lib/spaces.server")
    let spaces: Awaited<ReturnType<typeof loadSpaces>>

    beforeAll(async () => {
      spaces = await loadSpaces()
    })

    // A throwaway club with padel and pilates, inserted directly. Deleting the
    // club cascades.
    async function padelAndPilatesClub() {
      const clubId = randomUUID()
      await db
        .insert(club)
        .values({ id: clubId, name: `Club ${clubId}`, slug: `club-${clubId}` })
      const [padel, pilates] = await db
        .insert(activity)
        .values([
          { clubId, templateKey: "padel", sortOrder: 0 },
          { clubId, templateKey: "pilates", sortOrder: 1 },
        ])
        .returning()
      await spaces.seedDefaultSpaces(clubId)
      return { clubId, padelId: padel.id, pilatesId: pilates.id }
    }

    async function spacesOf(clubId: string, activityId: string) {
      return (await spaces.listSpaceRecords(clubId)).filter(
        (s) => s.activityId === activityId
      )
    }

    it("gives each activity its default spaces, once", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      await spaces.seedDefaultSpaces(clubId)

      const courts = await spacesOf(clubId, padelId)
      expect(courts.map((s) => s.name)).toEqual([
        "Court 1",
        "Court 2",
        "Court 3",
        "Court 4",
      ])
      expect(new Set(courts.map((s) => s.type))).toEqual(new Set(["court"]))
      expect(await spacesOf(clubId, pilatesId)).toMatchObject([
        { name: "Studio 1", type: "studio", sortOrder: 1, indoor: true },
      ])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("counts pre-activity spaces as the bookings activity's own", async () => {
      const clubId = randomUUID()
      await db
        .insert(club)
        .values({ id: clubId, name: `Club ${clubId}`, slug: `club-${clubId}` })
      await db
        .insert(space)
        .values({ clubId, name: "Court 1", sortOrder: 1, activityId: null })
      await spaces.seedDefaultSpaces(clubId)
      expect(await spaces.listSpaceRecords(clubId)).toHaveLength(1)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("numbers and names new spaces within their activity", async () => {
      const { clubId, pilatesId } = await padelAndPilatesClub()
      const created = await spaces.createSpaceRecord(clubId, {
        activityId: pilatesId,
        indoor: true,
        active: true,
      })
      expect(created).toMatchObject({
        name: "Studio 2",
        type: "studio",
        sortOrder: 2,
        activityId: pilatesId,
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("rejects a type the activity doesn't use", async () => {
      const { clubId, pilatesId } = await padelAndPilatesClub()
      await expect(
        spaces.createSpaceRecord(clubId, {
          activityId: pilatesId,
          type: "court",
          indoor: true,
          active: true,
        })
      ).rejects.toThrow("errors.space.wrongType")
      const [studio] = await spacesOf(clubId, pilatesId)
      await expect(
        spaces.updateSpaceRecord(clubId, { id: studio.id, type: "court" })
      ).rejects.toThrow("errors.space.wrongType")
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("rejects another club's activity", async () => {
      const { clubId, pilatesId } = await padelAndPilatesClub()
      await expect(
        spaces.createSpaceRecord(CLUB_B_ID, {
          activityId: pilatesId,
          indoor: true,
          active: true,
        })
      ).rejects.toThrow("errors.activity.notFound")
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("only lets a space be used for its activity's blocks", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      const [court] = await spacesOf(clubId, padelId)
      const [studio] = await spacesOf(clubId, pilatesId)

      // Pilates has classes but no bookings.
      await expect(
        spaces.assertSpaceBookable(clubId, studio.id, "bookings")
      ).rejects.toThrow("errors.space.wrongActivity")
      await expect(
        spaces.assertSpaceBookable(clubId, studio.id, "sessions")
      ).resolves.toMatchObject({ id: pilatesId })
      await expect(
        spaces.assertSpaceBookable(clubId, court.id, "bookings")
      ).resolves.toMatchObject({ id: padelId })

      // A disabled activity's spaces can't be used at all.
      await db
        .update(activity)
        .set({ active: false })
        .where(eq(activity.id, pilatesId))
      await expect(
        spaces.assertSpaceBookable(clubId, studio.id, "sessions")
      ).rejects.toThrow("errors.space.wrongActivity")
      await db.delete(club).where(eq(club.id, clubId))
    })
  })

  describe("activities (activities.server)", () => {
    const loadActivities = () => import("@/lib/activities.server")
    let activities: Awaited<ReturnType<typeof loadActivities>>

    beforeAll(async () => {
      activities = await loadActivities()
    })

    // A throwaway club per test; deleting it cascades to its activities.
    async function freshClub(): Promise<string> {
      const id = randomUUID()
      await db
        .insert(club)
        .values({ id, name: `Club ${id}`, slug: `club-${id}` })
      return id
    }

    async function activitiesOf(clubId: string) {
      return db.select().from(activity).where(eq(activity.clubId, clubId))
    }

    it("backfills padel for clubs that existed before migration 0011", async () => {
      const rows = await activitiesOf(CLUB_ID)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ templateKey: "padel", active: true })
      // Carried over from the club's default booking length (90 by default).
      expect(rows[0].config).toEqual({ bookings: { defaultDuration: 90 } })
    })

    it("gives a club without activities padel, idempotently", async () => {
      const clubId = await freshClub()
      await activities.ensureDefaultActivities(clubId)
      await activities.ensureDefaultActivities(clubId)
      const rows = await activitiesOf(clubId)
      expect(rows.map((r) => r.templateKey)).toEqual(["padel"])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("does not add padel to a club that already has an activity", async () => {
      const clubId = await freshClub()
      await db.insert(activity).values({ clubId, templateKey: "pilates" })
      await activities.ensureDefaultActivities(clubId)
      const rows = await activitiesOf(clubId)
      expect(rows.map((r) => r.templateKey)).toEqual(["pilates"])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("provisions padel when a club is created", async () => {
      const { createClubRecord } = await import("@/lib/clubs.server")
      const created = await createClubRecord({
        name: `Provisioned ${randomUUID()}`,
        status: "active",
      })
      const list = await activities.listActivityRecords(created.id)
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({ templateKey: "padel", active: true })
      expect(list[0].config.bookings?.defaultDuration).toBe(90)
      await db.delete(club).where(eq(club.id, created.id))
    })

    it("skips rows for templates this build doesn't know", async () => {
      const clubId = await freshClub()
      await db.insert(activity).values([
        { clubId, templateKey: "padel" },
        { clubId, templateKey: "quidditch" },
      ])
      const list = await activities.listActivityRecords(clubId)
      expect(list.map((a) => a.templateKey)).toEqual(["padel"])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("renames an activity and clears the name back to the default", async () => {
      const clubId = await freshClub()
      const [row] = await db
        .insert(activity)
        .values({ clubId, templateKey: "padel" })
        .returning()
      const renamed = await activities.renameActivityRecord(clubId, {
        id: row.id,
        name: "  Pádel Pro  ",
      })
      expect(renamed.name).toBe("Pádel Pro")
      const cleared = await activities.renameActivityRecord(clubId, {
        id: row.id,
        name: "   ",
      })
      expect(cleared.name).toBeNull()
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses to rename another club's activity", async () => {
      const [own] = await activitiesOf(CLUB_ID)
      await expect(
        activities.renameActivityRecord(CLUB_B_ID, { id: own.id, name: "x" })
      ).rejects.toThrow(/errors\.activity\.notFound/)
      const [after] = await activitiesOf(CLUB_ID)
      expect(after.name).toBeNull()
    })

    describe("setActivityEnabled (platform API)", () => {
      it("creates the activity on first enable, after existing ones", async () => {
        const clubId = await freshClub()
        await db
          .insert(activity)
          .values({ clubId, templateKey: "pilates", sortOrder: 4 })
        const result = await activities.setActivityEnabled(
          clubId,
          "padel",
          true
        )
        expect(result).toMatchObject({
          ok: true,
          activity: { templateKey: "padel", active: true, sortOrder: 5 },
        })
        // Enabling again is a no-op.
        await activities.setActivityEnabled(clubId, "padel", true)
        const rows = await activitiesOf(clubId)
        expect(rows.filter((r) => r.templateKey === "padel")).toHaveLength(1)
        await db.delete(club).where(eq(club.id, clubId))
      })

      // Unfinished templates (available: false) are covered by the
      // enableRefusal unit tests; every template is available today.
      it("rejects unknown templates", async () => {
        const clubId = await freshClub()
        expect(
          await activities.setActivityEnabled(clubId, "quidditch", true)
        ).toEqual({ ok: false, reason: "unknownTemplate" })
        await db.delete(club).where(eq(club.id, clubId))
      })

      it("adds pilates next to padel, once", async () => {
        const clubId = await freshClub()
        const first = await activities.setActivityEnabled(
          clubId,
          "pilates",
          true
        )
        expect(first).toMatchObject({
          ok: true,
          created: true,
          activity: { templateKey: "pilates", active: true, sortOrder: 1 },
        })
        expect(
          await activities.setActivityEnabled(clubId, "pilates", true)
        ).toMatchObject({ ok: true, created: false })
        expect(
          (await activities.listActivityRecords(clubId)).map(
            (a) => a.templateKey
          )
        ).toEqual(["padel", "pilates"])
        await db.delete(club).where(eq(club.id, clubId))
      })

      it("keeps at least one activity enabled", async () => {
        const clubId = await freshClub()
        expect(
          await activities.setActivityEnabled(clubId, "padel", false)
        ).toEqual({ ok: false, reason: "lastActive" })

        // With another active activity, disabling padel is allowed.
        await db.insert(activity).values({ clubId, templateKey: "pilates" })
        const disabled = await activities.setActivityEnabled(
          clubId,
          "padel",
          false
        )
        expect(disabled).toMatchObject({
          ok: true,
          activity: { active: false },
        })
        await db.delete(club).where(eq(club.id, clubId))
      })

      it("reports disabling an activity the club doesn't have", async () => {
        const clubId = await freshClub()
        // pilates is unfinished, but disabling is still checked and allowed.
        expect(
          await activities.setActivityEnabled(clubId, "pilates", false)
        ).toEqual({ ok: false, reason: "notFound" })
        await db.delete(club).where(eq(club.id, clubId))
      })
    })
  })

  describe("customers, profiles and spaces (P1)", () => {
    const loadCustomers = () => import("@/lib/customers.server")
    const loadSpaces = () => import("@/lib/spaces.server")
    let customers: Awaited<ReturnType<typeof loadCustomers>>
    let spaces: Awaited<ReturnType<typeof loadSpaces>>
    let padelId: string

    const base = {
      email: "p@example.com",
      phone: "600000000",
      gender: "Male" as const,
    }

    beforeAll(async () => {
      customers = await loadCustomers()
      spaces = await loadSpaces()
      const [padel] = await db
        .select()
        .from(activity)
        .where(
          and(eq(activity.clubId, CLUB_ID), eq(activity.templateKey, "padel"))
        )
      padelId = padel.id
    })

    it("links courts without an activity to the club's padel activity", async () => {
      await db
        .update(space)
        .set({ activityId: null })
        .where(eq(space.id, COURT1_ID))
      const list = await spaces.listSpaceRecords(CLUB_ID)
      expect(list.find((c) => c.id === COURT1_ID)?.activityId).toBe(padelId)
    })

    it("stores a customer's level in their padel profile", async () => {
      const created = await customers.createCustomerRecord(CLUB_ID, {
        ...base,
        fullName: "Level Customer",
        category: "C5",
      })
      const [profile] = await db
        .select()
        .from(customerActivityProfile)
        .where(eq(customerActivityProfile.customerId, created.id))
      expect(profile).toMatchObject({ templateKey: "padel", level: "C5" })

      await customers.updateCustomerRecord(CLUB_ID, {
        id: created.id,
        ...base,
        fullName: "Level Customer",
        category: "C4",
      })
      const profiles = await db
        .select()
        .from(customerActivityProfile)
        .where(eq(customerActivityProfile.customerId, created.id))
      expect(profiles.map((p) => p.level)).toEqual(["C4"])
    })

    it("lists the profile level, or none without a profile", async () => {
      await customers.createCustomerRecord(CLUB_ID, {
        ...base,
        fullName: "Has Profile",
        category: "C6",
      })
      await db.insert(customer).values({ ...base, fullName: "No Profile" })
      const list = await customers.listCustomerRecords(CLUB_ID)
      const levelOf = (name: string) =>
        list.find((p) => p.fullName === name)?.category
      expect(levelOf("Has Profile")).toBe("C6")
      expect(levelOf("No Profile")).toBeNull()
    })

    it("matches a booking name to exactly one customer", async () => {
      const ana = await customers.createCustomerRecord(CLUB_ID, {
        ...base,
        fullName: "Ana Ruiz",
        category: "C5",
      })
      expect(await customers.findCustomerIdByName("  ana   ruiz ")).toBe(ana.id)
      expect(await customers.findCustomerIdByName("Ana")).toBeNull()

      // Two customers with the same name (other phones) are ambiguous.
      await customers.createCustomerRecord(CLUB_ID, {
        ...base,
        phone: "611111111",
        fullName: "ANA RUIZ",
        category: "C6",
      })
      expect(await customers.findCustomerIdByName("Ana Ruiz")).toBeNull()
    })

    it("removes the profile and unlinks bookings when a customer is deleted", async () => {
      const gone = await customers.createCustomerRecord(CLUB_ID, {
        ...base,
        fullName: "Leaving Customer",
        category: "C5",
      })
      const [booking] = await db
        .insert(reservation)
        .values({
          spaceId: COURT1_ID,
          customerName: "Leaving Customer",
          customerId: gone.id,
          bookedBy: "Front Desk",
          date: "2026-01-01",
          startTime: "10:00",
          durationMinutes: 90,
          paymentStatus: "paid",
          clubId: CLUB_ID,
        })
        .returning()

      await customers.deleteCustomerRecord(gone.id)

      const profiles = await db
        .select()
        .from(customerActivityProfile)
        .where(eq(customerActivityProfile.customerId, gone.id))
      expect(profiles).toHaveLength(0)
      const [after] = await db
        .select()
        .from(reservation)
        .where(eq(reservation.id, booking.id))
      expect(after).toMatchObject({
        customerId: null,
        customerName: "Leaving Customer",
      })
    })

    it("gives a new club's courts its padel activity", async () => {
      const { createClubRecord } = await import("@/lib/clubs.server")
      const created = await createClubRecord({
        name: `Spaces ${randomUUID()}`,
        status: "active",
      })
      const [clubPadel] = await db
        .select()
        .from(activity)
        .where(eq(activity.clubId, created.id))
      const rows = await db
        .select()
        .from(space)
        .where(eq(space.clubId, created.id))
      expect(rows).toHaveLength(4)
      expect(new Set(rows.map((r) => r.activityId))).toEqual(
        new Set([clubPadel.id])
      )
      await db.delete(space).where(eq(space.clubId, created.id))
      await db.delete(club).where(eq(club.id, created.id))
    })

    it("deletes a provisioned club with its activities and courts", async () => {
      const { createClubRecord, deleteClubRecord } =
        await import("@/lib/clubs.server")
      const created = await createClubRecord({
        name: `Doomed ${randomUUID()}`,
        status: "active",
      })
      await deleteClubRecord(created.id)
      expect(await activitiesOfClub(created.id)).toHaveLength(0)
      const rows = await db
        .select()
        .from(space)
        .where(eq(space.clubId, created.id))
      expect(rows).toHaveLength(0)
    })

    async function activitiesOfClub(clubId: string) {
      return db.select().from(activity).where(eq(activity.clubId, clubId))
    }
  })

  describe("customer activities (customers.server)", () => {
    const loadCustomers = () => import("@/lib/customers.server")
    let customers: Awaited<ReturnType<typeof loadCustomers>>

    beforeAll(async () => {
      customers = await loadCustomers()
    })

    const person = {
      email: "c@example.com",
      phone: "600000000",
      gender: "Female" as const,
    }

    // A throwaway club with padel and pilates. Deleting the club cascades.
    async function padelAndPilatesClub() {
      const clubId = randomUUID()
      await db
        .insert(club)
        .values({ id: clubId, name: `Club ${clubId}`, slug: `club-${clubId}` })
      const [padel, pilates] = await db
        .insert(activity)
        .values([
          { clubId, templateKey: "padel", sortOrder: 0 },
          { clubId, templateKey: "pilates", sortOrder: 1 },
        ])
        .returning()
      return { clubId, padelId: padel.id, pilatesId: pilates.id }
    }

    it("lists each activity's own customers", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      await customers.createCustomerRecord(
        clubId,
        { ...person, fullName: "Padel Only", category: "D5" },
        padelId
      )
      const student = await customers.createCustomerRecord(
        clubId,
        // A level sent for an activity without levels is dropped.
        { ...person, fullName: "Pilates Only", category: "D5" },
        pilatesId
      )
      expect(student.category).toBeNull()

      const names = async (templateKey?: string) =>
        (await customers.listCustomerRecords(clubId, templateKey)).map(
          (p) => p.fullName
        )
      expect(await names("padel")).toEqual(["Padel Only"])
      expect(await names("pilates")).toEqual(["Pilates Only"])
      // Without an activity: everyone, e.g. to sign someone up to a class.
      expect(await names()).toEqual(["Padel Only", "Pilates Only"])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("needs a level for an activity with levels, and an active activity", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      await expect(
        customers.createCustomerRecord(
          clubId,
          { ...person, fullName: "No Level", category: null },
          padelId
        )
      ).rejects.toThrow("errors.activity.levelRequired")
      await db
        .update(activity)
        .set({ active: false })
        .where(eq(activity.id, pilatesId))
      await expect(
        customers.createCustomerRecord(
          clubId,
          { ...person, fullName: "Off", category: null },
          pilatesId
        )
      ).rejects.toThrow("errors.activity.notFound")
      // Nothing was saved by either refusal.
      expect(await customers.listCustomerRecords(clubId)).toEqual([])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("removes from one list, and deletes once in none", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      const both = await customers.createCustomerRecord(
        clubId,
        { ...person, fullName: "Both", category: "D6" },
        padelId
      )
      await customers.updateCustomerRecord(
        clubId,
        { id: both.id, ...person, fullName: "Both", category: null },
        pilatesId
      )
      // Saving from the students list keeps the padel level.
      const [inPadel] = await customers.listCustomerRecords(clubId, "padel")
      expect(inPadel.category).toBe("D6")

      expect(
        await customers.removeCustomerFromActivity(both.id, "pilates")
      ).toEqual({ id: both.id, deleted: false })
      expect(await customers.listCustomerRecords(clubId, "pilates")).toEqual([])
      expect(await customers.listCustomerRecords(clubId, "padel")).toHaveLength(
        1
      )

      expect(
        await customers.removeCustomerFromActivity(both.id, "padel")
      ).toEqual({ id: both.id, deleted: true })
      expect(await customers.listCustomerRecords(clubId)).toEqual([])
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("shares customers and their levels across the organization's clubs", async () => {
      const a = await padelAndPilatesClub()
      const b = await padelAndPilatesClub()
      const shared = await customers.createCustomerRecord(
        a.clubId,
        { ...person, fullName: "Shared", category: "D5" },
        a.padelId
      )
      // Club B lists them in its own padel, with the same level.
      expect(await customers.listCustomerRecords(b.clubId, "padel")).toEqual([
        expect.objectContaining({ id: shared.id, category: "D5" }),
      ])
      // A level changed from club B is the level everywhere.
      await customers.updateCustomerRecord(
        b.clubId,
        { id: shared.id, ...person, fullName: "Shared", category: "D4" },
        b.padelId
      )
      expect(
        (await customers.listCustomerRecords(a.clubId, "padel"))[0].category
      ).toBe("D4")
      // Removing them from padel in club B removes them in club A too (and
      // deletes them, since padel was their only activity).
      expect(
        await customers.removeCustomerFromActivity(shared.id, "padel")
      ).toEqual({ id: shared.id, deleted: true })
      expect(await customers.listCustomerRecords(a.clubId, "padel")).toEqual([])
      // Deleting a club leaves the organization's customers.
      const kept = await customers.createCustomerRecord(
        a.clubId,
        { ...person, fullName: "Kept", category: "D5" },
        a.padelId
      )
      await db.delete(club).where(eq(club.id, a.clubId))
      expect(
        (await customers.listCustomerRecords(b.clubId, "padel")).map(
          (c) => c.id
        )
      ).toEqual([kept.id])
      await db.delete(club).where(eq(club.id, b.clubId))
    })

    it("identifies a customer by phone digits and name", async () => {
      const { clubId, padelId, pilatesId } = await padelAndPilatesClub()
      const marta = await customers.createCustomerRecord(
        clubId,
        {
          ...person,
          phone: "+54 9 11 4000-1000",
          fullName: "Marta Gil",
          category: "D5",
        },
        padelId
      )
      // A family shares the phone: another name is another customer.
      await customers.createCustomerRecord(
        clubId,
        {
          ...person,
          phone: "5491140001000",
          fullName: "Lucía Gil",
          category: "D6",
        },
        padelId
      )
      // The same person, written differently, in the same activity.
      await expect(
        customers.createCustomerRecord(
          clubId,
          {
            ...person,
            phone: "54 9 11 4000 1000",
            fullName: " marta  GIL ",
            category: "D5",
          },
          padelId
        )
      ).rejects.toThrow("errors.customer.exists")
      // In another activity: the form can add them there instead.
      const outside = customers.createCustomerRecord(
        clubId,
        {
          ...person,
          phone: "5491140001000",
          fullName: "Marta Gil",
          category: null,
        },
        pilatesId
      )
      await expect(outside).rejects.toThrow(
        "errors.customer.existsOutsideActivity"
      )
      await expect(outside).rejects.toThrow(marta.id)
      await customers.addCustomerToActivity(clubId, marta.id, pilatesId, null)
      expect(
        (await customers.listCustomerRecords(clubId, "pilates")).map(
          (c) => c.id
        )
      ).toEqual([marta.id])
      // Renaming someone onto Marta is refused outright.
      const other = await customers.createCustomerRecord(
        clubId,
        { ...person, phone: "600 111 222", fullName: "Other", category: "D5" },
        padelId
      )
      await expect(
        customers.updateCustomerRecord(
          clubId,
          {
            id: other.id,
            ...person,
            phone: "5491140001000",
            fullName: "Marta Gil",
            category: "D5",
          },
          padelId
        )
      ).rejects.toThrow("errors.customer.exists")
      // A phone needs digits; the index backs the check up.
      await expect(
        customers.createCustomerRecord(
          clubId,
          {
            ...person,
            phone: "sin teléfono",
            fullName: "Nadie",
            category: "D5",
          },
          padelId
        )
      ).rejects.toThrow("errors.customer.phoneInvalid")
      await expect(
        db
          .insert(customer)
          .values({ ...person, phone: "5491140001000", fullName: "MARTA GIL" })
      ).rejects.toMatchObject({
        cause: {
          constraint: "customer_organization_id_phone_key_name_key_unique",
        },
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("keeps customers within their organization", async () => {
      const { withOrganizationScope } = await import("@/db/tenant")
      const orgId = randomUUID()
      await db.insert(schema.organization).values({
        id: orgId,
        slug: `customers-${orgId}`,
        name: "Customers Other",
      })
      const theirs = await customers.createCustomerRecord(CLUB_ID, {
        ...person,
        fullName: "Same Name",
        category: "D5",
      })
      // The same name and phone is a different customer in another one.
      const [elsewhere] = await db
        .insert(customer)
        .values({ ...person, fullName: "Same Name", organizationId: orgId })
        .returning()
      expect(elsewhere.id).not.toBe(theirs.id)
      await withOrganizationScope(orgId, async () => {
        await expect(
          customers.requireOrganizationCustomer(theirs.id)
        ).rejects.toThrow("errors.customer.notFound")
        expect(await customers.findCustomerIdByName("Same Name")).toBe(
          elsewhere.id
        )
        // Deleting by another organization's id is a no-op.
        await customers.deleteCustomerRecord(theirs.id)
      })
      expect(
        await customers.requireOrganizationCustomer(theirs.id)
      ).toMatchObject({ id: theirs.id })
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, orgId))
    })
  })

  describe("recurring reservations (reservation-series.server)", () => {
    const loadSeries = () => import("@/lib/reservation-series.server")
    let rs: Awaited<ReturnType<typeof loadSeries>>

    beforeAll(async () => {
      rs = await loadSeries()
    })

    // Madrid is UTC+1 in March: 10:00 there on 2026-03-01, a Sunday.
    const NOW = new Date("2026-03-01T09:00:00Z")
    const AUTHOR = { name: "Front Desk", userId: null }

    // A throwaway padel club with its default courts. Deleting it cascades.
    async function clubWithCourt() {
      const clubId = randomUUID()
      await db
        .insert(club)
        .values({ id: clubId, name: `Club ${clubId}`, slug: `club-${clubId}` })
      await db.insert(activity).values({ clubId, templateKey: "padel" })
      const spaces = await import("@/lib/spaces.server")
      await spaces.seedDefaultSpaces(clubId)
      const [court] = await spaces.listSpaceRecords(clubId)
      return { clubId, courtId: court.id }
    }

    function weekly(overrides: Partial<RecurrenceRule> = {}): RecurrenceRule {
      return {
        frequency: "weekly",
        interval: 1,
        weekdays: [1],
        monthlyBy: null,
        startDate: "2026-03-02", // a Monday
        until: null,
        count: null,
        exdates: [],
        ...overrides,
      }
    }

    function input(courtId: string, rule: RecurrenceRule) {
      return {
        spaceId: courtId,
        customerName: "Turno Fijo",
        startTime: "20:00",
        durationMinutes: 90,
        rule,
      }
    }

    async function bookings(seriesId: string) {
      return db
        .select()
        .from(reservation)
        .where(eq(reservation.seriesId, seriesId))
        .orderBy(reservation.seriesDate)
    }

    async function seriesRow(seriesId: string) {
      const [row] = await db
        .select()
        .from(reservationSeries)
        .where(eq(reservationSeries.id, seriesId))
      return row
    }

    function create(clubId: string, courtId: string, rule = weekly()) {
      return rs.createReservationSeriesRecord(
        clubId,
        input(courtId, rule),
        AUTHOR,
        NOW
      )
    }

    it("creates one unpaid booking per date, past the advance window", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId)
      expect(series.generatedUntil).toBe("2027-03-01")
      const rows = await bookings(series.id)
      // Every Monday for a year, far beyond the 30-day advance window.
      expect(rows).toHaveLength(53)
      expect(rows[0]).toMatchObject({
        date: "2026-03-02",
        seriesDate: "2026-03-02",
        customerName: "Turno Fijo",
        startTime: "20:00",
        paymentStatus: "unpaid",
      })
      expect(rows.every((r) => r.paymentStatus === "unpaid")).toBe(true)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("holds the advance window on the first date", async () => {
      const { clubId, courtId } = await clubWithCourt()
      await expect(
        create(clubId, courtId, weekly({ startDate: "2026-04-20" }))
      ).rejects.toMatchObject({ code: "errors.booking.tooFar" })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses dates the club is closed, until they're skipped", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const daily: RecurrenceRule = {
        ...weekly({ count: 7 }),
        frequency: "daily",
        weekdays: [],
      }
      // Sundays are closed by default.
      await expect(create(clubId, courtId, daily)).rejects.toMatchObject({
        code: "errors.reservation.seriesClosed",
        params: { dates: "2026-03-08", all: "2026-03-08" },
      })
      const series = await create(clubId, courtId, {
        ...daily,
        exdates: ["2026-03-08"],
      })
      expect(await bookings(series.id)).toHaveLength(6)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses a date the space is taken, naming it", async () => {
      const { clubId, courtId } = await clubWithCourt()
      await db.insert(reservation).values({
        spaceId: courtId,
        customerName: "Someone Else",
        bookedBy: "Front Desk",
        date: "2026-03-16",
        startTime: "21:00",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId,
      })
      await expect(
        create(clubId, courtId, weekly({ count: 4 }))
      ).rejects.toMatchObject({
        code: "errors.reservation.seriesConflicts",
        params: { dates: "2026-03-16" },
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("fills ahead, skipping a taken date for good", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId)
      await db.insert(reservation).values({
        spaceId: courtId,
        customerName: "Someone Else",
        bookedBy: "Front Desk",
        date: "2027-03-15",
        startTime: "20:00",
        durationMinutes: 60,
        paymentStatus: "paid",
        clubId,
      })
      const later = new Date("2026-03-20T09:00:00Z")
      await rs.fillReservationSeriesAhead(clubId, later)
      await rs.fillReservationSeriesAhead(clubId, later)
      const dates = (await bookings(series.id)).map((r) => r.date)
      expect(dates.at(-1)).toBe("2027-03-08")
      expect(dates).not.toContain("2027-03-15")
      expect(dates).toHaveLength(54)
      expect(await seriesRow(series.id)).toMatchObject({
        generatedUntil: "2027-03-20",
        exdates: ["2027-03-15"],
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("deletes one date for good, or the following ones", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId, weekly({ count: 6 }))
      const rows = await bookings(series.id)

      await rs.deleteReservationRecord(clubId, rows[1].id, "this", NOW)
      expect((await seriesRow(series.id)).exdates).toEqual(["2026-03-09"])

      await rs.deleteReservationRecord(clubId, rows[3].id, "following", NOW)
      expect((await bookings(series.id)).map((r) => r.date)).toEqual([
        "2026-03-02",
        "2026-03-16",
      ])
      expect(await seriesRow(series.id)).toMatchObject({
        until: "2026-03-22",
        occurrenceCount: null,
      })
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("deletes all upcoming dates, keeping past ones and their payment", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId, weekly({ count: 4 }))
      const rows = await bookings(series.id)
      await db
        .update(reservation)
        .set({ paymentStatus: "paid" })
        .where(eq(reservation.id, rows[0].id))

      // A week in: the 2026-03-02 booking is over.
      const weekIn = new Date("2026-03-08T12:00:00Z")
      await rs.deleteReservationRecord(clubId, rows[2].id, "all", weekIn)
      expect(await bookings(series.id)).toMatchObject([
        { date: "2026-03-02", paymentStatus: "paid" },
      ])
      expect((await seriesRow(series.id)).until).toBe("2026-03-02")
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("refuses deleting a series booking inside the cancellation cutoff", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId, weekly({ count: 3 }))
      const rows = await bookings(series.id)
      // 11:00 in Madrid on the day of the first booking (20:00).
      const sameDay = new Date("2026-03-02T10:00:00Z")
      await expect(
        rs.deleteReservationRecord(clubId, rows[0].id, "all", sameDay)
      ).rejects.toMatchObject({ code: "errors.booking.cutoffPassed" })
      expect(await bookings(series.id)).toHaveLength(3)
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("edits every booking in place, keeping each one's payment", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId, weekly({ count: 3 }))
      const rows = await bookings(series.id)
      await db
        .update(reservation)
        .set({ paymentStatus: "partial" })
        .where(eq(reservation.id, rows[1].id))

      const result = await rs.updateReservationSeriesRecord(
        clubId,
        {
          ...input(courtId, weekly({ count: 3 })),
          id: rows[0].id,
          scope: "all",
          date: "2026-03-02",
          customerName: "Otro Nombre",
          startTime: "19:00",
          confirmed: false,
          // Only the edited booking's own.
          paymentStatus: "paid",
        },
        { date: "2026-03-01", time: "10:00" }
      )
      expect(result).toEqual({ saved: true })
      expect(await bookings(series.id)).toMatchObject([
        {
          customerName: "Otro Nombre",
          startTime: "19:00",
          paymentStatus: "paid",
        },
        {
          customerName: "Otro Nombre",
          startTime: "19:00",
          paymentStatus: "partial",
        },
        {
          customerName: "Otro Nombre",
          startTime: "19:00",
          paymentStatus: "unpaid",
        },
      ])
      expect((await seriesRow(series.id)).customerName).toBe("Otro Nombre")
      await db.delete(club).where(eq(club.id, clubId))
    })

    it("splits the series on a new rule, asking before it drops paid dates", async () => {
      const { clubId, courtId } = await clubWithCourt()
      const series = await create(clubId, courtId, weekly({ count: 4 }))
      const rows = await bookings(series.id)
      await db
        .update(reservation)
        .set({ paymentStatus: "paid" })
        .where(eq(reservation.id, rows[3].id))
      // From the third booking on: every two weeks instead.
      const edit = {
        ...input(courtId, weekly({ interval: 2, count: 2 })),
        id: rows[2].id,
        scope: "following" as const,
        date: "2026-03-16",
        confirmed: false,
      }
      const clock = { date: "2026-03-01", time: "10:00" }

      expect(
        await rs.updateReservationSeriesRecord(clubId, edit, clock)
      ).toEqual({ saved: false, removedReservations: 1, removedPaid: 1 })
      await rs.updateReservationSeriesRecord(
        clubId,
        { ...edit, confirmed: true },
        clock
      )
      expect((await bookings(series.id)).map((r) => r.date)).toEqual([
        "2026-03-02",
        "2026-03-09",
      ])
      expect((await seriesRow(series.id)).until).toBe("2026-03-15")
      const [split] = await db
        .select()
        .from(reservationSeries)
        .where(
          and(
            eq(reservationSeries.clubId, clubId),
            sql`${reservationSeries.id} <> ${series.id}`
          )
        )
      expect(split).toMatchObject({
        startDate: "2026-03-16",
        repeatInterval: 2,
      })
      expect((await bookings(split.id)).map((r) => r.date)).toEqual([
        "2026-03-16",
        "2026-03-30",
      ])
      await db.delete(club).where(eq(club.id, clubId))
    })
  })

  describe("communications (communication-settings, message-templates, customer-groups, whatsapp-contacts)", () => {
    const load = async () => ({
      settings: await import("@/lib/communication-settings.server"),
      templates: await import("@/lib/message-templates.server"),
      groups: await import("@/lib/customer-groups.server"),
      contacts: await import("@/lib/whatsapp-contacts.server"),
      customers: await import("@/lib/customers.server"),
    })
    let m: Awaited<ReturnType<typeof load>>

    beforeAll(async () => {
      m = await load()
    })

    beforeEach(async () => {
      await db.delete(schema.messageTemplate)
      await db.delete(schema.customerGroup)
      await db.delete(schema.whatsappContact)
      await db.delete(schema.clubCommunications)
      await db.delete(schema.organizationCommunications)
    })

    async function insertCustomer(fullName: string, phone: string) {
      const [row] = await db
        .insert(customer)
        .values({ fullName, email: "c@test.dev", phone, gender: "Female" })
        .returning({ id: customer.id })
      return row.id
    }

    async function appErrorCode(promise: Promise<unknown>) {
      try {
        await promise
      } catch (error) {
        return (error as { code?: string }).code
      }
      return undefined
    }

    describe("settings", () => {
      it("starts off, with the defaults", async () => {
        const { DEFAULT_ORGANIZATION_COMMUNICATIONS } =
          await import("@/lib/communications")
        expect(await m.settings.getOrganizationCommunicationsRecord()).toEqual(
          DEFAULT_ORGANIZATION_COMMUNICATIONS
        )
        expect(await m.settings.getClubFaqRecord(CLUB_ID)).toBe("")
      })

      it("saves only the patched fields", async () => {
        await m.settings.updateOrganizationCommunicationsRecord({
          faq: "Reglas",
          reminderHoursBefore: 6,
        })
        expect(
          await m.settings.updateOrganizationCommunicationsRecord({
            enabled: true,
          })
        ).toMatchObject({
          enabled: true,
          faq: "Reglas",
          reminderHoursBefore: 6,
          botEnabled: true,
        })
      })

      it("keeps a FAQ per club", async () => {
        await m.settings.updateClubFaqRecord(CLUB_ID, "Precio: $20.000")
        await m.settings.updateClubFaqRecord(CLUB_ID, "Precio: $22.000")
        expect(await m.settings.getClubFaqRecord(CLUB_ID)).toBe(
          "Precio: $22.000"
        )
        expect(await m.settings.getClubFaqRecord(CLUB_B_ID)).toBe("")
      })

      it("refuses reminder hours outside 1–72", async () => {
        await expect(
          m.settings.updateOrganizationCommunicationsRecord({
            reminderHoursBefore: 100,
          })
        ).rejects.toMatchObject({
          cause: {
            constraint: "organization_communications_reminder_hours_check",
          },
        })
      })
    })

    describe("templates", () => {
      it("creates the system templates once", async () => {
        await m.templates.ensureSystemTemplates()
        const listed = await m.templates.listMessageTemplateRecords()
        expect(listed.map((t) => t.purpose).sort()).toEqual([
          "reservation_cancelled_ack",
          "reservation_reminder",
        ])
        expect(listed.every((t) => t.system && t.status === "draft")).toBe(true)
      })

      it("gives a system template another name when a broadcast took it", async () => {
        await m.templates.createMessageTemplateRecord({
          name: "Recordatorio de reserva",
          category: "marketing",
          body: "Hola {cliente}, novedades.",
        })
        const reminder = (await m.templates.listMessageTemplateRecords()).find(
          (t) => t.purpose === "reservation_reminder"
        )
        expect(reminder?.name).toBe("Recordatorio de reserva (sistema)")
      })

      it("refuses a duplicate name, ignoring case and spaces", async () => {
        const input = {
          name: "Promo",
          category: "marketing" as const,
          body: "Hola {cliente}, hay promo.",
        }
        await m.templates.createMessageTemplateRecord(input)
        expect(
          await appErrorCode(
            m.templates.createMessageTemplateRecord({
              ...input,
              name: "  promo ",
            })
          )
        ).toBe("errors.template.nameTaken")
      })

      it("refuses an invalid body", async () => {
        expect(
          await appErrorCode(
            m.templates.createMessageTemplateRecord({
              name: "Mala",
              category: "marketing",
              body: "Hola, nos vemos el {fecha} temprano",
            })
          )
        ).toBe("errors.template.invalidBody")
      })

      it("sends an edited template back to draft, clearing the rejection", async () => {
        const created = await m.templates.createMessageTemplateRecord({
          name: "Promo",
          category: "marketing",
          body: "Hola {cliente}, hay promo.",
        })
        await db
          .update(schema.messageTemplate)
          .set({ status: "rejected", rejectionReason: "Formato" })
          .where(eq(schema.messageTemplate.id, created.id))
        const updated = await m.templates.updateMessageTemplateRecord(
          created.id,
          { name: "Promo", category: "utility", body: "Hola {cliente}, aviso." }
        )
        expect(updated).toMatchObject({
          status: "draft",
          rejectionReason: null,
          category: "utility",
        })
      })

      it("keeps system templates utility and undeletable", async () => {
        const reminder = (await m.templates.listMessageTemplateRecords()).find(
          (t) => t.purpose === "reservation_reminder"
        )
        if (!reminder) throw new Error("no reminder")
        const updated = await m.templates.updateMessageTemplateRecord(
          reminder.id,
          {
            name: reminder.name,
            category: "marketing",
            body: "Hola {cliente}, tu reserva es el {fecha} a las {hora}.",
          }
        )
        expect(updated.category).toBe("utility")
        expect(
          await appErrorCode(
            m.templates.deleteMessageTemplateRecord(reminder.id)
          )
        ).toBe("errors.template.system")
      })
    })

    describe("telegram (telegram.server)", () => {
      // A stand-in for the communications service: records what it gets.
      const requests: { method: string; path: string; body: unknown }[] = []
      let putAnswer: { status: number; body: object } = {
        status: 201,
        body: { id: "x", channel: "telegram", botUsername: "padel_bot" },
      }
      let server: Server
      const saved = { ...process.env }
      let t: typeof TelegramServer

      beforeAll(async () => {
        server = createServer((req, res) => {
          let raw = ""
          req.on("data", (chunk: Buffer) => (raw += String(chunk)))
          req.on("end", () => {
            requests.push({
              method: req.method ?? "",
              path: req.url ?? "",
              body: raw ? (JSON.parse(raw) as unknown) : null,
            })
            const reply =
              req.method === "PUT"
                ? putAnswer
                : req.method === "GET"
                  ? { status: 200, body: { messages: [], nextCursor: null } }
                  : { status: 201, body: { id: randomUUID() } }
            res.writeHead(reply.status, { "content-type": "application/json" })
            res.end(JSON.stringify(reply.body))
          })
        })
        await new Promise<void>((resolve) => server.listen(0, resolve))
        const { port } = server.address() as AddressInfo
        process.env.COMMUNICATIONS_URL = `http://127.0.0.1:${port}`
        process.env.COMMUNICATIONS_API_KEY = "test-key"
        process.env.BETTER_AUTH_SECRET = "integration-secret"
        t = await import("@/lib/telegram.server")
      })
      afterAll(async () => {
        process.env = saved
        await new Promise((resolve) => server.close(resolve))
      })
      beforeEach(async () => {
        requests.length = 0
        await db.delete(schema.telegramBot)
        await db
          .insert(schema.telegramBot)
          .values({ id: "bot1", username: "padel_bot" })
      })

      const sent = () =>
        requests
          .filter((r) => r.method === "POST")
          .map(
            (r) =>
              r.body as {
                to: string
                text: string
                buttons?: { payload: string }[]
                requestContact?: string
                idempotencyKey: string
              }
          )
      const message = (id: string, fields: object) => ({
        id,
        senderId: "bot1",
        channel: "telegram" as const,
        contactId: "42",
        kind: "text",
        body: "",
        buttonPayload: null,
        ...fields,
      })
      const contacts = () =>
        db
          .select({
            customerId: schema.telegramContact.customerId,
            chatId: schema.telegramContact.chatId,
            consent: schema.telegramContact.consent,
          })
          .from(schema.telegramContact)

      it("links by the personal link, then records consent", async () => {
        const ana = await insertCustomer("Ana Gómez", "11 1111 1111")
        const info = await t.getCustomerTelegramRecord(ana)
        expect(info).toMatchObject({ botUsername: "padel_bot", contact: null })
        const token = new URL(info.link ?? "").searchParams.get("start")

        await t.handleTelegramMessage(
          message("m1", { body: `/start ${token}` })
        )
        // A redelivered event sends the same idempotency key.
        await t.handleTelegramMessage(
          message("m1", { body: `/start ${token}` })
        )
        expect(await contacts()).toEqual([
          { customerId: ana, chatId: "42", consent: "unknown" },
        ])
        const [hello, again] = sent()
        expect(hello.text).toContain("¡Hola, Ana!")
        expect(hello.buttons?.map((b) => b.payload)).toEqual([
          "consent:yes",
          "consent:no",
        ])
        expect(again.idempotencyKey).toBe(hello.idempotencyKey)

        await t.handleTelegramMessage(
          message("m2", { kind: "button_reply", buttonPayload: "consent:yes" })
        )
        expect((await contacts())[0].consent).toBe("opted_in")
        await t.handleTelegramMessage(message("m3", { body: "BAJA" }))
        expect((await contacts())[0].consent).toBe("opted_out")
        // An old "No, gracias" doesn't undo the BAJA.
        await t.handleTelegramMessage(
          message("m4", { kind: "button_reply", buttonPayload: "consent:no" })
        )
        expect((await t.getCustomerTelegramRecord(ana)).contact).toMatchObject({
          consent: "opted_out",
        })
      })

      it("links a family by a shared phone, and asks unknown chats", async () => {
        const ana = await insertCustomer("Ana Gómez", "11 2222-3333")
        const luis = await insertCustomer("Luis Gómez", "+54 9 11 2222 3333")
        await insertCustomer("Otra", "11 9999-0000")

        await t.handleTelegramMessage(message("m1", { body: "hola" }))
        expect(sent()[0].requestContact).toBe("Compartir mi teléfono")

        await t.handleTelegramMessage(
          message("m2", { kind: "contact", body: "5491122223333" })
        )
        expect((await contacts()).map((c) => c.customerId).sort()).toEqual(
          [ana, luis].sort()
        )
        expect(sent()[1].text).toContain("¡Hola, Ana y Luis!")

        await t.handleTelegramMessage(
          message("m3", {
            contactId: "77",
            kind: "contact",
            body: "5491100000000",
          })
        )
        expect(sent()[2].text).toContain("No encontramos ese teléfono")
      })

      it("asks for the phone when the link is forged or stale", async () => {
        await t.handleTelegramMessage(
          message("m1", {
            body: "/start AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          })
        )
        expect(sent()[0]).toMatchObject({
          requestContact: "Compartir mi teléfono",
        })
        expect(sent()[0].text).toContain("Ese link ya no sirve")
        expect(await contacts()).toEqual([])
      })

      it("ignores another bot's messages", async () => {
        await t.handleTelegramMessage(
          message("m1", { senderId: "other", body: "/start" })
        )
        expect(sent()).toEqual([])
      })

      it("unlinks, by staff or when the customer blocks the bot", async () => {
        const ana = await insertCustomer("Ana", "11 2222-3333")
        const bea = await insertCustomer("Bea", "11 4444-5555")
        await db.insert(schema.telegramContact).values([
          { botId: "bot1", customerId: ana, chatId: "42" },
          { botId: "bot1", customerId: bea, chatId: "43" },
        ])
        expect(
          [...(await t.telegramContactsOf([ana, bea])).keys()].sort()
        ).toEqual([ana, bea].sort())
        expect(await t.customerChatIds(ana)).toEqual(["42"])

        await t.unlinkCustomerTelegramRecord(ana)
        await t.unlinkBlockedChat("43")
        expect(await contacts()).toEqual([])
      })

      it("registers the bot through the service", async () => {
        await db.delete(schema.telegramBot)
        putAnswer = {
          status: 201,
          body: { id: "x", channel: "telegram", botUsername: "club_bot" },
        }
        const { bot, created } = await t.putTelegramBotRecord({
          botToken: "123:abc",
          label: "Bot",
        })
        expect(created).toBe(true)
        expect(bot).toMatchObject({ username: "club_bot", label: "Bot" })
        expect(requests.at(-1)).toMatchObject({
          method: "PUT",
          path: `/tenants/${DEFAULT_ORGANIZATION_ID}/senders/${bot.id}`,
          body: { channel: "telegram", botToken: "123:abc" },
        })

        putAnswer = { status: 400, body: { message: "Unauthorized" } }
        await expect(
          t.putTelegramBotRecord({ botToken: "bad", label: "" })
        ).rejects.toMatchObject({ status: 400 })
        expect(await t.getTelegramBot()).toMatchObject({ username: "club_bot" })
      })
    })

    describe("groups", () => {
      it("adds members once, counts them and drops them with the customer", async () => {
        const group = await m.groups.createCustomerGroupRecord({
          name: "Martes",
          description: "",
        })
        const ana = await insertCustomer("Ana", "11 1111 1111")
        const bea = await insertCustomer("Bea", "11 2222 2222")

        expect(
          await m.groups.addCustomerGroupMembers(group.id, [ana, bea, ana])
        ).toEqual({ added: 2 })
        expect(await m.groups.addCustomerGroupMembers(group.id, [ana])).toEqual(
          { added: 0 }
        )
        expect(
          (await m.groups.listCustomerGroupMemberRecords(group.id)).map(
            (r) => r.fullName
          )
        ).toEqual(["Ana", "Bea"])
        expect(await m.groups.listCustomerGroupRecords()).toMatchObject([
          { name: "Martes", memberCount: 2, memberNames: ["Ana", "Bea"] },
        ])

        await db.delete(customer).where(eq(customer.id, bea))
        const [listed] = await m.groups.listCustomerGroupRecords()
        expect(listed).toMatchObject({
          name: "Martes",
          memberCount: 1,
          memberNames: ["Ana"],
        })

        await m.groups.removeCustomerGroupMember(group.id, ana)
        expect(await m.groups.listCustomerGroupRecords()).toMatchObject([
          { memberCount: 0, memberNames: [] },
        ])
        expect(await m.groups.listCustomerGroupMemberRecords(group.id)).toEqual(
          []
        )
      })

      it("refuses unknown customers and duplicate names", async () => {
        const group = await m.groups.createCustomerGroupRecord({
          name: "Martes",
          description: "",
        })
        expect(
          await appErrorCode(
            m.groups.addCustomerGroupMembers(group.id, [randomUUID()])
          )
        ).toBe("errors.customer.notFound")
        expect(
          await appErrorCode(
            m.groups.createCustomerGroupRecord({
              name: "MARTES",
              description: "",
            })
          )
        ).toBe("errors.customerGroup.nameTaken")
      })
    })

    describe("consent per phone", () => {
      it("is shared by everyone with the phone's digits", async () => {
        await insertCustomer("Ana", "+54 11 3333-4444")
        await insertCustomer("Hija de Ana", "541133334444")
        await insertCustomer("Otra", "11 5555 6666")

        await m.contacts.setWhatsappConsent(
          "54 11 3333 4444",
          "opted_out",
          "staff",
          null
        )
        const listed = await m.customers.listCustomerRecords(CLUB_ID)
        const consent = Object.fromEntries(
          listed.map((c) => [c.fullName, c.whatsappConsent])
        )
        expect(consent).toEqual({
          Ana: "opted_out",
          "Hija de Ana": "opted_out",
          Otra: "unknown",
        })

        await m.contacts.setWhatsappConsent(
          "+54 11 3333-4444",
          "opted_in",
          "customer",
          null
        )
        const [row] = await db.select().from(schema.whatsappContact)
        expect(row).toMatchObject({
          consent: "opted_in",
          consentSource: "customer",
        })
      })
    })
    describe("reminder cost estimate", () => {
      it("prices one reminder per booking of the last 30 days that would get one", async () => {
        const { estimateReminderCost } =
          await import("@/lib/reminder-cost.server")
        const { todayInZone } = await import("@/lib/tz")
        const { addDays } = await import("@/lib/recurrence")
        const today = todayInZone(DEFAULT_RESERVATION_SETTINGS.timezone)
        const ana = await insertCustomer("Ana", "11 2222-3333")
        const out = await insertCustomer("Beto", "11 4444-5555")
        const noPhone = await insertCustomer("Caro", "123")
        await m.contacts.setWhatsappConsent(
          "11 4444-5555",
          "opted_out",
          "customer",
          null
        )
        const booking = {
          customerName: "x",
          bookedBy: "Front Desk",
          startTime: "18:00",
          durationMinutes: 60,
          paymentStatus: "unpaid" as const,
          spaceId: COURT1_ID,
          clubId: CLUB_ID,
        }
        await db.insert(reservation).values([
          { ...booking, customerId: ana, date: addDays(today, -1) },
          { ...booking, customerId: ana, date: addDays(today, -5) },
          { ...booking, customerId: out, date: addDays(today, -2) },
          { ...booking, customerId: noPhone, date: addDays(today, -3) },
          { ...booking, customerId: null, date: addDays(today, -4) },
          // Outside the period: not counted.
          { ...booking, customerId: ana, date: addDays(today, -40) },
          { ...booking, customerId: ana, date: addDays(today, 2) },
          // Another club's counts too.
          {
            ...booking,
            spaceId: COURT_B_ID,
            clubId: CLUB_B_ID,
            customerId: ana,
            date: addDays(today, -1),
          },
        ])

        const estimate = await estimateReminderCost()
        expect(estimate).toMatchObject({
          days: 30,
          priced: 3,
          unpriced: 0,
          undeliverable: 0,
          withoutReminder: 3,
        })
        expect(estimate.total).toBeCloseTo(3 * 0.026)
      })
    })

    describe("conversations (conversation*.server, whatsapp-inbound.server)", () => {
      // A stand-in for the communications service: records what it gets.
      const requests: { method: string; body: unknown }[] = []
      let server: Server
      const saved = { ...process.env }
      let c: typeof ConversationsServer
      let inbound: typeof ConversationInbound
      let replies: typeof ConversationReplies
      let w: typeof WhatsappInbound
      const PHONE = "5491122223333"
      // What the service answers for a conversation's messages, newest first.
      let thread: {
        id?: string
        kind?: string
        direction: "in" | "out"
        body: string
      }[] = []

      beforeAll(async () => {
        server = createServer((req, res) => {
          let raw = ""
          req.on("data", (chunk: Buffer) => (raw += String(chunk)))
          req.on("end", () => {
            requests.push({
              method: req.method ?? "",
              body: raw ? (JSON.parse(raw) as unknown) : null,
            })
            res.writeHead(req.method === "GET" ? 200 : 201, {
              "content-type": "application/json",
            })
            res.end(
              JSON.stringify(
                req.method === "GET"
                  ? { messages: thread, nextCursor: null }
                  : { id: randomUUID(), messages: [] }
              )
            )
          })
        })
        await new Promise<void>((resolve) => server.listen(0, resolve))
        const { port } = server.address() as AddressInfo
        process.env.COMMUNICATIONS_URL = `http://127.0.0.1:${port}`
        process.env.COMMUNICATIONS_API_KEY = "test-key"
        process.env.BETTER_AUTH_SECRET = "integration-secret"
        c = await import("@/lib/conversations.server")
        inbound = await import("@/lib/conversation-inbound.server")
        replies = await import("@/lib/conversation-replies.server")
        w = await import("@/lib/whatsapp-inbound.server")
      })
      afterAll(async () => {
        process.env = saved
        await new Promise((resolve) => server.close(resolve))
      })
      beforeEach(async () => {
        requests.length = 0
        thread = []
        await db.delete(schema.conversation)
        await db.delete(schema.whatsappSender)
        await db.delete(schema.telegramBot)
      })

      const sender = (id = "own", clubId: string | null = null) =>
        db.insert(schema.whatsappSender).values({
          id,
          clubId,
          phoneNumberId: `pn-${id}`,
          wabaId: "waba",
          displayPhone: "+54 11 0000-0000",
        })
      // A contact last written to about a club: their messages are about it.
      const about = async (clubId: string, contactId = PHONE) => {
        const { noteOutboundClub } =
          await import("@/lib/conversation-club.server")
        await noteOutboundClub("whatsapp", "own", [contactId], clubId)
      }
      const whatsapp = (
        id: string,
        fields: Partial<Parameters<typeof w.handleWhatsappMessage>[0]> = {}
      ) =>
        w.handleWhatsappMessage({
          id,
          channel: "whatsapp",
          senderId: "own",
          contactId: PHONE,
          contactName: "Ana WhatsApp",
          kind: "text",
          body: "¿Tienen pista mañana?",
          receivedAt: new Date(),
          replyToClubId: null,
          ...fields,
        })
      const listed = async () =>
        (await c.listConversationRecords()).map((x) => ({
          clubId: x.clubId,
          customerId: x.customerId,
          needsAttention: x.needsAttention,
        }))
      const posted = () =>
        requests
          .filter((r) => r.method === "POST")
          .map(
            (r) =>
              r.body as {
                text?: string
                metadata: Record<string, string>
                idempotencyKey?: string
              }
          )

      it("files a message with its customer, flagged once", async () => {
        await sender()
        const ana = await insertCustomer("Ana Gómez", "11 2222-3333")
        const at = new Date("2026-12-18T10:00:00Z")
        await whatsapp("m1", { receivedAt: at })

        const [item] = await c.listConversationRecords()
        expect(item).toMatchObject({
          clubId: null,
          clubName: null,
          customerId: ana,
          customerName: "Ana Gómez",
          contactName: "Ana WhatsApp",
          needsAttention: true,
          lastMessageText: "¿Tienen pista mañana?",
          lastMessageDirection: "in",
        })

        // Handled, then the same event again: it isn't flagged again.
        await c.markConversationHandled(item.id)
        await whatsapp("m1", { receivedAt: at })
        expect((await listed())[0].needsAttention).toBe(false)
      })

      it("counts the conversations needing attention, the latest first", async () => {
        await sender()
        await insertCustomer("Ana Gómez", "11 2222-3333")
        await whatsapp("m1", {
          contactId: "5491100000001",
          contactName: "Primero",
          receivedAt: new Date("2026-12-18T10:00:00Z"),
        })
        await whatsapp("m2", { receivedAt: new Date("2026-12-18T11:00:00Z") })
        await whatsapp("m3", {
          contactId: "5491100000002",
          contactName: "Atendido",
        })
        const handled = (await c.listConversationRecords()).find(
          (x) => x.contactName === "Atendido"
        )
        await c.markConversationHandled(handled!.id)

        const attention = await c.conversationAttentionRecord()
        expect(attention.count).toBe(2)
        expect(attention.latest.map((x) => x.name)).toEqual([
          "Ana Gómez",
          "Primero",
        ])
        expect(attention.latest[0]).toMatchObject({
          lastMessageText: "¿Tienen pista mañana?",
        })
      })

      it("ignores a number that isn't the organization's", async () => {
        await sender()
        await whatsapp("m1", { senderId: "other" })
        expect(await listed()).toEqual([])
      })

      it("finds the club it's about: who wrote last, where they book, or none yet", async () => {
        await sender()
        await whatsapp("m1", { contactId: "5491100000001" })
        expect(await listed()).toEqual([
          { clubId: null, customerId: null, needsAttention: true },
        ])

        await about(CLUB_B_ID, "5491100000002")
        await whatsapp("m2", { contactId: "5491100000002" })
        expect(
          (await listed()).filter((x) => x.clubId === CLUB_B_ID)
        ).toHaveLength(1)

        const ana = await insertCustomer("Ana", "11 2222-3333")
        const { todayInZone } = await import("@/lib/tz")
        await db.insert(reservation).values({
          customerName: "Ana",
          customerId: ana,
          bookedBy: "Front Desk",
          startTime: "18:00",
          durationMinutes: 60,
          paymentStatus: "unpaid",
          spaceId: COURT1_ID,
          clubId: CLUB_ID,
          date: todayInZone(DEFAULT_RESERVATION_SETTINGS.timezone),
        })
        await whatsapp("m3")
        expect((await listed()).filter((x) => x.customerId === ana)).toEqual([
          { clubId: CLUB_ID, customerId: ana, needsAttention: true },
        ])
      })

      it("starts a chat on a club's own number about that club", async () => {
        await sender("own", CLUB_B_ID)
        await whatsapp("m1")
        // The only number: the inbox doesn't say which.
        expect((await c.listConversationRecords())[0]).toMatchObject({
          clubId: CLUB_B_ID,
          senderPhone: null,
        })
        await sender("shared")
        await whatsapp("m2", { senderId: "shared" })
        const both = await c.listConversationRecords()
        expect(new Set(both.map((x) => x.clubId))).toEqual(
          new Set([CLUB_B_ID, null])
        )
        expect(both.every((x) => x.senderPhone !== null)).toBe(true)
      })

      it("opts a phone out with BAJA and answers it, without flagging", async () => {
        await sender()
        await insertCustomer("Ana", "11 2222-3333")
        await whatsapp("m1", { body: "  Baja!! " })

        const contacts = await db
          .select({
            phoneKey: schema.whatsappContact.phoneKey,
            consent: schema.whatsappContact.consent,
          })
          .from(schema.whatsappContact)
        expect(contacts.map((x) => x.consent)).toEqual([
          "opted_out",
          "opted_out",
        ])
        expect(contacts.map((x) => x.phoneKey).sort()).toEqual(
          ["1122223333", PHONE].sort()
        )
        expect(posted()[0]).toMatchObject({
          idempotencyKey: "whatsapp-reply:m1",
          metadata: { purpose: "keyword" },
        })
        expect(posted()[0].text).toContain("ALTA")
        expect((await listed())[0].needsAttention).toBe(false)
      })

      it("sends staff replies in the window, and refuses them after 24 hours", async () => {
        await sender()
        await about(CLUB_ID)
        const { userId } = await insertStaff()
        await whatsapp("m1")
        const [item] = await c.listConversationRecords()
        const key = randomUUID()
        await replies.sendConversationReply(userId, item.id, {
          text: "Sí, a las 19",
          key,
        })
        expect(posted()[0]).toMatchObject({
          text: "Sí, a las 19",
          idempotencyKey: `staff:${key}`,
          metadata: { purpose: "staff", clubId: CLUB_ID },
        })
        expect((await c.listConversationRecords())[0]).toMatchObject({
          needsAttention: false,
          takenOver: true,
          lastMessageDirection: "out",
          lastMessageText: "Sí, a las 19",
        })

        await db
          .update(schema.conversation)
          .set({ lastInboundAt: new Date(Date.now() - 25 * 3600 * 1000) })
        await expect(
          replies.sendConversationReply(userId, item.id, {
            text: "¿Seguís ahí?",
            key: randomUUID(),
          })
        ).rejects.toMatchObject({ code: "errors.conversation.windowClosed" })
      })

      it("sends templates only as the phone's consent allows, under any of its keys", async () => {
        await db.delete(schema.whatsappContact)
        await db.delete(schema.messageTemplate)
        await sender()
        const { userId } = await insertStaff()
        await insertCustomer("Ana", "11 2222-3333")
        const template = (category: "marketing" | "utility") =>
          db
            .insert(schema.messageTemplate)
            .values({
              name: `t-${category}`,
              purpose: "broadcast",
              category,
              body: "Hola {cliente}, ¿te sirve otro horario?",
              status: "approved",
              serviceTemplateId: `svc-${category}`,
            })
            .returning({ id: schema.messageTemplate.id })
            .then((rows) => rows[0].id)
        const marketing = await template("marketing")
        const utility = await template("utility")
        await whatsapp("m1")
        const [item] = await c.listConversationRecords()
        const send = (templateId: string) =>
          replies.sendConversationTemplate(userId, item.id, {
            templateId,
            key: randomUUID(),
          })

        expect((await c.getConversationRecord(item.id)).consent).toBe("unknown")
        await expect(send(marketing)).rejects.toMatchObject({
          code: "errors.conversation.noConsent",
        })
        await send(utility)
        expect((await c.listConversationRecords())[0].lastMessageText).toBe(
          "Hola Ana, ¿te sirve otro horario?"
        )

        // Staff opt the customer out from the drawer: the digits as typed,
        // without the country code the conversation's number has.
        await m.contacts.setWhatsappConsent(
          "1122223333",
          "opted_out",
          "staff",
          userId
        )
        expect((await c.getConversationRecord(item.id)).consent).toBe(
          "opted_out"
        )
        await expect(send(utility)).rejects.toMatchObject({
          code: "errors.conversation.optedOut",
        })

        // The customer's ALTA afterwards is the latest decision.
        await whatsapp("m2", { body: "ALTA" })
        await send(marketing)
      })

      it("fills a template with the picked club, else the conversation's", async () => {
        await db.delete(schema.messageTemplate)
        await sender()
        const { userId } = await insertStaff()
        const [{ id: templateId }] = await db
          .insert(schema.messageTemplate)
          .values({
            name: "t-club",
            purpose: "broadcast",
            category: "utility",
            body: "Hola {cliente}, te esperamos en {club} hoy.",
            status: "approved",
            serviceTemplateId: "svc-club",
          })
          .returning({ id: schema.messageTemplate.id })
        await whatsapp("m1")
        const [item] = await c.listConversationRecords()
        const send = (clubId?: string) =>
          replies.sendConversationTemplate(userId, item.id, {
            templateId,
            clubId,
            key: randomUUID(),
          })
        await expect(send()).rejects.toMatchObject({
          code: "errors.campaign.clubRequired",
        })
        await expect(send("nope")).rejects.toMatchObject({
          code: "errors.club.notFound",
        })
        await send(CLUB_B_ID)
        const [sent] = await c.listConversationRecords()
        expect(sent.clubId).toBe(CLUB_B_ID)
        expect(sent.lastMessageText).toContain(`en ${sent.clubName} hoy`)
        // Now it has a club, so none has to be picked.
        await send()
      })

      it("sends a broadcast, about a club only when its template is", async () => {
        const campaigns = await import("@/lib/message-campaigns.server")
        await db.delete(schema.messageCampaign)
        await db.delete(schema.messageTemplate)
        await sender()
        const { userId } = await insertStaff()
        const ana = await insertCustomer("Ana", "11 2222-3333")
        const template = async (name: string, body: string) =>
          (
            await db
              .insert(schema.messageTemplate)
              .values({
                name,
                purpose: "broadcast",
                category: "utility",
                body,
                status: "approved",
                serviceTemplateId: `svc-${name}`,
              })
              .returning({ id: schema.messageTemplate.id })
          )[0].id
        const general = {
          templateId: await template("general", "Hola {cliente}, novedades."),
          groupIds: [],
          customerIds: [ana],
          clubId: CLUB_ID,
        }
        const ofClub = {
          ...general,
          templateId: await template("club", "Hola {cliente}, en {club} hay."),
          clubId: CLUB_B_ID,
        }

        await campaigns.sendCampaignRecord(randomUUID(), userId, general)
        expect(await db.select().from(schema.conversation)).toEqual([])
        await expect(
          campaigns.previewCampaign({ ...ofClub, clubId: null })
        ).rejects.toMatchObject({ code: "errors.campaign.clubRequired" })
        const id = randomUUID()
        await campaigns.sendCampaignRecord(id, userId, ofClub)

        const listedCampaigns = await campaigns.listCampaignRecords()
        expect(
          listedCampaigns.map((x) => [x.templateName, x.clubName !== null])
        ).toEqual([
          ["club", true],
          ["general", false],
        ])
        // The answer to it is about that club.
        await whatsapp("m1")
        expect((await listed())[0].clubId).toBe(CLUB_B_ID)
      })

      it("sends a broadcast from the club's number, or the one picked", async () => {
        const campaigns = await import("@/lib/message-campaigns.server")
        await db.delete(schema.messageTemplate)
        await sender("a", CLUB_ID)
        await sender("b", CLUB_B_ID)
        const ana = await insertCustomer("Ana", "11 2222-3333")
        const request = async (name: string, body: string) => ({
          templateId: (
            await db
              .insert(schema.messageTemplate)
              .values({
                name,
                purpose: "broadcast",
                category: "utility",
                body,
                status: "approved",
                serviceTemplateId: `svc-${name}`,
              })
              .returning({ id: schema.messageTemplate.id })
          )[0].id,
          groupIds: [],
          customerIds: [ana],
        })
        const general = await request("general", "Hola {cliente}, novedades.")
        await expect(campaigns.previewCampaign(general)).rejects.toMatchObject({
          code: "errors.campaign.senderRequired",
        })
        const from = async (
          r: Parameters<typeof campaigns.previewCampaign>[0]
        ) => (await campaigns.previewCampaign(r)).sender?.id
        expect(await from({ ...general, senderId: "a" })).toBe("a")
        const ofClub = await request("club", "Hola {cliente}, en {club} hay.")
        expect(await from({ ...ofClub, clubId: CLUB_B_ID })).toBe("b")
      })

      describe("the assistant (customer-assistant.server)", () => {
        let a: typeof CustomerAssistant
        const usage = {
          inputTokens: {
            total: 100,
            noCache: 100,
            cacheRead: 0,
            cacheWrite: 0,
          },
          outputTokens: { total: 20, text: 20, reasoning: 0 },
        }
        const says = (text: string) => ({
          content: [{ type: "text" as const, text }],
          finishReason: { unified: "stop" as const, raw: "stop" },
          usage,
          warnings: [],
        })
        const calls = (toolName: string, input: object) => ({
          content: [
            {
              type: "tool-call" as const,
              toolCallId: `call-${toolName}`,
              toolName,
              input: JSON.stringify(input),
            },
          ],
          finishReason: { unified: "tool-calls" as const, raw: "tool_calls" },
          usage,
          warnings: [],
        })
        const model = async (
          ...results: (ReturnType<typeof says> | ReturnType<typeof calls>)[]
        ) => {
          const { MockLanguageModelV4 } = await import("ai/test")
          return new MockLanguageModelV4({ doGenerate: results })
        }
        // An inbound message filed, as the event handler leaves it.
        const arrive = async (id: string, clubId: string | null = CLUB_ID) => {
          if (clubId) await about(clubId)
          const receivedAt = new Date()
          const filed = await inbound.recordInboundMessage(
            {
              id,
              channel: "whatsapp",
              senderId: "own",
              contactId: PHONE,
              contactName: "Ana WhatsApp",
              body: "¿Tienen pista mañana?",
              receivedAt,
              replyToClubId: null,
            },
            { customerIds: [], needsAttention: true }
          )
          thread = [{ direction: "in", body: "¿Tienen pista mañana?" }]
          return { conversationId: filed!.conversationId, id, receivedAt }
        }
        beforeAll(async () => {
          a = await import("@/lib/ai/customer-assistant.server")
        })
        beforeEach(async () => {
          await db.delete(schema.botUsage)
          await m.settings.updateOrganizationCommunicationsRecord({
            enabled: true,
            botEnabled: true,
            botDailyLimit: 500,
          })
        })

        it("answers, clears the flag and counts the day", async () => {
          await sender()
          const msg = await arrive("m1")
          const mock = await model(
            says("¡Hola! Sí, mañana hay lugar a las 19.")
          )
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: mock,
            })
          ).toBe("answered")
          // Minimal reasoning, or a reasoning model spends the cap thinking.
          expect(mock.doGenerateCalls[0].providerOptions).toEqual({
            openai: { reasoningEffort: "minimal" },
          })
          expect(posted()[0]).toMatchObject({
            text: "¡Hola! Sí, mañana hay lugar a las 19.",
            idempotencyKey: "assistant:m1",
            metadata: { purpose: "assistant", clubId: CLUB_ID },
          })
          expect((await c.listConversationRecords())[0]).toMatchObject({
            needsAttention: false,
            takenOver: false,
            lastMessageDirection: "out",
          })
          expect(
            await db
              .select({
                replies: schema.botUsage.replies,
                tokens: schema.botUsage.tokens,
              })
              .from(schema.botUsage)
          ).toEqual([{ replies: 1, tokens: 120 }])

          // The same message again (a redelivery, another replica): taken.
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: await model(says("Otra vez")),
            })
          ).toBe("skipped")
          expect(posted()).toHaveLength(1)
        })

        it("hands off: the customer is told and the conversation stays flagged", async () => {
          await sender()
          const msg = await arrive("m1")
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: await model(
                calls("handOff", { reason: "Un reclamo", booking: false }),
                says("")
              ),
            })
          ).toBe("handedOff")
          expect(posted()[0].text).toContain("equipo del club")
          expect(posted()[0].metadata).toMatchObject({
            purpose: "assistant",
            handOffReason: "Un reclamo",
          })
          expect((await listed())[0].needsAttention).toBe(true)
        })

        it("hands off when the answer promises it without calling handOff", async () => {
          await sender()
          const msg = await arrive("m1")
          const text = "Perfecto, ya lo gestiono con el club."
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: await model(says(text)),
            })
          ).toBe("handedOff")
          expect(posted()[0]).toMatchObject({
            text,
            metadata: {
              handOffReason: "Le dijo al cliente que el club le va a responder",
            },
          })
          expect((await listed())[0].needsAttention).toBe(true)
        })

        it("hands off when the model fails, so the customer isn't left waiting", async () => {
          await sender()
          const msg = await arrive("m1")
          const { MockLanguageModelV4 } = await import("ai/test")
          const failing = new MockLanguageModelV4({
            doGenerate: () => Promise.reject(new Error("gateway timeout")),
          })
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: failing,
            })
          ).toBe("failed")
          expect(posted()[0]).toMatchObject({
            idempotencyKey: "assistant:m1",
            metadata: { handOffReason: "No pudo responder" },
          })
          expect(posted()[0].text).toContain("equipo del club")
          expect((await c.listConversationRecords())[0]).toMatchObject({
            needsAttention: true,
            lastMessageDirection: "out",
          })
        })

        it("counts the hour right in any time zone", async () => {
          const { claimConversationReply } =
            await import("@/lib/bot-usage.server")
          await sender()
          const msg = await arrive("m1")
          const zone = process.env.TZ
          // pg sends a Date in the process's zone: the window's start must
          // still be stored as UTC, or every window looks hours old.
          process.env.TZ = "America/Argentina/Buenos_Aires"
          try {
            for (let i = 0; i < 10; i++)
              expect(await claimConversationReply(msg.conversationId)).toBe(
                true
              )
            expect(await claimConversationReply(msg.conversationId)).toBe(false)
          } finally {
            if (zone === undefined) delete process.env.TZ
            else process.env.TZ = zone
          }
        })

        it("stays out when taken over, switched off, or a newer message came", async () => {
          await sender()
          const { userId } = await insertStaff()
          const first = await arrive("m1")
          const second = await arrive("m2")
          expect(
            await a.answerConversation(first.conversationId, first, {
              model: await model(says("Hola")),
            })
          ).toBe("skipped")

          await m.settings.updateOrganizationCommunicationsRecord({
            botEnabled: false,
          })
          expect(
            await a.answerConversation(second.conversationId, second, {
              model: await model(says("Hola")),
            })
          ).toBe("off")

          await m.settings.updateOrganizationCommunicationsRecord({
            botEnabled: true,
          })
          const third = await arrive("m3")
          await c.setConversationTakenOver(userId, third.conversationId, true)
          expect(
            await a.answerConversation(third.conversationId, third, {
              model: await model(says("Hola")),
            })
          ).toBe("skipped")
          expect(posted()).toEqual([])
          expect((await listed())[0].needsAttention).toBe(true)
        })

        it("answers the last message once the conversation is handed back", async () => {
          await sender()
          const { userId } = await insertStaff()
          const msg = await arrive("m1")
          await c.setConversationTakenOver(userId, msg.conversationId, true)
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: await model(says("Hola")),
            })
          ).toBe("skipped")

          const before = await c.setConversationTakenOver(
            userId,
            msg.conversationId,
            false
          )
          // Still unanswered: only the assistant's answer clears it.
          expect((await listed())[0].needsAttention).toBe(true)
          thread = [
            {
              id: "m1",
              kind: "text",
              direction: "in",
              body: "¿Tienen pista mañana?",
            },
          ]
          expect(
            await a.answerLatestMessage(before, {
              model: await model(says("Sí, a las 19.")),
            })
          ).toBe("answered")
          expect(posted()).toHaveLength(1)
          expect(posted()[0]).toMatchObject({
            text: "Sí, a las 19.",
            idempotencyKey: "assistant:m1",
          })
          expect((await listed())[0].needsAttention).toBe(false)
          // Handed back again: that message was answered already.
          expect(
            await a.answerLatestMessage(before, {
              model: await model(says("Otra vez")),
            })
          ).toBe("skipped")
        })

        it("doesn't answer on hand-back once staff wrote last or the window closed", async () => {
          await sender()
          const msg = await arrive("m1")
          const [row] = await db
            .select()
            .from(schema.conversation)
            .where(eq(schema.conversation.id, msg.conversationId))
          const mock = await model(says("Hola"))
          thread = [
            { id: "s1", kind: "text", direction: "out", body: "Te escribo" },
            {
              id: "m1",
              kind: "text",
              direction: "in",
              body: "¿Tienen pista mañana?",
            },
          ]
          expect(await a.answerLatestMessage(row, { model: mock })).toBe(
            "skipped"
          )
          thread = [
            {
              id: "m1",
              kind: "text",
              direction: "in",
              body: "¿Tienen pista mañana?",
            },
          ]
          expect(
            await a.answerLatestMessage(row, {
              model: mock,
              now: new Date(msg.receivedAt.getTime() + 25 * 60 * 60 * 1000),
            })
          ).toBe("skipped")
          expect(mock.doGenerateCalls).toHaveLength(0)
          expect(posted()).toEqual([])
        })

        it("counts nothing when there's no text of the customer's to answer", async () => {
          await sender()
          const msg = await arrive("m1")
          // An audio after the assistant's last answer: no text to read.
          thread = [
            { direction: "in", body: "" },
            { direction: "out", body: "¡Hola! ¿En qué te ayudo?" },
            { direction: "in", body: "Hola" },
          ]
          const mock = await model(says("Hola"))
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: mock,
            })
          ).toBe("skipped")
          expect(mock.doGenerateCalls).toHaveLength(0)
          expect(await db.select().from(schema.botUsage)).toEqual([])
          const [row] = await db
            .select({ replies: schema.conversation.botRepliesInWindow })
            .from(schema.conversation)
          expect(row.replies).toBe(0)
          expect((await listed())[0].needsAttention).toBe(true)
        })

        it("stops at the conversation's hourly and the daily limit", async () => {
          await sender()
          const first = await arrive("m1")
          await db.update(schema.conversation).set({
            botRepliesInWindow: 10,
            botWindowStartedAt: new Date(Date.now() - 10 * 60 * 1000),
          })
          expect(
            await a.answerConversation(first.conversationId, first, {
              model: await model(says("Hola")),
            })
          ).toBe("limited")

          await db
            .update(schema.conversation)
            .set({ botRepliesInWindow: 0, botWindowStartedAt: null })
          await m.settings.updateOrganizationCommunicationsRecord({
            botDailyLimit: 1,
          })
          const second = await arrive("m2")
          expect(
            await a.answerConversation(second.conversationId, second, {
              model: await model(says("Hola")),
            })
          ).toBe("answered")
          const third = await arrive("m3")
          expect(
            await a.answerConversation(third.conversationId, third, {
              model: await model(says("Hola")),
            })
          ).toBe("limited")
          expect(posted()).toHaveLength(1)
          expect((await listed())[0].needsAttention).toBe(true)
        })

        it("moves the conversation to the club the hand-off is for", async () => {
          await sender()
          const [clubB] = await db
            .select({ name: schema.club.name })
            .from(schema.club)
            .where(eq(schema.club.id, CLUB_B_ID))
          const msg = await arrive("m1")
          thread = [{ direction: "in", body: `Mañana 19 en ${clubB.name}` }]
          expect(
            await a.answerConversation(msg.conversationId, msg, {
              model: await model(
                calls("handOff", {
                  reason: "Mañana 19:00",
                  club: clubB.name,
                  booking: true,
                }),
                says("El club te va a confirmar por acá.")
              ),
            })
          ).toBe("handedOff")
          expect(posted()[0].metadata).toMatchObject({
            clubId: CLUB_B_ID,
            handOffReason: `${clubB.name}: Mañana 19:00`,
          })
          expect((await listed())[0]).toMatchObject({
            clubId: CLUB_B_ID,
            needsAttention: true,
          })
        })

        it("doesn't hand off a booking for a club nobody named", async () => {
          await sender()
          const [clubB] = await db
            .select({ name: schema.club.name })
            .from(schema.club)
            .where(eq(schema.club.id, CLUB_B_ID))
          const msg = await arrive("m1")
          const mock = await model(
            calls("handOff", {
              reason: "Mañana 19:00",
              club: clubB.name,
              booking: true,
            }),
            says("¿En cuál de las sedes lo querés?")
          )
          expect(
            await a.answerConversation(msg.conversationId, msg, { model: mock })
          ).toBe("answered")
          expect(JSON.stringify(mock.doGenerateCalls[1].prompt)).toContain(
            "no dijo en qué sede"
          )
          expect(posted()[0].metadata).not.toHaveProperty("handOffReason")
        })

        it("takes a booking on a club's own number as that club's", async () => {
          await sender("own", CLUB_B_ID)
          const [clubA] = await db
            .select({ name: schema.club.name })
            .from(schema.club)
            .where(eq(schema.club.id, CLUB_ID))
          const booking = { reason: "Mañana 19:00", booking: true }
          const msg = await arrive("m1", null)
          const mock = await model(
            calls("handOff", booking),
            says("El club te va a confirmar por acá.")
          )
          expect(
            await a.answerConversation(msg.conversationId, msg, { model: mock })
          ).toBe("handedOff")
          expect(JSON.stringify(mock.doGenerateCalls[0].prompt)).toContain(
            "escribe al número de"
          )
          expect(posted()[0].metadata.clubId).toBe(CLUB_B_ID)

          // Once another club came up, the model has to say which.
          const next = await arrive("m2", null)
          thread = [{ direction: "in", body: `¿Y en ${clubA.name}?` }]
          const unsure = await model(
            calls("handOff", booking),
            calls("handOff", { ...booking, club: clubA.name }),
            says("El club te va a confirmar por acá.")
          )
          await a.answerConversation(next.conversationId, next, {
            model: unsure,
          })
          expect(JSON.stringify(unsure.doGenerateCalls[1].prompt)).toContain(
            "falta la sede"
          )
          expect(posted().at(-1)?.metadata.clubId).toBe(CLUB_ID)
        })

        it("knows every club's FAQ, whichever the conversation is about", async () => {
          await sender()
          await m.settings.updateClubFaqRecord(CLUB_ID, "Hora: $20.000")
          await m.settings.updateClubFaqRecord(CLUB_B_ID, "Hora: $25.000")
          for (const [id, clubId] of [
            ["m1", null],
            ["m2", CLUB_ID],
          ] as const) {
            const msg = await arrive(id, clubId)
            const mock = await model(says("Depende de la sede."))
            expect(
              await a.answerConversation(msg.conversationId, msg, {
                model: mock,
              })
            ).toBe("answered")
            const prompt = JSON.stringify(mock.doGenerateCalls[0].prompt)
            expect(prompt).toContain("Hora: $20.000")
            expect(prompt).toContain("Hora: $25.000")
            expect((await listed())[0].clubId).toBe(clubId)
          }
        })

        it("looks in the number's club, unless asked for another or all", async () => {
          const { buildCustomerTools } =
            await import("@/lib/ai/customer-tools.server")
          const { todayInZone } = await import("@/lib/tz")
          const clubs = [
            { id: CLUB_ID, name: "Sede Alfa", address: "" },
            { id: CLUB_B_ID, name: "Sede Beta", address: "" },
          ]
          const date = todayInZone(DEFAULT_RESERVATION_SETTINGS.timezone)
          const searched = async (homeClubId: string | null, name?: string) => {
            const { availability } = buildCustomerTools({
              clubs,
              homeClubId,
              customerIds: [],
              thread: [],
              now: new Date(),
              message: { id: "m1", receivedAt: new Date() },
              onHandOff: () => {},
            })
            const result = await availability.execute(
              { date, club: name },
              { toolCallId: "t", messages: [], context: {} }
            )
            return (result as { clubs: { club: string }[] }).clubs.map(
              (x) => x.club
            )
          }
          expect(await searched(CLUB_B_ID)).toEqual(["Sede Beta"])
          expect(await searched(CLUB_B_ID, "Alfa")).toEqual(["Sede Alfa"])
          expect(await searched(CLUB_B_ID, "todas")).toHaveLength(2)
          expect(await searched(null)).toHaveLength(2)

          // Having looked in every club, it offers them instead of booking.
          const handOffs: string[] = []
          const tools = buildCustomerTools({
            clubs,
            homeClubId: CLUB_B_ID,
            customerIds: [],
            thread: ["Quiero reservar a las 20"],
            now: new Date(),
            message: { id: "m1", receivedAt: new Date() },
            onHandOff: ({ reason }) => handOffs.push(reason),
          })
          const options = { toolCallId: "t", messages: [], context: {} }
          const booking = { reason: "Hoy 20:00", booking: true }
          await tools.availability.execute({ date, club: "todas" }, options)
          await tools.handOff.execute(booking, options)
          expect(handOffs).toEqual([])
        })

        it("tells every club's free times and the customer's bookings in them", async () => {
          const { buildCustomerTools } =
            await import("@/lib/ai/customer-tools.server")
          const ana = await insertCustomer("Ana", "11 2222-3333")
          await db.insert(reservation).values({
            customerName: "Ana",
            customerId: ana,
            bookedBy: "Front Desk",
            startTime: "18:00",
            durationMinutes: 90,
            paymentStatus: "unpaid",
            spaceId: COURT1_ID,
            clubId: CLUB_ID,
            date: "2026-12-23",
          })
          const tools = buildCustomerTools({
            clubs: [
              { id: CLUB_ID, name: "Centro", address: "Av. Córdoba 1200" },
              { id: CLUB_B_ID, name: "Norte", address: "" },
            ],
            customerIds: [ana],
            thread: [],
            now: new Date("2026-12-21T12:00:00Z"),
            message: { id: "m1", receivedAt: new Date() },
            onHandOff: () => {},
          })
          const options = { toolCallId: "t", messages: [], context: {} }
          const find = async (named?: string) =>
            (await tools.availability.execute(
              { date: "2026-12-23", club: named },
              options
            )) as {
              clubs: {
                club: string
                activities: {
                  freeTimes: { time: string; spaces: number }[]
                }[]
              }[]
            }
          const free = await find()
          expect(free.clubs.map((r) => r.club)).toEqual(["Centro", "Norte"])
          // One club only when it's named, by name or address.
          expect((await find("norte")).clubs.map((r) => r.club)).toEqual([
            "Norte",
          ])
          expect((await find("cordoba")).clubs.map((r) => r.club)).toEqual([
            "Centro",
          ])
          expect(await find("Sur")).toEqual({
            error: expect.stringContaining("Centro, Norte"),
          })
          const times = free.clubs[0].activities[0].freeTimes
          const at = (time: string) =>
            times.find((t) => t.time === time)?.spaces ?? 0
          expect(at("18:00")).toBe(at("10:00") - 1)
          expect(
            await tools.availability.execute(
              { date: "2026-12-01", club: "Norte" },
              options
            )
          ).toEqual({ clubs: [{ club: "Norte", error: "Esa fecha ya pasó." }] })

          expect(await tools.myBookings.execute({}, options)).toEqual({
            bookings: [
              expect.objectContaining({
                club: "Centro",
                date: "2026-12-23",
                weekday: "Miércoles",
                time: "18:00",
                name: "Ana",
              }),
            ],
          })
        })

        describe("booking by itself (assistant-booking.server)", () => {
          // 09:00 in the clubs' time zone (Buenos Aires).
          const NOW = new Date("2027-03-02T12:00:00Z")
          const wish = { date: "2027-03-03", time: "19:00" }
          let ana: string

          beforeEach(() => {
            minutes = 0
            vi.useFakeTimers({ toFake: ["Date"], now: NOW })
          })
          afterEach(() => {
            vi.useRealTimers()
          })
          beforeEach(async () => {
            await sender("own", CLUB_ID)
            await m.settings.updateOrganizationCommunicationsRecord({
              botCanBook: true,
            })
            await db
              .update(clubReservationSettings)
              .set({
                ...DEFAULT_RESERVATION_SETTINGS,
                timezone: "America/Argentina/Buenos_Aires",
              })
              .where(eq(clubReservationSettings.clubId, CLUB_ID))
            ana = await insertCustomer("Ana Reserva", "11 2222-3333")
          })

          let minutes = 0
          // Each message a minute after the one before.
          const write = async (id: string, body: string) => {
            vi.setSystemTime(new Date(NOW.getTime() + ++minutes * 60_000))
            const receivedAt = new Date()
            const filed = await inbound.recordInboundMessage(
              {
                id,
                channel: "whatsapp",
                senderId: "own",
                contactId: PHONE,
                contactName: "Ana WhatsApp",
                body,
                receivedAt,
                replyToClubId: null,
              },
              {
                customerIds: (
                  await db.select({ id: customer.id }).from(customer)
                ).map((x) => x.id),
                needsAttention: true,
              }
            )
            thread = [{ direction: "in", body }]
            vi.setSystemTime(new Date(receivedAt.getTime() + 5_000))
            return { conversationId: filed!.conversationId, id, receivedAt }
          }
          const answer = async (
            msg: Awaited<ReturnType<typeof write>>,
            ...results: Parameters<typeof model>
          ) => {
            const mock = await model(...results)
            const outcome = await a.answerConversation(
              msg.conversationId,
              msg,
              {
                model: mock,
              }
            )
            return { outcome, mock }
          }
          const books = (input: object = wish) => calls("createBooking", input)
          const bookings = () => db.select().from(reservation)

          it("offers first, and books once the next message accepts", async () => {
            const first = await write("m1", "Quiero reservar mañana 19hs")
            // Asking twice in one answer is still only an offer.
            expect(
              (await answer(first, books(), books(), says("¡Reservado!")))
                .outcome
            ).toBe("answered")
            expect(await bookings()).toEqual([])
            expect(posted()[0].text).toMatch(
              /^Hay lugar: .*miércoles 3 de marzo a las 19:00.*¿Te lo reservo\?/
            )
            expect((await listed())[0].needsAttention).toBe(false)

            const second = await write("m2", "Sí")
            expect((await answer(second, books(), says("Listo"))).outcome).toBe(
              "booked"
            )
            const [made, ...rest] = await bookings()
            expect(rest).toEqual([])
            expect(made).toMatchObject({
              clubId: CLUB_ID,
              customerId: ana,
              customerName: "Ana Reserva",
              bookedBy: "Asistente",
              bookedByUserId: null,
              paymentStatus: "unpaid",
              date: wish.date,
              startTime: wish.time,
              sourceMessageId: "m2",
            })
            expect(posted()[1]).toMatchObject({
              text: expect.stringContaining("Te reservé"),
              metadata: { reservationId: made.id, clubId: CLUB_ID },
            })

            // The same yes again: that booking exists already.
            const third = await write("m3", "Sí, dale")
            await answer(third, books(), says("Ya la tenés."))
            expect(await bookings()).toHaveLength(1)
          })

          it("books what was offered, not other details", async () => {
            await answer(await write("m1", "Mañana 19hs"), books(), says(""))
            await answer(
              await write("m2", "Mejor a las 20"),
              books({ ...wish, time: "20:00" }),
              says("")
            )
            expect(await bookings()).toEqual([])
            expect(posted()[1].text).toContain("a las 20:00")
          })

          it("takes the club from an offer only while it stands", async () => {
            // The organization's number: the club has to be said.
            await db.update(schema.whatsappSender).set({ clubId: null })
            const inDefault = { ...wish, club: "Default Club" }
            await answer(
              await write("m1", "Mañana 19hs en Default Club"),
              books(inDefault),
              says("")
            )
            expect(posted()[0].text).toContain("¿Te lo reservo?")

            // A day later it's a new request, which could be for any club.
            minutes += 25 * 60
            const { mock } = await answer(
              await write("m2", "Quiero reservar hoy 19hs"),
              books(),
              says("¿En qué sede?")
            )
            expect(JSON.stringify(mock.doGenerateCalls[1].prompt)).toContain(
              "El cliente no dijo en qué sede"
            )
            expect(posted()[1].text).toBe("¿En qué sede?")

            // A recent one's club is what a bare "sí" is about.
            await answer(
              await write("m3", "En Default Club"),
              books(inDefault),
              says("")
            )
            await answer(await write("m4", "Sí"), books(), says(""))
            expect(await bookings()).toMatchObject([{ clubId: CLUB_ID }])
          })

          it("forgets the offer once staff step in", async () => {
            const { sendConversationReply } =
              await import("@/lib/conversation-replies.server")
            const { userId } = await insertStaff()
            const service = await import("@/lib/communications-service.server")
            const first = await write("m1", "Mañana 19hs")
            const id = first.conversationId
            const offer = async () =>
              (await db.select().from(schema.conversation))[0].botOffer
            const takenOver = (on: boolean) =>
              c.setConversationTakenOver(userId, id, on)

            await answer(first, books(), says(""))
            expect(await offer()).not.toBeNull()
            await sendConversationReply(userId, id, {
              text: "A esa hora hay torneo. ¿Te sirve a las 21?",
              key: "k1",
            })
            expect(await offer()).toBeNull()
            await takenOver(false)
            // This "sí" is to staff.
            await answer(await write("m2", "Sí"), books(), says(""))
            expect(await bookings()).toEqual([])

            await takenOver(true)
            expect(await offer()).toBeNull()
            await takenOver(false)

            // Taken while the offer was on its way: saved after.
            const send = service.sendMessage
            const spy = vi
              .spyOn(service, "sendMessage")
              .mockImplementationOnce(async (...args) => {
                await takenOver(true)
                return send(...args)
              })
            try {
              await answer(await write("m3", "Mañana 19hs"), books(), says(""))
            } finally {
              spy.mockRestore()
            }
            await takenOver(false)
            expect(await offer()).toBeNull()
          })

          it("doesn't book if staff take over while it thinks", async () => {
            const { userId } = await insertStaff()
            await answer(await write("m1", "Mañana 19hs"), books(), says(""))
            const yes = await write("m2", "Sí")
            const mock = await model(books(), says(""))
            const generate = mock.doGenerate.bind(mock)
            let step = 0
            mock.doGenerate = async (options) => {
              if (++step === 1)
                await c.setConversationTakenOver(
                  userId,
                  yes.conversationId,
                  true
                )
              return generate(options)
            }
            expect(
              await a.answerConversation(yes.conversationId, yes, {
                model: mock,
              })
            ).toBe("dropped")
            expect(await bookings()).toEqual([])
          })

          it("doesn't take as accepted an offer that never went out", async () => {
            const first = await write("m1", "Mañana 19hs")
            // They write again while it thinks, so the offer is dropped.
            const mock = await model(books(), says(""))
            const generate = mock.doGenerate.bind(mock)
            let step = 0
            let next: typeof first | undefined
            mock.doGenerate = async (options) => {
              const result = await generate(options)
              if (++step === 2) next = await write("m2", "Dale")
              return result
            }
            expect(
              await a.answerConversation(first.conversationId, first, {
                model: mock,
              })
            ).toBe("dropped")
            await answer(next!, books(), says(""))
            expect(await bookings()).toEqual([])
            expect(posted()).toHaveLength(1)
            expect(posted()[0].text).toContain("¿Te lo reservo?")
          })

          it("tells them it's booked even if they wrote again, or the model failed", async () => {
            await answer(await write("m1", "Mañana 19hs"), books(), says(""))
            const yes = await write("m2", "Sí")
            const mock = await model(books())
            const generate = mock.doGenerate.bind(mock)
            let step = 0
            mock.doGenerate = async (options) => {
              if (++step === 2) {
                await write("m3", "¿Hay estacionamiento?")
                throw new Error("gateway timeout")
              }
              return generate(options)
            }
            expect(
              await a.answerConversation(yes.conversationId, yes, {
                model: mock,
              })
            ).toBe("booked")
            expect(posted()[1].text).toContain("Te reservé")
            // The new question is still there to answer.
            expect((await listed())[0].needsAttention).toBe(true)
          })

          it("leaves a booking it couldn't tell them about to staff", async () => {
            await answer(await write("m1", "Mañana 19hs"), books(), says(""))
            const yes = await write("m2", "Sí")
            const service = await import("@/lib/communications-service.server")
            const send = vi
              .spyOn(service, "sendMessage")
              .mockRejectedValueOnce(new Error("down"))
            try {
              expect((await answer(yes, books(), says(""))).outcome).toBe(
                "failed"
              )
            } finally {
              send.mockRestore()
            }
            expect(await bookings()).toHaveLength(1)
            const [row] = await db.select().from(schema.conversation)
            expect(row.needsAttention).toBe(true)
            expect(row.lastMessageText).toContain("sin avisarle al cliente")
          })

          it("has no booking tool when off, or without one known customer", async () => {
            const toolsOf = async (id: string) => {
              const { mock } = await answer(
                await write(id, "Mañana 19hs"),
                says("Hola")
              )
              return mock.doGenerateCalls[0].tools?.map((t) => t.name)
            }
            expect(await toolsOf("m1")).toContain("createBooking")
            await insertCustomer("Beto Reserva", "11 2222-3333")
            await db.update(schema.conversation).set({ customerId: null })
            expect(await toolsOf("m2")).not.toContain("createBooking")
            await db.delete(customer).where(eq(customer.id, ana))
            await m.settings.updateOrganizationCommunicationsRecord({
              botCanBook: false,
            })
            expect(await toolsOf("m3")).not.toContain("createBooking")
          })

          it("follows the club's rules and the customer's limit", async () => {
            const errorFor = async (id: string, input: object) => {
              const { mock } = await answer(
                await write(id, "Quiero reservar"),
                books(input),
                says("No se puede.")
              )
              return JSON.stringify(mock.doGenerateCalls[1].prompt)
            }
            expect(
              await errorFor("m1", { ...wish, date: "2027-06-01" })
            ).toContain("días de antelación")
            expect(await errorFor("m2", { ...wish, time: "19:07" })).toContain(
              "no está libre"
            )
            expect(
              await errorFor("m3", { ...wish, durationMinutes: 47 })
            ).toContain("Esa duración no se puede")

            await db.insert(reservation).values(
              ["10:00", "12:00"].map((startTime, i) => ({
                spaceId: COURT1_ID,
                clubId: CLUB_ID,
                customerName: "Ana Reserva",
                customerId: ana,
                bookedBy: "Asistente",
                date: "2027-03-04",
                startTime,
                durationMinutes: 60,
                paymentStatus: "unpaid" as const,
                sourceMessageId: `old-${i}`,
              }))
            )
            expect(await errorFor("m4", wish)).toContain("Usá handOff")
            expect(await bookings()).toHaveLength(2)
          })

          it("doesn't put two bookings at once on a space, whoever makes them", async () => {
            const { createReservationRecord } =
              await import("@/lib/reservations.server")
            const slot = {
              spaceId: COURT1_ID,
              customerName: "Alguien",
              bookedBy: "Front Desk",
              date: wish.date,
              startTime: wish.time,
              durationMinutes: 60,
              paymentStatus: "unpaid" as const,
            }
            const results = await Promise.allSettled(
              [0, 30, 0, 30, 0].map((late) =>
                createReservationRecord(CLUB_ID, {
                  ...slot,
                  startTime: `19:${String(late).padStart(2, "0")}`,
                })
              )
            )
            expect(
              results.filter((x) => x.status === "fulfilled")
            ).toHaveLength(1)
            expect(await bookings()).toHaveLength(1)
          })
        })
      })

      describe("reservation confirmations (reservation-reminders, reservation-replies)", () => {
        // 09:00 in the clubs' time zone (Buenos Aires).
        const NOW = new Date("2027-03-02T12:00:00Z")
        const loadModules = async () => ({
          reminders: await import("@/lib/reservation-reminders.server"),
          reservations: await import("@/lib/reservations.server"),
        })
        let r: Awaited<ReturnType<typeof loadModules>>
        let ana: string

        beforeAll(async () => {
          r = await loadModules()
        })
        // Moving a booking checks the real clock (not past, not too far ahead).
        beforeEach(() => {
          vi.useFakeTimers({ toFake: ["Date"], now: NOW })
        })
        afterEach(() => {
          vi.useRealTimers()
        })
        beforeEach(async () => {
          await db.delete(reservation)
          await sender()
          await m.settings.updateOrganizationCommunicationsRecord({
            enabled: true,
            remindersEnabled: true,
            reminderHoursBefore: 24,
          })
          const { updateAppSettingsRecord } =
            await import("@/lib/app-settings.server")
          await updateAppSettingsRecord(CLUB_ID, {
            general: {
              ...DEFAULT_APP_SETTINGS.general,
              address: "Av. Córdoba 1200",
            },
          })
          await db
            .update(clubReservationSettings)
            .set({ timezone: "America/Argentina/Buenos_Aires" })
            .where(eq(clubReservationSettings.clubId, CLUB_ID))
          await m.templates.ensureSystemTemplates()
          await db
            .update(schema.messageTemplate)
            .set({ status: "approved", serviceTemplateId: "svc-1" })
            .where(eq(schema.messageTemplate.purpose, "reservation_reminder"))
          ana = await insertCustomer("Ana Confirma", "11 2222-3333")
        })

        const book = async (
          fields: Partial<typeof reservation.$inferInsert> = {}
        ) => {
          const [row] = await db
            .insert(reservation)
            .values({
              customerName: "Ana Confirma",
              customerId: ana,
              bookedBy: "Front Desk",
              date: "2027-03-02",
              startTime: "19:00",
              durationMinutes: 90,
              paymentStatus: "unpaid",
              spaceId: COURT1_ID,
              clubId: CLUB_ID,
              ...fields,
            })
            .returning({ id: reservation.id })
          return row.id
        }
        const bookingRow = async (id: string) =>
          (await db.select().from(reservation).where(eq(reservation.id, id)))[0]
        interface Batch {
          templateId: string
          recipients: {
            to: string
            variables: string[]
            buttonPayloads: string[]
            metadata: Record<string, string>
            idempotencyKey: string
          }[]
        }
        const batches = () =>
          requests
            .filter((q) => q.method === "POST")
            .map((q) => q.body as Batch)
            .filter((b) => "recipients" in b)
        const press = (id: string, payload: string, fields = {}) =>
          w.handleWhatsappMessage({
            id,
            channel: "whatsapp",
            senderId: "own",
            contactId: PHONE,
            contactName: "Ana WhatsApp",
            kind: "button_reply",
            body: payload.startsWith("confirm") ? "Confirmar" : "Cancelar",
            buttonPayload: payload,
            receivedAt: new Date("2027-03-02T13:00:00Z"),
            replyToClubId: null,
            ...fields,
          })
        const ask = async () => {
          const id = await book()
          await r.reminders.sendDueReminders(NOW)
          const [confirm, cancel] = batches()[0].recipients[0].buttonPayloads
          requests.length = 0
          return { id, confirm, cancel }
        }

        it("asks once about each booking that's near, even with overlapping runs", async () => {
          const due = await book()
          const others = [
            await book({ startTime: "08:00" }),
            await book({ date: "2027-03-03", startTime: "09:30" }),
            await book({ customerId: null, startTime: "21:00" }),
          ]
          await Promise.all([
            r.reminders.sendDueReminders(NOW),
            r.reminders.sendDueReminders(NOW),
          ])
          await r.reminders.sendDueReminders(NOW)

          expect(batches()).toHaveLength(1)
          const [batch] = batches()
          expect(batch.templateId).toBe("svc-1")
          expect(batch.recipients[0]).toMatchObject({
            to: PHONE,
            metadata: {
              purpose: "reminder",
              clubId: CLUB_ID,
              customerId: ana,
              reservationId: due,
            },
          })
          expect(batch.recipients[0].variables).toEqual(
            expect.arrayContaining([
              "Ana Confirma",
              "Av. Córdoba 1200",
              "martes 2 de marzo",
              "19:00",
              "Front Desk",
            ])
          )
          expect(await bookingRow(due)).toMatchObject({
            confirmationStatus: "pending",
            confirmationRequestedAt: NOW,
          })
          for (const id of others)
            expect((await bookingRow(id)).confirmationStatus).toBeNull()
        })

        it("asks nothing when off, opted out, unapproved or without the club's details", async () => {
          const id = await book()
          const run = () => r.reminders.sendDueReminders(NOW)
          await m.settings.updateOrganizationCommunicationsRecord({
            remindersEnabled: false,
          })
          expect(await run()).toEqual({ sent: 0, failed: 0, refused: {} })
          await m.settings.updateOrganizationCommunicationsRecord({
            remindersEnabled: true,
          })

          await m.contacts.setWhatsappConsent(
            "11 2222-3333",
            "opted_out",
            "customer",
            null
          )
          expect((await run()).refused).toEqual({ optedOut: 1 })
          await db.delete(schema.whatsappContact)

          await db
            .update(schema.messageTemplate)
            .set({ status: "pending" })
            .where(eq(schema.messageTemplate.purpose, "reservation_reminder"))
          expect((await run()).refused).toEqual({ notApproved: 1 })
          expect((await r.reminders.reminderWarnings())[0]).toContain(
            "todavía no aprobó"
          )
          await db
            .update(schema.messageTemplate)
            .set({ status: "approved" })
            .where(eq(schema.messageTemplate.purpose, "reservation_reminder"))

          await db
            .update(clubSettings)
            .set({ address: "" })
            .where(eq(clubSettings.clubId, CLUB_ID))
          expect((await run()).refused).toEqual({ missingValues: 1 })
          expect(batches()).toEqual([])
          expect((await bookingRow(id)).confirmationStatus).toBeNull()
        })

        it("goes out on Telegram with buttons when the chat is linked", async () => {
          await db
            .insert(schema.telegramBot)
            .values({ id: "bot1", username: "padel_bot" })
          await db
            .insert(schema.telegramContact)
            .values({ botId: "bot1", customerId: ana, chatId: "42" })
          await book()
          await r.reminders.sendDueReminders(NOW)
          expect(posted()).toEqual([
            expect.objectContaining({
              senderId: "bot1",
              to: "42",
              text: expect.stringContaining("martes 2 de marzo a las 19:00"),
              buttons: [
                {
                  label: "Confirmar",
                  payload: expect.stringMatching(/^confirm:/),
                },
                {
                  label: "Cancelar",
                  payload: expect.stringMatching(/^cancel:/),
                },
              ],
            }),
          ])
        })

        it("saves Confirmar and answers, without flagging it", async () => {
          const { id, confirm } = await ask()
          await press("b1", confirm)
          await press("b1", confirm)
          expect(await bookingRow(id)).toMatchObject({
            confirmationStatus: "confirmed",
            confirmationResponse: "Confirmar",
            confirmationMessageId: "b1",
          })
          expect(posted()[0]).toMatchObject({
            text: expect.stringContaining("Te esperamos el martes 2 de marzo"),
            idempotencyKey: "confirmation-reply:b1",
          })
          expect(await listed()).toEqual([
            { clubId: CLUB_ID, customerId: ana, needsAttention: false },
          ])
        })

        it("saves Cancelar, keeps the booking and flags it; the later answer stands", async () => {
          const { id, confirm, cancel } = await ask()
          await press("b1", cancel)
          expect((await bookingRow(id)).confirmationStatus).toBe("declined")
          expect(posted()[0].text).toContain("recibimos tu cancelación")
          expect((await listed())[0].needsAttention).toBe(true)
          // An older press delivered late changes nothing.
          await press("b0", confirm, {
            receivedAt: new Date("2027-03-02T12:30:00Z"),
          })
          expect((await bookingRow(id)).confirmationStatus).toBe("declined")
          await press("b2", confirm, {
            receivedAt: new Date("2027-03-02T13:05:00Z"),
          })
          expect((await bookingRow(id)).confirmationStatus).toBe("confirmed")
        })

        it("fills in every variable of an edited cancellation answer", async () => {
          await db
            .update(schema.messageTemplate)
            .set({
              body: "{cliente}: {fecha} {hora}, {duracion}, {espacio}, {actividad}, {reservado_por}, {club}, {direccion}",
            })
            .where(
              eq(schema.messageTemplate.purpose, "reservation_cancelled_ack")
            )
          const { cancel } = await ask()
          await press("b1", cancel)
          const { text } = posted()[0]
          expect(text).toContain("martes 2 de marzo 19:00")
          expect(text).toContain("Front Desk")
          expect(text).not.toMatch(/[{}]/)
          // Nor left blank.
          expect(text).not.toMatch(/, ,/)
        })

        it("takes a button only from the booking's own customer", async () => {
          const { id, confirm } = await ask()
          const eva = await insertCustomer("Eva Otra", "11 4444-5555")
          await press("b1", confirm, { contactId: "5491144445555" })
          expect((await bookingRow(id)).confirmationStatus).toBe("pending")
          expect(posted()[0].text).toContain("cambió o ya pasó")
          // Eva's conversation stays Eva's, for staff to look at.
          expect(await listed()).toEqual([
            expect.objectContaining({ customerId: eva, needsAttention: true }),
          ])
        })

        it("lists each booking with its own customer's conversation, looking up only those", async () => {
          const conversationReads = async () => {
            const query = vi.spyOn(Client.prototype, "query")
            try {
              const list = await r.reservations.listReservationRecords(CLUB_ID)
              const reads = query.mock.calls
                .map(
                  ([q]) => q as unknown as { text?: string; values?: unknown[] }
                )
                .filter((q) => q.text?.includes('from "conversation"'))
              return { list, reads }
            } finally {
              query.mockRestore()
            }
          }
          await insertCustomer("Eva Otra", "11 4444-5555")
          await press("b1", "hola", { contactId: "5491144445555" })
          await book({ customerId: null })
          expect((await conversationReads()).reads).toEqual([])

          const { id, confirm } = await ask()
          await press("b2", confirm)
          const { list, reads } = await conversationReads()
          const own = (await c.listConversationRecords()).find(
            (x) => x.customerId === ana
          )
          expect(own).toBeDefined()
          expect(
            list.map((x) => [x.id === id, x.hasCustomer, x.conversationId])
          ).toEqual(
            expect.arrayContaining([
              [true, true, own?.id],
              [false, false, null],
            ])
          )
          expect(reads).toHaveLength(1)
          expect(reads[0].values).toEqual([ana])
        })

        it("asks again once moved, and the old button no longer counts", async () => {
          const { id, confirm } = await ask()
          await press("b1", confirm)
          const move = (fields: object) =>
            r.reservations.updateReservationRecord(CLUB_ID, {
              id,
              spaceId: COURT1_ID,
              customerName: "Ana Confirma",
              date: "2027-03-02",
              startTime: "19:00",
              durationMinutes: 90,
              ...fields,
            })
          // Another length isn't another booking to confirm.
          await move({ durationMinutes: 60 })
          expect((await bookingRow(id)).confirmationStatus).toBe("confirmed")
          await move({ startTime: "20:00" })
          expect(await bookingRow(id)).toMatchObject({
            confirmationStatus: null,
            confirmationResponse: null,
          })

          requests.length = 0
          await press("b2", confirm, {
            receivedAt: new Date("2027-03-02T13:10:00Z"),
          })
          expect((await bookingRow(id)).confirmationStatus).toBeNull()
          expect(posted()[0].text).toContain("cambió o ya pasó")
          expect((await listed())[0].needsAttention).toBe(true)

          await r.reminders.sendDueReminders(NOW)
          expect((await bookingRow(id)).confirmationStatus).toBe("pending")
        })

        it("asks again when staff want, unless it can't be asked", async () => {
          const { id, cancel } = await ask()
          await press("b1", cancel)
          requests.length = 0
          await r.reminders.requestConfirmation(CLUB_ID, id, "k1", NOW)
          expect(batches()[0].recipients[0].idempotencyKey).toBe(
            `reminder:${id}:staff:k1`
          )
          expect(await bookingRow(id)).toMatchObject({
            confirmationStatus: "pending",
            confirmationResponse: null,
          })
          const nobody = await book({ customerId: null, startTime: "21:00" })
          expect(
            await appErrorCode(
              r.reminders.requestConfirmation(CLUB_ID, nobody, "k2", NOW)
            )
          ).toBe("errors.confirmation.noCustomer")
          expect(
            await appErrorCode(
              r.reminders.requestConfirmation(
                CLUB_ID,
                id,
                "k3",
                new Date("2027-03-03T12:00:00Z")
              )
            )
          ).toBe("errors.confirmation.notFound")
        })

        it("takes typed answers through the assistant's tools, for their own bookings", async () => {
          const { buildCustomerTools } =
            await import("@/lib/ai/customer-tools.server")
          const id = await book()
          const handOffs: { reason: string; clubId: string | null }[] = []
          const tools = (customerIds: string[]) =>
            buildCustomerTools({
              clubs: [{ id: CLUB_ID, name: "Centro", address: "" }],
              customerIds,
              thread: ["No puedo, me lesioné"],
              now: NOW,
              message: { id: "m9", receivedAt: NOW },
              onHandOff: (h) => handOffs.push(h),
            })
          const options = { toolCallId: "t", messages: [], context: {} }
          const at = { date: "2027-03-02", time: "19:00" }
          expect(
            await tools([]).cancelBooking.execute(at, options)
          ).toHaveProperty("error")
          expect((await bookingRow(id)).confirmationStatus).toBeNull()

          expect(
            await tools([ana]).cancelBooking.execute(at, options)
          ).toMatchObject({ ok: true })
          expect(await bookingRow(id)).toMatchObject({
            confirmationStatus: "declined",
            confirmationResponse: "No puedo, me lesioné",
            confirmationMessageId: "m9",
          })
          expect(handOffs).toEqual([
            {
              reason: expect.stringContaining("martes 2 de marzo a las 19:00"),
              clubId: CLUB_ID,
            },
          ])
          await tools([ana]).confirmBooking.execute(at, options)
          expect((await bookingRow(id)).confirmationStatus).toBe("confirmed")
        })
      })

      it("links a Telegram chat to the customer picked", async () => {
        await db
          .insert(schema.telegramBot)
          .values({ id: "bot1", username: "padel_bot" })
        await inbound.recordInboundMessage(
          {
            id: "t1",
            channel: "telegram",
            senderId: "bot1",
            contactId: "42",
            contactName: "Ana TG",
            body: "hola",
            receivedAt: new Date(),
            replyToClubId: null,
          },
          { customerIds: [], needsAttention: true }
        )
        const [item] = await c.listConversationRecords()
        expect(item.window.open).toBe(true)
        const ana = await insertCustomer("Ana", "11 2222-3333")
        await c.linkConversationCustomer(item.id, ana)
        expect(
          await db
            .select({
              customerId: schema.telegramContact.customerId,
              chatId: schema.telegramContact.chatId,
            })
            .from(schema.telegramContact)
        ).toEqual([{ customerId: ana, chatId: "42" }])
        expect((await listed())[0].customerId).toBe(ana)
      })
    })
  })
})
