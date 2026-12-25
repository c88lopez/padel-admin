ALTER TABLE "club_reservation_settings" ALTER COLUMN "timezone" SET DEFAULT 'America/Argentina/Buenos_Aires';--> statement-breakpoint
-- Every club is in Argentina for now: the old default was Europe/Madrid.
UPDATE "club_reservation_settings" SET "timezone" = 'America/Argentina/Buenos_Aires';
