CREATE TABLE "bot_usage" (
	"club_id" text NOT NULL,
	"day" date NOT NULL,
	"replies" integer DEFAULT 0 NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "bot_usage_club_id_day_pk" PRIMARY KEY("club_id","day")
);
--> statement-breakpoint
ALTER TABLE "bot_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bot_usage" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "bot_message_id" text;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "bot_window_started_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "bot_replies_in_window" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bot_usage" ADD CONSTRAINT "bot_usage_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "club_isolation" ON "bot_usage" AS PERMISSIVE FOR ALL TO public USING ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on');