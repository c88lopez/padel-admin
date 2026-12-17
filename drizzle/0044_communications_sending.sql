CREATE TABLE "whatsapp_sender" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"club_id" text,
	"phone_number_id" text NOT NULL,
	"waba_id" text NOT NULL,
	"display_phone" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "whatsapp_sender" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "whatsapp_sender" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "message_campaign" (
	"id" text PRIMARY KEY NOT NULL,
	"club_id" text NOT NULL,
	"template_id" text,
	"template_name" text NOT NULL,
	"sender_id" text NOT NULL,
	"recipient_count" integer NOT NULL,
	"skipped_count" integer NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_campaign" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "message_campaign" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_communications" ADD COLUMN "sender_mode" text DEFAULT 'organization' NOT NULL;--> statement-breakpoint
ALTER TABLE "message_template" ADD COLUMN "service_template_id" text;--> statement-breakpoint
ALTER TABLE "message_template" ADD COLUMN "meta_name" text;--> statement-breakpoint
ALTER TABLE "message_template" ADD COLUMN "submitted_at" timestamp;--> statement-breakpoint
ALTER TABLE "message_template" ADD COLUMN "status_changed_at" timestamp;--> statement-breakpoint
ALTER TABLE "whatsapp_sender" ADD CONSTRAINT "whatsapp_sender_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_sender" ADD CONSTRAINT "whatsapp_sender_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_campaign" ADD CONSTRAINT "message_campaign_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_campaign" ADD CONSTRAINT "message_campaign_template_id_message_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."message_template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_campaign" ADD CONSTRAINT "message_campaign_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_sender_phone_number_id_unique" ON "whatsapp_sender" USING btree ("phone_number_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_sender_organization_shared_unique" ON "whatsapp_sender" USING btree ("organization_id") WHERE "whatsapp_sender"."club_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_sender_club_id_unique" ON "whatsapp_sender" USING btree ("club_id");--> statement-breakpoint
CREATE INDEX "message_campaign_club_id_created_at_idx" ON "message_campaign" USING btree ("club_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_service_template_id_unique" ON "message_template" USING btree ("service_template_id");--> statement-breakpoint
ALTER TABLE "club_communications" ADD CONSTRAINT "club_communications_sender_mode_check" CHECK ("club_communications"."sender_mode" IN ('organization', 'club'));--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "whatsapp_sender" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
CREATE POLICY "club_isolation" ON "message_campaign" AS PERMISSIVE FOR ALL TO public USING ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on');