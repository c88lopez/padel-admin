-- WhatsApp communications, first step: the organization's and each club's
-- switches and settings, message templates, customer groups and consent per
-- phone. See communications.plan.md at the workspace root.
CREATE TABLE "club_communications" (
	"club_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"bot_enabled" boolean DEFAULT true NOT NULL,
	"faq" text DEFAULT '' NOT NULL,
	"reminders_enabled" boolean DEFAULT true NOT NULL,
	"reminder_hours_before" integer DEFAULT 24 NOT NULL,
	"bot_daily_limit" integer DEFAULT 500 NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "club_communications_reminder_hours_check" CHECK ("club_communications"."reminder_hours_before" BETWEEN 1 AND 72),
	CONSTRAINT "club_communications_bot_daily_limit_check" CHECK ("club_communications"."bot_daily_limit" BETWEEN 1 AND 5000)
);
--> statement-breakpoint
ALTER TABLE "club_communications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_communications" (
	"organization_id" text PRIMARY KEY DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"faq" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_communications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customer_group" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_group" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customer_group_member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"group_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "customer_group_member_group_id_customer_id_unique" UNIQUE("group_id","customer_id")
);
--> statement-breakpoint
ALTER TABLE "customer_group_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "message_template" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"purpose" text NOT NULL,
	"category" text NOT NULL,
	"language" text DEFAULT 'es' NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"rejection_reason" text,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "message_template_purpose_check" CHECK ("message_template"."purpose" IN ('broadcast', 'reservation_reminder', 'reservation_cancelled_ack')),
	CONSTRAINT "message_template_category_check" CHECK ("message_template"."category" IN ('marketing', 'utility')),
	CONSTRAINT "message_template_status_check" CHECK ("message_template"."status" IN ('draft', 'pending', 'approved', 'rejected', 'paused', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "message_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "whatsapp_contact" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"phone_key" text NOT NULL,
	"consent" text NOT NULL,
	"consent_source" text NOT NULL,
	"consent_updated_by_user_id" text,
	"consent_changed_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "whatsapp_contact_organization_id_phone_key_unique" UNIQUE("organization_id","phone_key"),
	CONSTRAINT "whatsapp_contact_consent_check" CHECK ("whatsapp_contact"."consent" IN ('unknown', 'opted_in', 'opted_out')),
	CONSTRAINT "whatsapp_contact_consent_source_check" CHECK ("whatsapp_contact"."consent_source" IN ('customer', 'staff'))
);
--> statement-breakpoint
ALTER TABLE "whatsapp_contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_communications" ADD CONSTRAINT "club_communications_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_communications" ADD CONSTRAINT "organization_communications_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_group" ADD CONSTRAINT "customer_group_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_group_member" ADD CONSTRAINT "customer_group_member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_group_member" ADD CONSTRAINT "customer_group_member_group_id_customer_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."customer_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_group_member" ADD CONSTRAINT "customer_group_member_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_template" ADD CONSTRAINT "message_template_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_contact" ADD CONSTRAINT "whatsapp_contact_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_contact" ADD CONSTRAINT "whatsapp_contact_consent_updated_by_user_id_user_id_fk" FOREIGN KEY ("consent_updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_group_organization_id_name_unique" ON "customer_group" USING btree ("organization_id",lower(btrim("name")));--> statement-breakpoint
CREATE INDEX "customer_group_member_customer_id_idx" ON "customer_group_member" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_organization_id_name_unique" ON "message_template" USING btree ("organization_id",lower(btrim("name")));--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_organization_id_system_purpose_unique" ON "message_template" USING btree ("organization_id","purpose") WHERE "message_template"."purpose" IN ('reservation_reminder', 'reservation_cancelled_ack');--> statement-breakpoint
CREATE POLICY "club_isolation" ON "club_communications" AS PERMISSIVE FOR ALL TO public USING ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "organization_communications" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "customer_group" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "customer_group_member" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "message_template" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "whatsapp_contact" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
ALTER TABLE "club_communications" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_communications" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_group" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_group_member" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "message_template" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "whatsapp_contact" FORCE ROW LEVEL SECURITY;
