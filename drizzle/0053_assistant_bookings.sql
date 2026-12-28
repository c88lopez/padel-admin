ALTER TABLE "organization_communications" ADD COLUMN "bot_can_book" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "bot_offer" jsonb;--> statement-breakpoint
ALTER TABLE "reservation" ADD COLUMN "source_message_id" text;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_source_message_id_unique" UNIQUE("source_message_id");