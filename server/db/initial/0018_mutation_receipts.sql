CREATE TABLE "mutation_receipts" (
	"user_id" varchar(50) NOT NULL,
	"key" uuid NOT NULL,
	"fingerprint" varchar(64) NOT NULL,
	"resource_id" varchar(255),
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mutation_receipts_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD CONSTRAINT "mutation_receipts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_mutation_receipts_expiry" ON "mutation_receipts" USING btree ("expires_at");