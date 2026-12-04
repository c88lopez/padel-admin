-- The Player role: a login for one of the organization's customers, linked by
-- customer_id (one login per customer, only for Players). Deleting the
-- customer leaves the login unlinked.
ALTER TABLE "user" DROP CONSTRAINT "user_role_check";--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "customer_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_customer_id_unique" ON "user" USING btree ("customer_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_customer_id_player_check" CHECK ("user"."customer_id" IS NULL OR "user"."role" = 'Player');--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_role_check" CHECK ("user"."role" IN ('Owner', 'Admin', 'Manager', 'Coach', 'Front Desk', 'Player'));