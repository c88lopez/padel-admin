ALTER TABLE "reservation" ADD COLUMN "confirmation_status" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "confirmation_requested_at" timestamp;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "confirmation_response" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "confirmation_responded_at" timestamp;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "confirmation_message_id" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_confirmation_status_check" CHECK ("reservation"."confirmation_status" IN ('pending', 'confirmed', 'declined'));