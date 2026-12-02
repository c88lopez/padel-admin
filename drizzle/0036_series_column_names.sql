-- class_series.count read like a tally and interval is also a Postgres type;
-- they're the RRULE COUNT and INTERVAL, so the columns say so. Postgres updates
-- the CHECK expressions on a column rename (end_check included), so only the
-- constraint names change; drizzle-kit had dropped and re-added all three.
ALTER TABLE "class_series" RENAME COLUMN "interval" TO "repeat_interval";--> statement-breakpoint
ALTER TABLE "class_series" RENAME COLUMN "count" TO "occurrence_count";--> statement-breakpoint
ALTER TABLE "class_series" RENAME CONSTRAINT "class_series_interval_check" TO "class_series_repeat_interval_check";--> statement-breakpoint
ALTER TABLE "class_series" RENAME CONSTRAINT "class_series_count_check" TO "class_series_occurrence_count_check";
