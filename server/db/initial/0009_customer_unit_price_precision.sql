-- Drop only the scale restriction. Converting numeric(15,2) to unconstrained numeric
-- is metadata-only. The old type already bounded the integer part of existing prices.
-- Enforce that bound on new writes without scanning the tables under exclusive locks.
ALTER TABLE "customer_offer_items" ALTER COLUMN "unit_price" SET DATA TYPE numeric;--> statement-breakpoint
ALTER TABLE "customer_offer_items" ALTER COLUMN "unit_price" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "invoice_items" ALTER COLUMN "unit_price" SET DATA TYPE numeric;--> statement-breakpoint
ALTER TABLE "invoice_items" ALTER COLUMN "unit_price" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "quote_items" ALTER COLUMN "unit_price" SET DATA TYPE numeric;--> statement-breakpoint
ALTER TABLE "quote_items" ALTER COLUMN "unit_price" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "sale_items" ALTER COLUMN "unit_price" SET DATA TYPE numeric;--> statement-breakpoint
ALTER TABLE "sale_items" ALTER COLUMN "unit_price" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD CONSTRAINT "chk_customer_offer_items_unit_price_range" CHECK (abs("customer_offer_items"."unit_price") < 10000000000000) NOT VALID;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "chk_invoice_items_unit_price_range" CHECK (abs("invoice_items"."unit_price") < 10000000000000) NOT VALID;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "chk_quote_items_unit_price_range" CHECK (abs("quote_items"."unit_price") < 10000000000000) NOT VALID;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "chk_sale_items_unit_price_range" CHECK (abs("sale_items"."unit_price") < 10000000000000) NOT VALID;
