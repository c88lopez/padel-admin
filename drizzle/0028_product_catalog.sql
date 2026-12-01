-- A shared product catalog per organization. stock_item becomes club_product
-- (renamed, so ids, sale links and the club_isolation policy carry over), and
-- its name and category move to product. Hand-written: drizzle-kit would drop
-- stock_item and create club_product empty. migrate.ts runs with
-- app.bypass_rls=on and no app.organization_id, so the backfill sets
-- product.organization_id itself.
CREATE TABLE "product" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text DEFAULT nullif(current_setting('app.organization_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"cost" double precision,
	"price" double precision,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_organization_name_idx" ON "product" USING btree ("organization_id",lower(btrim("name")));--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "product" AS PERMISSIVE FOR ALL TO public USING (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on') WITH CHECK (organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on');--> statement-breakpoint
-- Merge same-named items inside a club into the oldest one, so the
-- (club_id, product_id) unique index can be built: its stock is the sum, its
-- threshold the lower one, and the others' sales point at it.
UPDATE "stock_item" k SET "stock" = m."stock", "low_stock_threshold" = m."threshold"
FROM (
	SELECT "keeper", sum("stock")::integer AS "stock", min("low_stock_threshold") AS "threshold"
	FROM (
		SELECT "stock", "low_stock_threshold",
			first_value("id") OVER (PARTITION BY "club_id", lower(btrim("name")) ORDER BY "created_at", "id") AS "keeper"
		FROM "stock_item"
	) r
	GROUP BY "keeper"
	HAVING count(*) > 1
) m
WHERE k."id" = m."keeper";--> statement-breakpoint
UPDATE "sale_item" si SET "stock_item_id" = r."keeper"
FROM (
	SELECT "id", first_value("id") OVER (PARTITION BY "club_id", lower(btrim("name")) ORDER BY "created_at", "id") AS "keeper"
	FROM "stock_item"
) r
WHERE si."stock_item_id" = r."id" AND r."id" <> r."keeper";--> statement-breakpoint
DELETE FROM "stock_item" s
USING (
	SELECT "id", first_value("id") OVER (PARTITION BY "club_id", lower(btrim("name")) ORDER BY "created_at", "id") AS "keeper"
	FROM "stock_item"
) r
WHERE s."id" = r."id" AND r."id" <> r."keeper";--> statement-breakpoint
-- One product per organization and normalized name, named and categorized
-- after the oldest item. Prices start empty: clubs may charge different
-- amounts, and each keeps its current price as its override below.
INSERT INTO "product" ("id", "organization_id", "name", "category")
SELECT DISTINCT ON (c."organization_id", lower(btrim(s."name")))
	gen_random_uuid()::text, c."organization_id", btrim(s."name"), s."category"
FROM "stock_item" s
JOIN "club" c ON c."id" = s."club_id"
ORDER BY c."organization_id", lower(btrim(s."name")), s."created_at", s."id";--> statement-breakpoint
ALTER TABLE "stock_item" RENAME TO "club_product";--> statement-breakpoint
ALTER TABLE "club_product" RENAME CONSTRAINT "stock_item_pkey" TO "club_product_pkey";--> statement-breakpoint
ALTER TABLE "club_product" RENAME CONSTRAINT "stock_item_club_id_club_id_fk" TO "club_product_club_id_club_id_fk";--> statement-breakpoint
ALTER TABLE "club_product" ADD COLUMN "product_id" text;--> statement-breakpoint
UPDATE "club_product" cp SET "product_id" = p."id"
FROM "club" c, "product" p
WHERE c."id" = cp."club_id"
	AND p."organization_id" = c."organization_id"
	AND lower(btrim(p."name")) = lower(btrim(cp."name"));--> statement-breakpoint
ALTER TABLE "club_product" ALTER COLUMN "product_id" SET NOT NULL;--> statement-breakpoint
-- NO ACTION, not RESTRICT: deleting an organization cascades to club_product
-- and product in one statement, and NO ACTION checks only at its end.
ALTER TABLE "club_product" ADD CONSTRAINT "club_product_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "club_product_club_product_idx" ON "club_product" USING btree ("club_id","product_id");--> statement-breakpoint
ALTER TABLE "club_product" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "club_product" DROP COLUMN "category";--> statement-breakpoint
ALTER TABLE "club_product" ALTER COLUMN "price" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_item" RENAME COLUMN "stock_item_id" TO "club_product_id";--> statement-breakpoint
ALTER TABLE "sale_item" RENAME CONSTRAINT "sale_item_stock_item_id_stock_item_id_fk" TO "sale_item_club_product_id_club_product_id_fk";--> statement-breakpoint
ALTER TABLE "sale_item" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "sale_item" ADD COLUMN "unit_cost" double precision;--> statement-breakpoint
UPDATE "sale_item" si SET "product_id" = cp."product_id"
FROM "club_product" cp
WHERE cp."id" = si."club_product_id";--> statement-breakpoint
ALTER TABLE "sale_item" ADD CONSTRAINT "sale_item_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;
