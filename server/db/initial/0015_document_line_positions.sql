ALTER TABLE "customer_offer_items" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;