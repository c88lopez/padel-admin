CREATE TABLE "conversation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"channel" text NOT NULL,
	"sender_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"club_id" text,
	"customer_id" text,
	"needs_attention" boolean DEFAULT false NOT NULL,
	"taken_over_at" timestamp,
	"taken_over_by_user_id" text,
	"last_message_at" timestamp,
	"last_message_text" text DEFAULT '' NOT NULL,
	"last_message_direction" text,
	"last_inbound_at" timestamp,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "conversation_sender_contact_unique" UNIQUE("organization_id","sender_id","contact_id"),
	CONSTRAINT "conversation_channel_check" CHECK ("conversation"."channel" IN ('whatsapp', 'telegram')),
	CONSTRAINT "conversation_last_message_direction_check" CHECK ("conversation"."last_message_direction" IN ('in', 'out'))
);
--> statement-breakpoint
ALTER TABLE "conversation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversation" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_taken_over_by_user_id_user_id_fk" FOREIGN KEY ("taken_over_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_club_last_message_idx" ON "conversation" USING btree ("organization_id","club_id","last_message_at");--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "conversation" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
-- Customer messages and their reminders moved to club_communications: drop the settings nothing read.
UPDATE "club_settings" SET "notifications" = ("notifications" #- '{channels,whatsapp}' #- '{events,reminders}') - 'reminderOffsets';
