ALTER TABLE "internal_product_categories" DROP CONSTRAINT "internal_product_categories_cost_unit_check";--> statement-breakpoint
ALTER TABLE "product_types" DROP CONSTRAINT "product_types_cost_unit_check";--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD COLUMN "product_cost_unit" varchar(20);--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD COLUMN "unit_cost_override" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "product_cost_unit" varchar(20);--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "unit_cost_override" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "product_cost_unit" varchar(20);--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "unit_cost_override" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "internal_product_categories" ADD CONSTRAINT "internal_product_categories_cost_unit_check" CHECK ("internal_product_categories"."cost_unit" IN ('unit', 'hours', 'days'));--> statement-breakpoint
ALTER TABLE "product_types" ADD CONSTRAINT "product_types_cost_unit_check" CHECK ("product_types"."cost_unit" IN ('unit', 'hours', 'days'));