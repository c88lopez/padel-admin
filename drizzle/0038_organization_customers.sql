-- Customers belong to the organization, not a club (coaches-customers-organization.plan.md).
-- organization_id is added nullable, backfilled from the customer's club, then made NOT NULL with its default.
ALTER TABLE "customer" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "customer" SET "organization_id" = "club"."organization_id" FROM "club" WHERE "club"."id" = "customer"."club_id";--> statement-breakpoint
ALTER TABLE "customer" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "phone_key" text GENERATED ALWAYS AS (nullif(regexp_replace(phone, '\D', '', 'g'), '')) STORED;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "name_key" text GENERATED ALWAYS AS (lower(btrim(regexp_replace(full_name, '\s+', ' ', 'g')))) STORED NOT NULL;--> statement-breakpoint
-- customer_activity_profile names the template instead of a club's activity row.
ALTER TABLE "customer_activity_profile" DROP CONSTRAINT "customer_activity_profile_customer_id_activity_id_unique";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" DROP CONSTRAINT "customer_activity_profile_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" DROP CONSTRAINT "customer_activity_profile_activity_id_activity_id_fk";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ADD COLUMN "template_key" text;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "customer_activity_profile" SET "template_key" = "activity"."template_key" FROM "activity" WHERE "activity"."id" = "customer_activity_profile"."activity_id";--> statement-breakpoint
-- The same person entered in several clubs is one customer: per organization, phone digits and normalized name, the oldest row is kept.
-- A shared phone with a different name (a family) stays two customers.
CREATE TEMP TABLE "customer_merge" AS
  SELECT "id" AS "duplicate_id", "keep_id" FROM (
    SELECT "id", first_value("id") OVER (PARTITION BY "organization_id", "phone_key", "name_key" ORDER BY "created_at", "id") AS "keep_id"
    FROM "customer" WHERE "phone_key" IS NOT NULL
  ) "ranked" WHERE "id" <> "keep_id";--> statement-breakpoint
UPDATE "reservation" SET "customer_id" = "m"."keep_id" FROM "customer_merge" "m" WHERE "reservation"."customer_id" = "m"."duplicate_id";--> statement-breakpoint
-- A class both copies attend keeps the kept customer's sign-up (the primary key would collide).
DELETE FROM "coach_class_attendee" "d" USING "customer_merge" "m", "coach_class_attendee" "k"
  WHERE "d"."customer_id" = "m"."duplicate_id" AND "k"."customer_id" = "m"."keep_id" AND "k"."coach_class_id" = "d"."coach_class_id";--> statement-breakpoint
UPDATE "coach_class_attendee" SET "customer_id" = "m"."keep_id" FROM "customer_merge" "m" WHERE "coach_class_attendee"."customer_id" = "m"."duplicate_id";--> statement-breakpoint
UPDATE "customer_activity_profile" SET "customer_id" = "m"."keep_id" FROM "customer_merge" "m" WHERE "customer_activity_profile"."customer_id" = "m"."duplicate_id";--> statement-breakpoint
UPDATE "customer" SET "birth_date" = (
  SELECT "d"."birth_date" FROM "customer_merge" "m" JOIN "customer" "d" ON "d"."id" = "m"."duplicate_id"
  WHERE "m"."keep_id" = "customer"."id" AND "d"."birth_date" IS NOT NULL
  ORDER BY "d"."created_at", "d"."id" LIMIT 1
) WHERE "customer"."birth_date" IS NULL AND "customer"."id" IN (SELECT "keep_id" FROM "customer_merge");--> statement-breakpoint
DELETE FROM "customer" USING "customer_merge" "m" WHERE "customer"."id" = "m"."duplicate_id";--> statement-breakpoint
DROP TABLE "customer_merge";--> statement-breakpoint
-- One profile per customer and template. When clubs gave different levels, the most recently created profile with a level wins.
DELETE FROM "customer_activity_profile" WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (PARTITION BY "customer_id", "template_key" ORDER BY ("level" IS NULL), "created_at" DESC, "id" DESC) AS "rank"
    FROM "customer_activity_profile"
  ) "ranked" WHERE "rank" > 1
);--> statement-breakpoint
UPDATE "customer_activity_profile" SET "organization_id" = "customer"."organization_id" FROM "customer" WHERE "customer"."id" = "customer_activity_profile"."customer_id";--> statement-breakpoint
-- The club policies read club_id, so they go before it.
DROP POLICY "club_isolation" ON "customer" CASCADE;--> statement-breakpoint
DROP POLICY "club_isolation" ON "customer_activity_profile" CASCADE;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" DROP COLUMN "activity_id";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" DROP COLUMN "club_id";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ALTER COLUMN "template_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ADD CONSTRAINT "customer_activity_profile_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" ADD CONSTRAINT "customer_activity_profile_customer_id_template_key_unique" UNIQUE("customer_id","template_key");--> statement-breakpoint
ALTER TABLE "customer" DROP CONSTRAINT "customer_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "customer" DROP COLUMN "club_id";--> statement-breakpoint
CREATE UNIQUE INDEX "customer_organization_id_phone_key_name_key_unique" ON "customer" USING btree ("organization_id","phone_key","name_key");--> statement-breakpoint
-- Row-level security moves from the club to the organization (the old policies went before their columns).
CREATE POLICY "organization_isolation" ON "customer" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "customer_activity_profile" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
ALTER TABLE "customer" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_activity_profile" FORCE ROW LEVEL SECURITY;
