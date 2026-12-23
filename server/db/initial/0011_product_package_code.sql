ALTER TABLE "product_packages" ADD COLUMN "package_code" varchar(50);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_product_packages_code" ON "product_packages" USING btree ("package_code");