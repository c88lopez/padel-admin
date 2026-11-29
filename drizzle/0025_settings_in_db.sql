CREATE TABLE "club_settings" (
	"club_id" text PRIMARY KEY NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"time_format" text DEFAULT '24h' NOT NULL,
	"week_start" text DEFAULT 'monday' NOT NULL,
	"notifications" jsonb NOT NULL,
	"default_role" text DEFAULT 'Front Desk' NOT NULL,
	"password_min_length" integer DEFAULT 8 NOT NULL,
	"password_require_uppercase" boolean DEFAULT true NOT NULL,
	"password_require_number" boolean DEFAULT true NOT NULL,
	"password_require_symbol" boolean DEFAULT false NOT NULL,
	"password_expiry_days" integer DEFAULT 90 NOT NULL,
	"session_timeout_minutes" integer DEFAULT 30 NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "club_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "theme" text DEFAULT 'light' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "font_size" text DEFAULT 'md' NOT NULL;--> statement-breakpoint
ALTER TABLE "club" ADD COLUMN "accent" text DEFAULT 'green' NOT NULL;--> statement-breakpoint
ALTER TABLE "club_settings" ADD CONSTRAINT "club_settings_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "club_isolation" ON "club_settings" AS PERMISSIVE FOR ALL TO public USING (club_id = current_setting('app.club_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (club_id = current_setting('app.club_id', true) OR current_setting('app.bypass_rls', true) = 'on');