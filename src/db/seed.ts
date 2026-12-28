import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import {
  bypassRlsForProcess,
  withClubScope,
  withOrganizationScope,
} from "@/db/tenant"
import * as schema from "@/db/schema"
import {
  club,
  clubMember,
  coach,
  coachActivity,
  coachClass,
  space,
  customer,
  reservation,
  sale,
  saleItem,
  clubProduct,
  product,
  tournament,
  user,
} from "@/db/schema"
import { seedDefaultSpaces } from "@/lib/spaces.server"
import {
  ensureDefaultActivities,
  listActivityRecords,
  primaryActivityFor,
} from "@/lib/activities.server"
import { activityProvides } from "@/lib/activities/templates"
import { createClassSeriesRecord } from "@/lib/class-series.server"
import type { ClassSeriesInput } from "@/lib/class-series.server"
import { appErrorPayload } from "@/lib/errors"
import { DEFAULT_ORGANIZATION_ID } from "@/lib/organizations"
import { createOrganizationRecord } from "@/lib/organization-provisioning.server"
import { findActiveOrganizationBySlug } from "@/lib/organizations.server"
import { createClubRecord } from "@/lib/clubs.server"
import { reachesEveryClub } from "@/lib/permissions"
import { isoWeekday } from "@/lib/recurrence"
import { createCustomerRecord } from "@/lib/customers.server"
import { seedDefaultReservationSettings } from "@/lib/reservation-settings.server"
import {
  seedCustomers,
  reservationSeeds,
  stockSeeds,
  saleSeeds,
  coachSeeds,
  classSeeds,
  tournamentSeeds,
} from "@/db/seed-data"
import type { UserRole, UserStatus } from "@/lib/users"

// Seeding writes to several clubs, so it sees past row-level security. Its
// clubs and logins go in the default organization (migration 0026).
bypassRlsForProcess(DEFAULT_ORGANIZATION_ID)

// Standalone seed: creates an initial admin user through Better Auth so the
// password is hashed the same way as a real sign-up. Uses a cookie-less auth
// instance because this runs outside an HTTP request context.
const seedAuth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true },
})

// Fixed id matching the one inserted by migration 0004 for the seed/backfill.
const DEFAULT_CLUB_ID = "00000000-0000-0000-0000-000000000001"
// Demo only: a second club so the club switcher has somewhere to switch to.
// Has its own courts/settings but no customers/reservations, which makes tenant
// scoping observable (its pages are empty).
const NORTH_CLUB_ID = "00000000-0000-0000-0000-000000000002"

const email = process.env.SEED_ADMIN_EMAIL ?? "admin@club.test"
const password = process.env.SEED_ADMIN_PASSWORD ?? "admin1234"
const name = process.env.SEED_ADMIN_NAME ?? "Club Admin"

// Creates a club (if missing) with its default activities, spaces (e.g. four
// padel courts) and reservation settings. Idempotent.
async function ensureClub(id: string, clubName: string, slug: string) {
  await db
    .insert(club)
    .values({ id, name: clubName, slug })
    .onConflictDoNothing()
  await ensureDefaultActivities(id)
  await seedDefaultSpaces(id)
  await seedDefaultReservationSettings(id)
  console.log(`✓ Club ready: ${clubName}`)
}

// Maps a club's court numbers (sort order) to court ids for seeding rows.
async function courtIdByNumber(clubId: string): Promise<Map<number, string>> {
  const rows = await db
    .select({ id: space.id, sortOrder: space.sortOrder })
    .from(space)
    .where(eq(space.clubId, clubId))
  return new Map(rows.map((r) => [r.sortOrder, r.id]))
}

async function seedAdmin() {
  try {
    await seedAuth.api.signUpEmail({ body: { email, password, name } })
    console.log(`✓ Seeded admin user: ${email} / ${password}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/exist|unique|already/i.test(message)) {
      console.log(`• Admin user ${email} already exists, skipping.`)
    } else {
      throw err
    }
  }
  // Ensure the admin is always an Owner (idempotent). Owners reach every club
  // of the organization, so they need no memberships.
  await db.update(user).set({ role: "Owner" }).where(eq(user.email, email))
}

// Demo only: North Branch, a second club for multi-club demos and switcher
// tests. The Owner reaches it without a membership.
async function seedNorthBranch() {
  await ensureClub(NORTH_CLUB_ID, "North Branch", "north")
}

// Adds the user to a club (their default club when it's their first).
// Idempotent.
async function ensureMembership(userEmail: string, clubId: string) {
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, userEmail))
    .limit(1)
  if (rows.length === 0) return
  await db
    .insert(clubMember)
    .values({ userId: rows[0].id, clubId })
    .onConflictDoNothing()
}

async function ensureUser(opts: {
  email: string
  name: string
  password: string
  role: UserRole
  status?: UserStatus
  clubId?: string
}) {
  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, opts.email))
    .limit(1)
  if (existing.length > 0) return false
  await seedAuth.api.signUpEmail({
    body: { email: opts.email, password: opts.password, name: opts.name },
  })
  await db
    .update(user)
    .set({
      role: opts.role,
      status: opts.status ?? "active",
    })
    .where(eq(user.email, opts.email))
  if (!reachesEveryClub(opts.role))
    await ensureMembership(opts.email, opts.clubId ?? DEFAULT_CLUB_ID)
  return true
}

async function seedTeam() {
  const team: Omit<Parameters<typeof ensureUser>[0], "password">[] = [
    { name: "Ana Martínez", email: "ana@padelclub.com", role: "Admin" },
    { name: "Diego Ruiz", email: "diego@padelclub.com", role: "Manager" },
    { name: "Laura Fernández", email: "laura@padelclub.com", role: "Coach" },
    {
      name: "Pedro Sánchez",
      email: "pedro@padelclub.com",
      role: "Front Desk",
      status: "archived",
    },
  ]
  let created = 0
  for (const member of team) {
    const added = await ensureUser({ ...member, password: "padel1234" })
    if (added) created++
  }
  console.log(
    created > 0
      ? `✓ Seeded ${created} team member(s)`
      : "• Team members already seeded, skipping."
  )
}

// Seeded bookings and sales name who made them; link the user when the name is
// exactly one user of the club's organization, like migration 0034 did.
async function staffIdsByName(clubId: string) {
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .innerJoin(club, eq(club.organizationId, user.organizationId))
    .where(eq(club.id, clubId))
  const ids = new Map<string, string | null>()
  for (const r of rows) ids.set(r.name, ids.has(r.name) ? null : r.id)
  return (staffName: string) => ids.get(staffName) ?? null
}

async function seedCustomerRoster() {
  const existing = await db.select({ id: customer.id }).from(customer).limit(1)
  if (existing.length > 0) {
    console.log("• Customers already seeded, skipping.")
    return
  }
  // Through the regular write path so each customer also gets a padel profile.
  for (const p of seedCustomers) {
    await createCustomerRecord(DEFAULT_CLUB_ID, p)
  }
  console.log(`✓ Seeded ${seedCustomers.length} customers`)
}

async function seedReservationSchedule() {
  const existing = await db
    .select({ id: reservation.id })
    .from(reservation)
    .limit(1)
  if (existing.length > 0) {
    console.log("• Reservations already seeded, skipping.")
    return
  }
  const today = new Date().toISOString().slice(0, 10)
  const courts = await courtIdByNumber(DEFAULT_CLUB_ID)
  const staffId = await staffIdsByName(DEFAULT_CLUB_ID)
  await db.insert(reservation).values(
    reservationSeeds.map(({ court: courtNumber, ...r }) => {
      const spaceId = courts.get(courtNumber)
      if (!spaceId) throw new Error(`No court #${courtNumber} to seed.`)
      return {
        ...r,
        bookedByUserId: staffId(r.bookedBy),
        spaceId,
        date: today,
        clubId: DEFAULT_CLUB_ID,
      }
    })
  )
  console.log(`✓ Seeded ${reservationSeeds.length} reservations for ${today}`)
}

async function seedInventory() {
  const existing = await db
    .select({ id: clubProduct.id })
    .from(clubProduct)
    .limit(1)
  if (existing.length > 0) {
    console.log("• Inventory already seeded, skipping.")
    return
  }
  const products = await db
    .insert(product)
    .values(
      stockSeeds.map((s) => ({
        organizationId: DEFAULT_ORGANIZATION_ID,
        name: s.name,
        category: s.category,
        cost: s.cost,
        price: s.price,
      }))
    )
    .returning()
  const productByName = new Map(products.map((p) => [p.name, p]))
  const rows = await db
    .insert(clubProduct)
    .values(
      stockSeeds.map((s) => ({
        productId: productByName.get(s.name)!.id,
        price: s.clubPrice ?? null,
        stock: s.stock,
        lowStockThreshold: s.lowStockThreshold,
        clubId: DEFAULT_CLUB_ID,
      }))
    )
    .returning()
  const rowByProduct = new Map(rows.map((r) => [r.productId, r.id]))
  console.log(`✓ Seeded ${rows.length} products`)
  const staffId = await staffIdsByName(DEFAULT_CLUB_ID)

  for (const seed of saleSeeds) {
    const date = new Date(Date.now() - seed.daysAgo * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const [createdSale] = await db
      .insert(sale)
      .values({
        date,
        soldBy: name,
        soldByUserId: staffId(name),
        clubId: DEFAULT_CLUB_ID,
      })
      .returning()
    await db.insert(saleItem).values(
      seed.items.map((line) => {
        const seeded = productByName.get(line.item)
        return {
          saleId: createdSale.id,
          clubId: DEFAULT_CLUB_ID,
          clubProductId: seeded ? (rowByProduct.get(seeded.id) ?? null) : null,
          productId: seeded?.id ?? null,
          name: line.item,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unitCost: seeded?.cost ?? null,
        }
      })
    )
  }
  console.log(`✓ Seeded ${saleSeeds.length} sales`)
}

async function seedCoaching() {
  const existing = await db.select({ id: coach.id }).from(coach).limit(1)
  if (existing.length > 0) {
    console.log("• Coaches already seeded, skipping.")
    return
  }
  const inserted = await db
    .insert(coach)
    .values(
      coachSeeds.map((c) => ({ ...c, organizationId: DEFAULT_ORGANIZATION_ID }))
    )
    .returning()
  const idByName = new Map(inserted.map((c) => [c.name, c.id]))
  console.log(`✓ Seeded ${inserted.length} coaches`)

  const courts = await courtIdByNumber(DEFAULT_CLUB_ID)
  // The demo classes are padel lessons on the padel courts, so every coach
  // teaches padel.
  const padel = await primaryActivityFor(DEFAULT_CLUB_ID, "sessions")
  if (!padel) throw new Error("No padel activity to seed classes for.")
  await db.insert(coachActivity).values(
    inserted.map((c) => ({
      coachId: c.id,
      templateKey: padel.templateKey,
      organizationId: DEFAULT_ORGANIZATION_ID,
    }))
  )
  await db.insert(coachClass).values(
    classSeeds.map((seed) => {
      const spaceId = courts.get(seed.court)
      if (!spaceId) throw new Error(`No court #${seed.court} to seed.`)
      return {
        coachId: idByName.get(seed.coach) ?? null,
        spaceId,
        activityId: padel.id,
        date: new Date(Date.now() + seed.offsetDays * 86_400_000)
          .toISOString()
          .slice(0, 10),
        startTime: seed.startTime,
        durationMinutes: seed.durationMinutes,
        clubId: DEFAULT_CLUB_ID,
      }
    })
  )
  console.log(`✓ Seeded ${classSeeds.length} classes`)
  await seedClassSeries()
}

// One weekly series per activity that runs classes, from tomorrow for 12
// weeks, on its last space at 07:00: a slot the other demo rows and the e2e
// tests leave free. Dates the space is taken on are skipped, as the drawer
// does.
async function seedClassSeries() {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  const coaches = await db
    .select({
      coachId: coachActivity.coachId,
      templateKey: coachActivity.templateKey,
    })
    .from(coachActivity)
    .where(eq(coachActivity.organizationId, DEFAULT_ORGANIZATION_ID))
  const spaces = await db
    .select({
      id: space.id,
      activityId: space.activityId,
      sortOrder: space.sortOrder,
    })
    .from(space)
    .where(eq(space.clubId, DEFAULT_CLUB_ID))
  for (const activity of await listActivityRecords(DEFAULT_CLUB_ID)) {
    if (!activityProvides(activity, "sessions")) continue
    const coachId = coaches.find(
      (c) => c.templateKey === activity.templateKey
    )?.coachId
    const last = spaces
      .filter((s) => s.activityId === activity.id)
      .sort((a, b) => b.sortOrder - a.sortOrder)
      .at(0)
    if (!coachId || !last) continue
    const input: ClassSeriesInput = {
      coachId,
      spaceId: last.id,
      startTime: "07:00",
      durationMinutes: 60,
      rule: {
        frequency: "weekly",
        interval: 1,
        weekdays: [isoWeekday(tomorrow)],
        monthlyBy: null,
        startDate: tomorrow,
        until: null,
        count: 12,
        exdates: [],
      },
    }
    try {
      await createClassSeriesRecord(DEFAULT_CLUB_ID, input)
    } catch (err) {
      const taken = appErrorPayload(err)?.params?.all
      if (typeof taken !== "string") throw err
      await createClassSeriesRecord(DEFAULT_CLUB_ID, {
        ...input,
        rule: { ...input.rule, exdates: taken.split(",") },
      })
    }
  }
  console.log("✓ Seeded a weekly class series per activity")
}

async function seedTournaments() {
  const existing = await db
    .select({ id: tournament.id })
    .from(tournament)
    .limit(1)
  if (existing.length > 0) {
    console.log("• Tournaments already seeded, skipping.")
    return
  }
  await db.insert(tournament).values(
    tournamentSeeds.map(({ offsetDays, ...rest }) => ({
      ...rest,
      date: new Date(Date.now() + offsetDays * 86_400_000)
        .toISOString()
        .slice(0, 10),
      clubId: DEFAULT_CLUB_ID,
    }))
  )
  console.log(`✓ Seeded ${tournamentSeeds.length} tournaments`)
}

// Demo only: a second organization (other.<host>) with one club, provisioned
// the way the platform API does it. Its Owner has the default Owner's email
// with another password, so e2e covers isolation and the same email in two
// organizations.
async function seedOtherOrganization() {
  if (await findActiveOrganizationBySlug("other")) {
    console.log("• Organization other already exists, skipping.")
    return
  }
  const { organization: created } = await createOrganizationRecord({
    slug: "other",
    name: "Otra organización",
    owner: { name: "Otra Admin", email, password: "other1234" },
  })
  const otherClub = await withOrganizationScope(created.id, () =>
    createClubRecord({ name: "Other Club", status: "active" })
  )
  await withClubScope(otherClub.id, () => seedOtherClubData(otherClub.id))
  console.log(`✓ Seeded organization other: ${email} / other1234`)
}

// One row of each kind in Other Club, every name with "Otraorg" in it, so e2e
// can check none of it shows up in the default organization (and that the
// pages do list it in its own).
async function seedOtherClubData(clubId: string) {
  const day = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)
  const courts = await courtIdByNumber(clubId)
  const court = courts.get(1)
  const padel = await primaryActivityFor(clubId, "sessions")
  const staffId = await staffIdsByName(clubId)
  if (!court || !padel) throw new Error("Other Club has no padel court.")

  await createCustomerRecord(clubId, {
    fullName: "Olga Otraorg",
    email: "olga@otraorg.test",
    phone: "+54 9 11 7000 0002",
    gender: "Female",
    category: "C6",
  })
  await db.insert(reservation).values({
    customerName: "Olga Otraorg",
    bookedBy: "Otra Admin",
    bookedByUserId: staffId("Otra Admin"),
    spaceId: court,
    date: day(0),
    startTime: "11:00",
    durationMinutes: 60,
    paymentStatus: "paid",
    clubId,
  })
  const [otherCoach] = await db
    .insert(coach)
    .values({ name: "Oscar Otraorg", phone: "+54 9 11 7000 0001" })
    .returning()
  await db
    .insert(coachActivity)
    .values({ coachId: otherCoach.id, templateKey: padel.templateKey })
  await db.insert(coachClass).values({
    coachId: otherCoach.id,
    spaceId: court,
    activityId: padel.id,
    date: day(1),
    startTime: "10:00",
    durationMinutes: 60,
    clubId,
  })
  // organization_id comes from the scope's default: Other Club's organization.
  const [otherProduct] = await db
    .insert(product)
    .values({ name: "Bolas Otraorg", category: "Drinks", cost: 0.5, price: 1 })
    .returning()
  const [item] = await db
    .insert(clubProduct)
    .values({
      productId: otherProduct.id,
      stock: 10,
      lowStockThreshold: 2,
      clubId,
    })
    .returning()
  const [otherSale] = await db
    .insert(sale)
    .values({
      date: day(-1),
      soldBy: "Otra Admin",
      soldByUserId: staffId("Otra Admin"),
      clubId,
    })
    .returning()
  await db.insert(saleItem).values({
    saleId: otherSale.id,
    clubId,
    clubProductId: item.id,
    productId: otherProduct.id,
    name: otherProduct.name,
    quantity: 2,
    unitPrice: 1,
    unitCost: 0.5,
  })
  await db.insert(tournament).values({
    name: "Torneo Otraorg",
    date: day(10),
    category: "C5",
    format: "elimination",
    maxTeams: 8,
    clubId,
  })
}

// The default `db:seed` only bootstraps what the app needs to start in a clean
// state: the Default Club (with its default courts and settings) and its Owner
// login. No business data.
//
// `--demo` (i.e. `bun run db:seed:demo`, used by the E2E suite) adds a second
// club, a second organization, team users and sample customers/reservations/inventory/coaching.
const includeDemo = process.argv.includes("--demo")

async function main() {
  try {
    // The Default Club row is created by a migration; ensure it exists when
    // seeding a fresh database too.
    await ensureClub(DEFAULT_CLUB_ID, "Default Club", "default")
    await seedAdmin()
    if (includeDemo) {
      await seedNorthBranch()
      await seedTeam()
      await seedCustomerRoster()
      await seedReservationSchedule()
      await seedInventory()
      await seedCoaching()
      await seedTournaments()
      await seedOtherOrganization()
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error("Seed failed:", message)
    process.exitCode = 1
  }
  process.exit(process.exitCode ?? 0)
}

void main()
