-- One name for one concept: player becomes customer (pilates students aren't
-- players), coach_class_attendee's columns name the tables they point at, and
-- reservation's typed name is customer_name. Renamed, not recreated, so ids,
-- foreign keys, the club_isolation policy and FORCE carry over. drizzle-kit
-- dropped and re-added every constraint; they're renamed in place instead, to
-- the names its snapshot expects.
ALTER TABLE "player" RENAME TO "customer";--> statement-breakpoint
ALTER TABLE "customer" RENAME CONSTRAINT "player_pkey" TO "customer_pkey";--> statement-breakpoint
ALTER TABLE "customer" RENAME CONSTRAINT "player_club_id_club_id_fk" TO "customer_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "customer" RENAME CONSTRAINT "player_gender_check" TO "customer_gender_check";--> statement-breakpoint
ALTER TABLE "customer_activity_profile" RENAME CONSTRAINT "customer_activity_profile_customer_id_player_id_fk" TO "customer_activity_profile_customer_id_customer_id_fk";--> statement-breakpoint
ALTER TABLE "reservation" RENAME COLUMN "player" TO "customer_name";--> statement-breakpoint
ALTER TABLE "reservation" RENAME CONSTRAINT "reservation_customer_id_player_id_fk" TO "reservation_customer_id_customer_id_fk";--> statement-breakpoint
ALTER TABLE "coach_class_attendee" RENAME COLUMN "class_id" TO "coach_class_id";--> statement-breakpoint
ALTER TABLE "coach_class_attendee" RENAME COLUMN "player_id" TO "customer_id";--> statement-breakpoint
ALTER TABLE "coach_class_attendee" RENAME CONSTRAINT "coach_class_attendee_class_id_player_id_pk" TO "coach_class_attendee_coach_class_id_customer_id_pk";--> statement-breakpoint
ALTER TABLE "coach_class_attendee" RENAME CONSTRAINT "coach_class_attendee_class_id_coach_class_id_fk" TO "coach_class_attendee_coach_class_id_coach_class_id_fk";--> statement-breakpoint
ALTER TABLE "coach_class_attendee" RENAME CONSTRAINT "coach_class_attendee_player_id_player_id_fk" TO "coach_class_attendee_customer_id_customer_id_fk";--> statement-breakpoint
ALTER TABLE "club_reservation_settings" RENAME COLUMN "max_concurrent_per_player" TO "max_concurrent_per_customer";
