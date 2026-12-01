-- start_time from text ("HH:MM") to time, so the database checks and compares
-- it as a time. Hand-edited: text has no implicit cast to time, so each column
-- needs USING. A malformed value fails the migration (and the deploy) rather
-- than being guessed at.
ALTER TABLE "class_series" ALTER COLUMN "start_time" SET DATA TYPE time USING "start_time"::time;--> statement-breakpoint
ALTER TABLE "coach_class" ALTER COLUMN "start_time" SET DATA TYPE time USING "start_time"::time;--> statement-breakpoint
ALTER TABLE "reservation" ALTER COLUMN "start_time" SET DATA TYPE time USING "start_time"::time;
