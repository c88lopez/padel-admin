-- Organizations become the tenant root (organizations.plan.md). Every existing
-- club and user goes into one default organization, renamed later by its admins.
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
INSERT INTO "organization" ("id", "slug", "name") VALUES ('00000000-0000-0000-0000-00000000a001', 'default', 'Mi organización');--> statement-breakpoint
-- organization_id is added nullable, backfilled, then made NOT NULL with its default.
ALTER TABLE "club" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "verification" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "club_member" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "club" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
UPDATE "user" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
UPDATE "session" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
UPDATE "account" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
UPDATE "verification" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
UPDATE "club_member" SET "organization_id" = '00000000-0000-0000-0000-00000000a001';--> statement-breakpoint
ALTER TABLE "club" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "verification" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "club_member" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "club" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "verification" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "club_member" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.organization_id', true), '');--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification" ADD CONSTRAINT "verification_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_member" ADD CONSTRAINT "club_member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Emails and club slugs are unique per organization, not globally.
ALTER TABLE "user" DROP CONSTRAINT "user_email_unique";--> statement-breakpoint
ALTER TABLE "club" DROP CONSTRAINT "club_slug_unique";--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_email_unique" UNIQUE("organization_id","email");--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_organization_id_slug_unique" UNIQUE("organization_id","slug");--> statement-breakpoint
-- Owners and Admins reach every club of their organization, so their memberships go.
DELETE FROM "club_member" USING "user" WHERE "user"."id" = "club_member"."user_id" AND "user"."role" IN ('Owner', 'Admin');--> statement-breakpoint
-- FORCE: the app's role owns these tables, and owners skip RLS without it.
ALTER TABLE "club" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_member" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "club" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "user" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "session" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "account" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "verification" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "club_member" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');
