-- Unique indexes are named "_unique" like the rest of the schema, not "_idx",
-- which hid that they're unique. drizzle-kit generated a drop and create;
-- renaming keeps the indexes (and their protection) in place.
ALTER INDEX "club_product_club_product_idx" RENAME TO "club_product_club_id_product_id_unique";--> statement-breakpoint
ALTER INDEX "product_organization_name_idx" RENAME TO "product_organization_id_name_unique";
