ALTER TABLE "customer_offer_items" ADD COLUMN "sale_basis" jsonb;--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "sale_basis" jsonb;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "sale_basis" jsonb;