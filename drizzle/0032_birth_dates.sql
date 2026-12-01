-- Ages are computed from birth dates, never stored. player.age goes (an age
-- cannot be turned back into a birth date) and players get an optional
-- birth_date; coach.birthday is renamed to match.
ALTER TABLE "coach" RENAME COLUMN "birthday" TO "birth_date";--> statement-breakpoint
ALTER TABLE "player" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "player" DROP COLUMN "age";
