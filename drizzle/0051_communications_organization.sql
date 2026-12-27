-- Communications belong to the organization: its clubs share the inbox, the
-- broadcasts and the settings, and only the FAQ and, if it has one, a WhatsApp
-- number are a club's own. Written by hand around the generated statements, to
-- move the data. Numbers stay as they are (whatsapp_sender.club_id).
ALTER TABLE "organization_communications" ADD COLUMN "bot_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_communications" ADD COLUMN "bot_daily_limit" integer DEFAULT 500 NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_communications" ADD COLUMN "reminders_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_communications" ADD COLUMN "reminder_hours_before" integer DEFAULT 24 NOT NULL;
--> statement-breakpoint
-- From the clubs that had communications on: the assistant and the reminders
-- stay on if any of them had them, and the daily limit is what they could
-- answer together.
UPDATE "organization_communications" o SET
  "bot_enabled" = s."bot_enabled",
  "bot_daily_limit" = s."bot_daily_limit",
  "reminders_enabled" = s."reminders_enabled",
  "reminder_hours_before" = s."reminder_hours_before"
FROM (
  SELECT c."organization_id",
    bool_or(cc."bot_enabled") AS "bot_enabled",
    least(sum(cc."bot_daily_limit"), 5000)::int AS "bot_daily_limit",
    bool_or(cc."reminders_enabled") AS "reminders_enabled",
    max(cc."reminder_hours_before") AS "reminder_hours_before"
  FROM "club_communications" cc
  JOIN "club" c ON c."id" = cc."club_id"
  WHERE cc."enabled"
  GROUP BY c."organization_id"
) s
WHERE s."organization_id" = o."organization_id";
--> statement-breakpoint
-- An organization with the module on but in no club sent nothing: its
-- assistant doesn't start answering on its own.
UPDATE "organization_communications" o SET "bot_enabled" = false
WHERE o."enabled" AND NOT EXISTS (
  SELECT 1 FROM "club_communications" cc
  JOIN "club" c ON c."id" = cc."club_id"
  WHERE c."organization_id" = o."organization_id" AND cc."enabled"
);
--> statement-breakpoint
ALTER TABLE "organization_communications" ADD CONSTRAINT "organization_communications_reminder_hours_check" CHECK ("organization_communications"."reminder_hours_before" BETWEEN 1 AND 72);
--> statement-breakpoint
ALTER TABLE "organization_communications" ADD CONSTRAINT "organization_communications_bot_daily_limit_check" CHECK ("organization_communications"."bot_daily_limit" BETWEEN 1 AND 5000);
--> statement-breakpoint
ALTER TABLE "club_communications" DROP CONSTRAINT "club_communications_sender_mode_check";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP CONSTRAINT "club_communications_reminder_hours_check";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP CONSTRAINT "club_communications_bot_daily_limit_check";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "enabled";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "sender_mode";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "bot_enabled";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "reminders_enabled";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "reminder_hours_before";
--> statement-breakpoint
ALTER TABLE "club_communications" DROP COLUMN "bot_daily_limit";
--> statement-breakpoint
DROP POLICY "club_isolation" ON "message_campaign" CASCADE;
--> statement-breakpoint
ALTER TABLE "message_campaign" ADD COLUMN "organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '');
--> statement-breakpoint
-- Before the backfill: with no policy at all, forced row-level security hides
-- every row, even from the migration.
CREATE POLICY "organization_isolation" ON "message_campaign" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');
--> statement-breakpoint
UPDATE "message_campaign" m SET "organization_id" = c."organization_id"
FROM "club" c WHERE c."id" = m."club_id";
--> statement-breakpoint
ALTER TABLE "message_campaign" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "message_campaign" ALTER COLUMN "club_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "message_campaign" DROP CONSTRAINT "message_campaign_club_id_club_id_fk";
--> statement-breakpoint
ALTER TABLE "message_campaign" ADD CONSTRAINT "message_campaign_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "message_campaign" ADD CONSTRAINT "message_campaign_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
DROP INDEX "message_campaign_club_id_created_at_idx";
--> statement-breakpoint
CREATE INDEX "message_campaign_organization_id_created_at_idx" ON "message_campaign" USING btree ("organization_id","created_at");
--> statement-breakpoint
DROP POLICY "club_isolation" ON "bot_usage" CASCADE;
--> statement-breakpoint
ALTER TABLE "bot_usage" ADD COLUMN "organization_id" text;
--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "bot_usage" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');
--> statement-breakpoint
-- The clubs' rows of a day add up in one of them; the rest go.
UPDATE "bot_usage" u SET
  "organization_id" = s."organization_id",
  "replies" = s."replies",
  "tokens" = s."tokens"
FROM (
  SELECT c."organization_id", b."day", min(b."club_id") AS "club_id",
    sum(b."replies")::int AS "replies", sum(b."tokens")::int AS "tokens"
  FROM "bot_usage" b
  JOIN "club" c ON c."id" = b."club_id"
  GROUP BY c."organization_id", b."day"
) s
WHERE u."club_id" = s."club_id" AND u."day" = s."day";
--> statement-breakpoint
DELETE FROM "bot_usage" WHERE "organization_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "bot_usage" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');
--> statement-breakpoint
ALTER TABLE "bot_usage" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "bot_usage" DROP CONSTRAINT "bot_usage_club_id_day_pk";
--> statement-breakpoint
ALTER TABLE "bot_usage" DROP CONSTRAINT "bot_usage_club_id_club_id_fk";
--> statement-breakpoint
ALTER TABLE "bot_usage" DROP COLUMN "club_id";
--> statement-breakpoint
ALTER TABLE "bot_usage" ADD CONSTRAINT "bot_usage_organization_id_day_pk" PRIMARY KEY("organization_id","day");
--> statement-breakpoint
ALTER TABLE "bot_usage" ADD CONSTRAINT "bot_usage_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
