CREATE TABLE "table_view_defaults" (
	"user_id" varchar(50) NOT NULL,
	"scope_key" varchar(150) NOT NULL,
	"view_id" varchar(50) NOT NULL,
	CONSTRAINT "table_view_defaults_user_id_scope_key_pk" PRIMARY KEY("user_id","scope_key")
);
--> statement-breakpoint
ALTER TABLE "table_view_defaults" ADD CONSTRAINT "table_view_defaults_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_view_defaults" ADD CONSTRAINT "table_view_defaults_view_id_saved_views_id_fk" FOREIGN KEY ("view_id") REFERENCES "public"."saved_views"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_table_view_defaults_view" ON "table_view_defaults" USING btree ("view_id");