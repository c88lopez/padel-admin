import { and, asc, eq, ne } from "drizzle-orm"
import { db } from "@/db"
import { club, clubMember, stockItem } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import type { ImportableClub } from "@/lib/inventory"

/**
 * The stock items of the user's other active clubs, for copying one into the
 * active club. Only clubs the user belongs to are read, each in its own scope,
 * and clubs without items are left out.
 */
export async function listImportableStockItems(
  userId: string,
  activeClubId: string
): Promise<ImportableClub[]> {
  const clubs = await db
    .select({ id: club.id, name: club.name })
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(
      and(
        eq(clubMember.userId, userId),
        ne(club.id, activeClubId),
        eq(club.status, "active")
      )
    )
    .orderBy(asc(club.name))

  const withItems = await Promise.all(
    clubs.map(async (c) => ({
      ...c,
      items: await withClubScope(c.id, () =>
        db
          .select({
            id: stockItem.id,
            name: stockItem.name,
            category: stockItem.category,
            price: stockItem.price,
            lowStockThreshold: stockItem.lowStockThreshold,
          })
          .from(stockItem)
          .where(eq(stockItem.clubId, c.id))
          .orderBy(asc(stockItem.name))
      ),
    }))
  )
  return withItems.filter((c) => c.items.length > 0)
}
