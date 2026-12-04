CREATE TABLE "reservation_series" (
	"id" text PRIMARY KEY NOT NULL,
	"club_id" text NOT NULL,
	"space_id" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_id" text,
	"booked_by" text NOT NULL,
	"booked_by_user_id" text,
	"start_time" time NOT NULL,
	"duration_minutes" integer NOT NULL,
	"frequency" text NOT NULL,
	"repeat_interval" integer DEFAULT 1 NOT NULL,
	"weekdays" integer[] DEFAULT '{}' NOT NULL,
	"monthly_by" text,
	"start_date" date NOT NULL,
	"until" date,
	"occurrence_count" integer,
	"exdates" date[] DEFAULT '{}' NOT NULL,
	"generated_until" date NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "reservation_series_frequency_check" CHECK ("reservation_series"."frequency" IN ('daily', 'weekly', 'monthly', 'yearly')),
	CONSTRAINT "reservation_series_repeat_interval_check" CHECK ("reservation_series"."repeat_interval" >= 1),
	CONSTRAINT "reservation_series_monthly_by_check" CHECK ("reservation_series"."monthly_by" IN ('day_of_month', 'weekday_of_month', 'last_weekday_of_month')),
	CONSTRAINT "reservation_series_weekdays_check" CHECK ("reservation_series"."weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]),
	CONSTRAINT "reservation_series_end_check" CHECK ("reservation_series"."until" IS NULL OR "reservation_series"."occurrence_count" IS NULL),
	CONSTRAINT "reservation_series_occurrence_count_check" CHECK ("reservation_series"."occurrence_count" IS NULL OR "reservation_series"."occurrence_count" >= 1)
);
--> statement-breakpoint
ALTER TABLE "reservation_series" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reservation_series" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "series_id" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "series_date" date;--> statement-breakpoint
ALTER TABLE "reservation_series" ADD CONSTRAINT "reservation_series_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_series" ADD CONSTRAINT "reservation_series_space_id_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."space"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_series" ADD CONSTRAINT "reservation_series_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_series" ADD CONSTRAINT "reservation_series_booked_by_user_id_user_id_fk" FOREIGN KEY ("booked_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservation_series_club_idx" ON "reservation_series" USING btree ("club_id");--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_series_id_reservation_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."reservation_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_series_date_unique" UNIQUE("series_id","series_date");--> statement-breakpoint
CREATE POLICY "club_isolation" ON "reservation_series" AS PERMISSIVE FOR ALL TO public USING ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK ((club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on');