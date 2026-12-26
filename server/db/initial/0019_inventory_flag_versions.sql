CREATE TABLE "inventory_flag_versions" (
	"user_id" varchar(50) NOT NULL,
	"flag_id" varchar(50) NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "inventory_flag_versions_user_id_flag_id_pk" PRIMARY KEY("user_id","flag_id")
);
--> statement-breakpoint
ALTER TABLE "inventory_flag_versions" ADD CONSTRAINT "inventory_flag_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_flag_versions" ADD CONSTRAINT "inventory_flag_versions_flag_id_inventory_options_id_fk" FOREIGN KEY ("flag_id") REFERENCES "public"."inventory_options"("id") ON DELETE cascade ON UPDATE no action;