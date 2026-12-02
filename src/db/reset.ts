import { ne } from "drizzle-orm"
import { db } from "@/db"
import { bypassRlsForProcess } from "@/db/tenant"
import { DEFAULT_UI_SETTINGS } from "@/lib/ui-settings"
import { DEFAULT_ORGANIZATION_ID } from "@/lib/organizations"
import {
  club,
  clubSettings,
  coach,
  organization,
  coachClass,
  customer,
  reservation,
  sale,
  saleItem,
  clubProduct,
  product,
  user,
} from "@/db/schema"

// Wipes all domain data, every other organization and non-admin users to
// return the database to a clean state. Preserves the default organization's
// admin login and Default Club so the app stays usable. Run with `bun run db:reset`.

// Resetting clears every organization and club, so it sees past row-level
// security.
bypassRlsForProcess()

const DEFAULT_CLUB_ID = "00000000-0000-0000-0000-000000000001"
const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@club.test"

async function main() {
  try {
    // Other organizations go with everything in them (FKs cascade).
    await db
      .delete(organization)
      .where(ne(organization.id, DEFAULT_ORGANIZATION_ID))
    console.log("✓ Removed non-default organizations")

    // Domain data first (every club). Order respects FKs even though several
    // cascade; explicit deletes keep the intent obvious.
    await db.delete(saleItem)
    await db.delete(sale)
    await db.delete(reservation)
    await db.delete(coachClass)
    await db.delete(customer)
    await db.delete(clubProduct)
    await db.delete(product)
    await db.delete(coach)
    console.log("✓ Cleared customers, reservations, inventory, sales, coaching")

    // Club profile, notifications and security back to the defaults.
    await db.delete(clubSettings)
    await db.update(club).set({ accent: DEFAULT_UI_SETTINGS.accent })
    console.log("✓ Reset club settings and accents")

    // Remove every user except the admin (cascades their sessions/accounts).
    await db.delete(user).where(ne(user.email, adminEmail))
    console.log(`✓ Removed all users except ${adminEmail}`)

    // Drop any non-default clubs (cascades any remaining rows that belonged to
    // them). The Default Club is kept.
    await db.delete(club).where(ne(club.id, DEFAULT_CLUB_ID))
    console.log("✓ Removed non-default clubs (kept Default Club)")

    console.log("✓ Database reset to a clean state")
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error("Reset failed:", message)
    process.exitCode = 1
  }
  process.exit(process.exitCode ?? 0)
}

void main()
