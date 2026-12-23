CREATE TABLE "product_package_items" (
	"package_id" varchar(50) NOT NULL,
	"product_id" varchar(50) NOT NULL,
	"quantity" numeric(10, 2) NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "product_package_items_package_id_product_id_pk" PRIMARY KEY("package_id","product_id"),
	CONSTRAINT "chk_product_package_quantity" CHECK ("product_package_items"."quantity">0)
);
--> statement-breakpoint
CREATE TABLE "product_packages" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(150) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD COLUMN "package_group" jsonb;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "package_group" jsonb;--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "package_group" jsonb;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "package_group" jsonb;--> statement-breakpoint
ALTER TABLE "product_package_items" ADD CONSTRAINT "product_package_items_package_id_product_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."product_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_package_items" ADD CONSTRAINT "product_package_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_product_package_items_product" ON "product_package_items" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_product_packages_name" ON "product_packages" USING btree (lower("name"));