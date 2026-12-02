-- Reservations and sales link the user who made them, so a renamed user's
-- history follows them and users with the same name stay apart. booked_by and
-- sold_by stay as display snapshots for deleted users (ON DELETE SET NULL).
ALTER TABLE "reservation" ADD COLUMN "booked_by_user_id" text;--> statement-breakpoint
ALTER TABLE "sale" ADD COLUMN "sold_by_user_id" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_booked_by_user_id_user_id_fk" FOREIGN KEY ("booked_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale" ADD CONSTRAINT "sale_sold_by_user_id_user_id_fk" FOREIGN KEY ("sold_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Backfill only where the stored name is exactly one user of the club's
-- organization; ambiguous or unknown names stay NULL. migrate.ts bypasses RLS,
-- so the join on organization_id is what keeps organizations apart.
UPDATE "reservation" r SET "booked_by_user_id" = m.user_id
FROM (
  SELECT c.id AS club_id, u.name, min(u.id) AS user_id
  FROM "club" c JOIN "user" u ON u.organization_id = c.organization_id
  GROUP BY c.id, u.name
  HAVING count(*) = 1
) m
WHERE m.club_id = r.club_id AND m.name = r.booked_by;--> statement-breakpoint
UPDATE "sale" s SET "sold_by_user_id" = m.user_id
FROM (
  SELECT c.id AS club_id, u.name, min(u.id) AS user_id
  FROM "club" c JOIN "user" u ON u.organization_id = c.organization_id
  GROUP BY c.id, u.name
  HAVING count(*) = 1
) m
WHERE m.club_id = s.club_id AND m.name = s.sold_by;
