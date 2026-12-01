-- Money columns from double precision to numeric(10,2), so amounts are exact
-- and sums do not drift. The cast rounds existing values to cents.
ALTER TABLE "club_product" ALTER COLUMN "price" SET DATA TYPE numeric(10, 2);--> statement-breakpoint
ALTER TABLE "product" ALTER COLUMN "cost" SET DATA TYPE numeric(10, 2);--> statement-breakpoint
ALTER TABLE "product" ALTER COLUMN "price" SET DATA TYPE numeric(10, 2);--> statement-breakpoint
ALTER TABLE "sale_item" ALTER COLUMN "unit_price" SET DATA TYPE numeric(10, 2);--> statement-breakpoint
ALTER TABLE "sale_item" ALTER COLUMN "unit_cost" SET DATA TYPE numeric(10, 2);
