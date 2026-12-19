CREATE TABLE "telegram_bot" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"username" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "telegram_bot_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
ALTER TABLE "telegram_bot" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "telegram_bot" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "telegram_contact" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"bot_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"consent" text DEFAULT 'unknown' NOT NULL,
	"consent_source" text DEFAULT 'customer' NOT NULL,
	"consent_updated_by_user_id" text,
	"consent_changed_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"linked_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "telegram_contact_bot_id_customer_id_unique" UNIQUE("bot_id","customer_id"),
	CONSTRAINT "telegram_contact_consent_check" CHECK ("telegram_contact"."consent" IN ('unknown', 'opted_in', 'opted_out')),
	CONSTRAINT "telegram_contact_consent_source_check" CHECK ("telegram_contact"."consent_source" IN ('customer', 'staff'))
);
--> statement-breakpoint
ALTER TABLE "telegram_contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "telegram_contact" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "telegram_bot" ADD CONSTRAINT "telegram_bot_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_contact" ADD CONSTRAINT "telegram_contact_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_contact" ADD CONSTRAINT "telegram_contact_bot_id_telegram_bot_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."telegram_bot"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_contact" ADD CONSTRAINT "telegram_contact_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_contact" ADD CONSTRAINT "telegram_contact_consent_updated_by_user_id_user_id_fk" FOREIGN KEY ("consent_updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telegram_contact_bot_id_chat_id_idx" ON "telegram_contact" USING btree ("bot_id","chat_id");--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "telegram_bot" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "telegram_contact" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');