-- CHECK constraints keeping the status-like columns within the lists the app
-- validates against (src/lib: USER_ROLES, USER_STATUSES, TENANT_STATUSES,
-- GENDERS, PAYMENT_STATUSES). A row outside them fails the migration.
ALTER TABLE "user" ADD CONSTRAINT "user_role_check" CHECK ("user"."role" IN ('Owner', 'Admin', 'Manager', 'Coach', 'Front Desk'));--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_status_check" CHECK ("user"."status" IN ('active', 'archived'));--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_status_check" CHECK ("club"."status" IN ('active', 'inactive'));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_status_check" CHECK ("organization"."status" IN ('active', 'inactive'));--> statement-breakpoint
ALTER TABLE "player" ADD CONSTRAINT "player_gender_check" CHECK ("player"."gender" IN ('Male', 'Female'));--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_payment_status_check" CHECK ("reservation"."payment_status" IN ('paid', 'partial', 'unpaid'));
