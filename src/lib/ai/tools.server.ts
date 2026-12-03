import { tool } from "ai"
import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { GENDERS } from "@/lib/customers"
import { ageOn, birthDateRange, isValidBirthDate } from "@/lib/birth-date"
import { PAYMENT_STATUSES } from "@/lib/reservations"
import { TIME_OF_DAY_RE } from "@/lib/time-of-day"
import { db } from "@/db"
import { withClubScope, withOrganizationScope } from "@/db/tenant"
import {
  space,
  customerActivityProfile,
  customer,
  reservation,
} from "@/db/schema"
import { can } from "@/lib/permissions"
import {
  activityIdsProviding,
  assertSpaceBookable,
  findSpaceConflict,
} from "@/lib/spaces.server"
import { assertBookingAllowed } from "@/lib/reservation-settings.server"
import {
  createCustomerRecord,
  addCustomerToActivity,
  findCustomerIdByName,
  requireOrganizationCustomer,
  levelsTemplateKey,
} from "@/lib/customers.server"
import { AppError } from "@/lib/errors"
import { bulkLoadClubProducts } from "@/lib/products.server"
import { logger } from "@/lib/logger.server"
import { MAX_MONEY } from "@/lib/money"

// Context captured once per request in the chat route and closed over by the
// tools, so they never depend on async request context during streaming.
export interface AiToolContext {
  userRole: string | null | undefined
  userId: string
  userName: string
  organizationId: string
  clubId: string
}

// Names of write tools that must be approved by the user before executing.
export const WRITE_TOOL_NAMES = [
  "createCustomer",
  "createReservation",
  "bulkLoadStockItems",
] as const

function readableError(error: unknown): string {
  if (error instanceof AppError) return error.code
  return error instanceof Error ? error.message : "Unknown error"
}

// Tools run while the response streams, after the request's own scope may be
// gone, so each execute sets the organization and club for row-level security
// itself.
// The same name and phone is the same person: return them (in the default
// activity) instead of failing.
async function existingCustomer(
  clubId: string,
  error: unknown,
  data: { category: string }
) {
  if (!(error instanceof AppError)) throw error
  const customerId = error.params?.customerId
  if (typeof customerId !== "string") throw error
  if (error.code === "errors.customer.existsOutsideActivity")
    return addCustomerToActivity(clubId, customerId, undefined, data.category)
  if (error.code === "errors.customer.exists")
    return requireOrganizationCustomer(customerId)
  throw error
}

export function buildAiTools(ctx: AiToolContext) {
  const inClub = <T>(fn: () => PromiseLike<T>) =>
    withOrganizationScope(ctx.organizationId, () =>
      withClubScope(ctx.clubId, fn)
    )
  return {
    searchCustomers: tool({
      description:
        "Search, list, or count customers in the active club. ALL filters are optional — call it with no filters to get every customer and the total count (e.g. for 'how many customers are there?'). Categories look like C4–C8 (men) and D4–D8 (women); a lower number means a higher skill level. To express 'at least C6', pass the set of equal-or-lower-skill categories (e.g. C6, C7, C8). Returns the matching customers and their count.",
      inputSchema: z.object({
        minAge: z
          .number()
          .int()
          .optional()
          .describe(
            "Minimum age, inclusive. Omit entirely for no lower bound. Age filters only match customers with a birth date on file."
          ),
        maxAge: z
          .number()
          .int()
          .optional()
          .describe(
            "Maximum age, inclusive. Omit entirely for no upper bound."
          ),
        gender: z.enum(GENDERS).optional(),
        categories: z
          .array(z.string())
          .optional()
          .describe("Exact category codes to include, e.g. ['C6','C7','C8']"),
        hasPhone: z
          .boolean()
          .optional()
          .describe("Only customers that have a non-empty phone number"),
      }),
      execute: async ({ minAge, maxAge, gender, categories, hasPhone }) =>
        inClub(async () => {
          try {
            // Ignore out-of-range age bounds: models sometimes pass sentinel
            // values (e.g. ±Number.MAX_SAFE_INTEGER) to mean "no limit".
            const inAgeRange = (n: number) => n >= 0 && n <= 150
            const today = new Date()
            const { earliest, latest } = birthDateRange(
              today,
              minAge != null && inAgeRange(minAge) ? minAge : undefined,
              maxAge != null && inAgeRange(maxAge) ? maxAge : undefined
            )
            const templateKey = (await levelsTemplateKey(ctx.clubId)) ?? null
            const conds = [eq(customer.organizationId, ctx.organizationId)]
            if (latest) conds.push(lte(customer.birthDate, latest))
            if (earliest) conds.push(gte(customer.birthDate, earliest))
            if (gender) conds.push(eq(customer.gender, gender))
            if (categories && categories.length > 0)
              conds.push(inArray(customerActivityProfile.level, categories))
            if (hasPhone) conds.push(ne(customer.phone, ""))

            const rows = await db
              .select({
                id: customer.id,
                fullName: customer.fullName,
                email: customer.email,
                phone: customer.phone,
                birthDate: customer.birthDate,
                gender: customer.gender,
                category: customerActivityProfile.level,
              })
              .from(customer)
              .leftJoin(
                customerActivityProfile,
                and(
                  eq(customerActivityProfile.customerId, customer.id),
                  sql`${customerActivityProfile.templateKey} = ${templateKey}`
                )
              )
              .where(and(...conds))
              .orderBy(asc(customer.fullName))
              .limit(100)

            return {
              ok: true as const,
              count: rows.length,
              customers: rows.map(({ birthDate, ...row }) => ({
                ...row,
                age: birthDate ? ageOn(birthDate, today) : null,
              })),
            }
          } catch (error) {
            logger.error({ err: error }, "ai searchCustomers failed")
            return { ok: false as const, error: readableError(error) }
          }
        }),
    }),

    createCustomer: tool({
      description:
        "Create a new customer in the organization, shared by its clubs (requires user approval before it runs). When a customer with the same name and phone exists, returns them instead. Category codes are C4–C8 (men) and D4–D8 (women).",
      inputSchema: z.object({
        fullName: z.string().min(1),
        email: z.string().email(),
        phone: z.string().min(1),
        birthDate: z
          .string()
          .optional()
          .describe("Birth date as YYYY-MM-DD. Omit when unknown."),
        gender: z.enum(GENDERS),
        category: z.string().min(1),
      }),
      execute: async (data) =>
        inClub(async () => {
          try {
            if (!can(ctx.userRole, "customers:manage")) {
              return { ok: false as const, error: "forbidden" }
            }
            if (data.birthDate && !isValidBirthDate(data.birthDate, new Date()))
              return {
                ok: false as const,
                error: "Invalid birth date: use a real YYYY-MM-DD in the past.",
              }
            const created = await createCustomerRecord(ctx.clubId, data).catch(
              (error: unknown) => existingCustomer(ctx.clubId, error, data)
            )
            return {
              ok: true as const,
              customer: { id: created.id, fullName: created.fullName },
            }
          } catch (error) {
            return { ok: false as const, error: readableError(error) }
          }
        }),
    }),

    createReservation: tool({
      description:
        "Create a court reservation for a customer in the active club. Requires the court number, customer name, date (YYYY-MM-DD), start time (HH:MM, 24h) and duration in minutes. Validates opening hours, advance window, court availability and conflicts.",
      inputSchema: z.object({
        courtNumber: z
          .number()
          .int()
          .describe("The court number, e.g. 3 for 'Court 3'"),
        customerName: z.string().min(1).describe("Customer full name"),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(TIME_OF_DAY_RE),
        durationMinutes: z.number().int().min(15).max(360).default(90),
        paymentStatus: z.enum(PAYMENT_STATUSES).default("unpaid"),
      }),
      execute: async ({
        courtNumber,
        customerName,
        date,
        startTime,
        durationMinutes,
        paymentStatus,
      }) =>
        inClub(async () => {
          try {
            if (!can(ctx.userRole, "reservations:manage")) {
              return { ok: false as const, error: "forbidden" }
            }
            // Numbers restart per activity ("Studio 3"), so only look among
            // the spaces that take bookings.
            const courtRows = await db
              .select({ id: space.id, name: space.name })
              .from(space)
              .where(
                and(
                  eq(space.clubId, ctx.clubId),
                  inArray(
                    space.activityId,
                    await activityIdsProviding(ctx.clubId, "bookings")
                  ),
                  eq(space.sortOrder, courtNumber)
                )
              )
              .limit(1)
            if (courtRows.length === 0) {
              return { ok: false as const, error: `No court #${courtNumber}` }
            }
            const courtRow = courtRows[0]

            await assertSpaceBookable(ctx.clubId, courtRow.id, "bookings")
            await assertBookingAllowed(ctx.clubId, {
              date,
              startTime,
              durationMinutes,
              customerName,
            })

            // Another reservation or a class there at that time.
            const conflict = await findSpaceConflict(ctx.clubId, {
              spaceId: courtRow.id,
              date,
              startTime,
              durationMinutes,
            })
            if (conflict) {
              return {
                ok: false as const,
                error:
                  conflict.kind === "reservation"
                    ? `Conflicts with ${conflict.who} at ${conflict.startTime}`
                    : `Conflicts with a class at ${conflict.startTime}`,
              }
            }

            const [created] = await db
              .insert(reservation)
              .values({
                spaceId: courtRow.id,
                customerName,
                customerId: await findCustomerIdByName(customerName),
                bookedBy: ctx.userName,
                bookedByUserId: ctx.userId,
                date,
                startTime,
                durationMinutes,
                paymentStatus,
                clubId: ctx.clubId,
              })
              .returning()

            return {
              ok: true as const,
              reservation: {
                id: created.id,
                court: courtRow.name,
                customerName,
                date,
                startTime,
                durationMinutes,
                paymentStatus,
              },
            }
          } catch (error) {
            return { ok: false as const, error: readableError(error) }
          }
        }),
    }),

    bulkLoadStockItems: tool({
      description:
        "Bulk-load products into the active club's inventory, e.g. from a CSV the user provides. Products come from the organization's shared catalog, matched by name (case-insensitive); unknown names are added to it with the row's price as their default price. For a product that already exists, a different price becomes this club's own price. The club's stock and lowStockThreshold are set to the row's values. Each item needs a name, category and price; stock and lowStockThreshold are optional.",
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().min(1),
              category: z.string().min(1),
              price: z.number().positive().max(MAX_MONEY),
              stock: z.number().int().min(0).default(0),
              lowStockThreshold: z.number().int().min(0).default(10),
            })
          )
          .min(1)
          .max(500),
      }),
      execute: async ({ items }) =>
        inClub(async () => {
          try {
            if (!can(ctx.userRole, "inventory:manage")) {
              return { ok: false as const, error: "forbidden" }
            }
            const result = await bulkLoadClubProducts(
              ctx.organizationId,
              ctx.clubId,
              items
            )
            return { ok: true as const, ...result }
          } catch (error) {
            return { ok: false as const, error: readableError(error) }
          }
        }),
    }),
  }
}
