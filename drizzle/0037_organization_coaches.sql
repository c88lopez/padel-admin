-- Coaches belong to the organization, not a club (coaches-customers-organization.plan.md).
-- organization_id is added nullable, backfilled from the coach's club, then made NOT NULL with its default.
ALTER TABLE "coach" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "coach" SET "organization_id" = "club"."organization_id" FROM "club" WHERE "club"."id" = "coach"."club_id";--> statement-breakpoint
ALTER TABLE "coach" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "coach" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "coach" ADD CONSTRAINT "coach_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach" ADD COLUMN "phone_key" text GENERATED ALWAYS AS (nullif(regexp_replace(phone, '\D', '', 'g'), '')) STORED;--> statement-breakpoint
-- coach_activity names the template instead of a club's activity row.
ALTER TABLE "coach_activity" DROP CONSTRAINT "coach_activity_activity_id_activity_id_fk";--> statement-breakpoint
ALTER TABLE "coach_activity" DROP CONSTRAINT "coach_activity_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "coach_activity" DROP CONSTRAINT "coach_activity_coach_id_activity_id_pk";--> statement-breakpoint
ALTER TABLE "coach_activity" ADD COLUMN "template_key" text;--> statement-breakpoint
ALTER TABLE "coach_activity" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "coach_activity" SET "template_key" = "activity"."template_key" FROM "activity" WHERE "activity"."id" = "coach_activity"."activity_id";--> statement-breakpoint
-- The same person entered in several clubs is one coach: per organization and phone digits, the oldest row is kept.
CREATE TEMP TABLE "coach_merge" AS
  SELECT "id" AS "duplicate_id", "keep_id" FROM (
    SELECT "id", first_value("id") OVER (PARTITION BY "organization_id", "phone_key" ORDER BY "created_at", "id") AS "keep_id"
    FROM "coach" WHERE "phone_key" IS NOT NULL
  ) "ranked" WHERE "id" <> "keep_id";--> statement-breakpoint
UPDATE "coach_class" SET "coach_id" = "m"."keep_id" FROM "coach_merge" "m" WHERE "coach_class"."coach_id" = "m"."duplicate_id";--> statement-breakpoint
UPDATE "class_series" SET "coach_id" = "m"."keep_id" FROM "coach_merge" "m" WHERE "class_series"."coach_id" = "m"."duplicate_id";--> statement-breakpoint
UPDATE "coach_activity" SET "coach_id" = "m"."keep_id" FROM "coach_merge" "m" WHERE "coach_activity"."coach_id" = "m"."duplicate_id";--> statement-breakpoint
UPDATE "coach" SET "birth_date" = (
  SELECT "d"."birth_date" FROM "coach_merge" "m" JOIN "coach" "d" ON "d"."id" = "m"."duplicate_id"
  WHERE "m"."keep_id" = "coach"."id" AND "d"."birth_date" IS NOT NULL
  ORDER BY "d"."created_at", "d"."id" LIMIT 1
) WHERE "coach"."birth_date" IS NULL AND "coach"."id" IN (SELECT "keep_id" FROM "coach_merge");--> statement-breakpoint
DELETE FROM "coach" USING "coach_merge" "m" WHERE "coach"."id" = "m"."duplicate_id";--> statement-breakpoint
DROP TABLE "coach_merge";--> statement-breakpoint
-- The merged coach teaches the union of its copies' templates.
DELETE FROM "coach_activity" "a" USING "coach_activity" "b"
  WHERE "a"."coach_id" = "b"."coach_id" AND "a"."template_key" = "b"."template_key" AND "a"."ctid" > "b"."ctid";--> statement-breakpoint
UPDATE "coach_activity" SET "organization_id" = "coach"."organization_id" FROM "coach" WHERE "coach"."id" = "coach_activity"."coach_id";--> statement-breakpoint
-- The club policies read club_id, so they go before it.
DROP POLICY "club_isolation" ON "coach" CASCADE;--> statement-breakpoint
DROP POLICY "club_isolation" ON "coach_activity" CASCADE;--> statement-breakpoint
ALTER TABLE "coach_activity" DROP COLUMN "activity_id";--> statement-breakpoint
ALTER TABLE "coach_activity" DROP COLUMN "club_id";--> statement-breakpoint
ALTER TABLE "coach_activity" ALTER COLUMN "template_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "coach_activity" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "coach_activity" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "coach_activity" ADD CONSTRAINT "coach_activity_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_activity" ADD CONSTRAINT "coach_activity_coach_id_template_key_pk" PRIMARY KEY("coach_id","template_key");--> statement-breakpoint
ALTER TABLE "coach" DROP CONSTRAINT "coach_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "coach" DROP COLUMN "club_id";--> statement-breakpoint
CREATE UNIQUE INDEX "coach_organization_id_phone_key_unique" ON "coach" USING btree ("organization_id","phone_key");--> statement-breakpoint
-- Row-level security moves from the club to the organization (the old policies went before their columns).
CREATE POLICY "organization_isolation" ON "coach" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "coach_activity" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
ALTER TABLE "coach" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coach_activity" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A coach's classes in every club of the request's organization (times only), so a coach can't teach two classes at once anywhere.
-- The one sanctioned RLS bypass outside scripts, restored before the function returns or fails. See drizzle/CLAUDE.md.
CREATE FUNCTION "coach_busy_slots"(p_coach_id text, p_from date, p_to date)
RETURNS TABLE (class_id text, club_id text, series_id text, date date, start_time time, duration_minutes integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous text := current_setting('app.bypass_rls', true);
  organization text := nullif(current_setting('app.organization_id', true), '');
BEGIN
  IF organization IS NULL THEN
    RETURN;
  END IF;
  PERFORM set_config('app.bypass_rls', 'on', true);
  RETURN QUERY
    SELECT cc.id, cc.club_id, cc.series_id, cc.date, cc.start_time, cc.duration_minutes
    FROM coach_class cc
    JOIN club c ON c.id = cc.club_id
    WHERE cc.coach_id = p_coach_id
      AND cc.date BETWEEN p_from AND p_to
      AND c.organization_id = organization;
  PERFORM set_config('app.bypass_rls', coalesce(previous, ''), true);
EXCEPTION WHEN OTHERS THEN
  -- The block's subtransaction already undid the set_config; re-raise.
  RAISE;
END
$$;
