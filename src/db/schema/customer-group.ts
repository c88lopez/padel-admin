import {
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { customer } from "./customer"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"

// Groups of the organization's customers, to send messages to. Customers are
// shared by the clubs, so their groups are too. Members are picked by hand.
export const customerGroup = pgTable(
  "customer_group",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    uniqueIndex("customer_group_organization_id_name_unique").on(
      t.organizationId,
      sql`lower(btrim(${t.name}))`
    ),
    organizationIsolation(),
  ]
)

export const customerGroupMember = pgTable(
  "customer_group_member",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // The group's organization, for row-level security.
    organizationId: organizationId(),
    groupId: text("group_id")
      .notNull()
      .references(() => customerGroup.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    unique("customer_group_member_group_id_customer_id_unique").on(
      t.groupId,
      t.customerId
    ),
    index("customer_group_member_customer_id_idx").on(t.customerId),
    organizationIsolation(),
  ]
)

export type CustomerGroup = typeof customerGroup.$inferSelect
