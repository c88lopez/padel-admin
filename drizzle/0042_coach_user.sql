-- A Coach user, or an Admin who also coaches, can be the login of one of the
-- organization's coaches, linked by coach_id (optional, one login per coach,
-- only for those roles). Deleting the coach leaves the login unlinked.
ALTER TABLE "user" ADD COLUMN "coach_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_coach_id_coach_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."coach"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_coach_id_unique" ON "user" USING btree ("coach_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_coach_id_coach_check" CHECK ("user"."coach_id" IS NULL OR "user"."role" IN ('Admin', 'Coach'));