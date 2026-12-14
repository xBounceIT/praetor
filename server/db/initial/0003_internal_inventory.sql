CREATE TABLE "asset_history" (
	"asset_id" varchar(50) NOT NULL,
	"version" integer NOT NULL,
	"placement" varchar(20) NOT NULL,
	"recipient_id" varchar(50),
	"destination" varchar(255),
	"effective_on" date NOT NULL,
	"user_id" varchar(50),
	"actor_id" varchar(50),
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_history_asset_id_version_pk" PRIMARY KEY("asset_id","version")
);
--> statement-breakpoint
CREATE TABLE "internal_assets" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"supplier" varchar(255),
	"purchased_on" date,
	"invoice_number" varchar(100),
	"amount" numeric(15, 2),
	"notes" text,
	"placement" varchar(20) NOT NULL,
	"recipient_id" varchar(50),
	"destination" varchar(255),
	"effective_on" date NOT NULL,
	"user_id" varchar(50),
	"code" varchar(100) NOT NULL,
	"type" varchar(50) NOT NULL,
	"brand" varchar(100),
	"model" varchar(255),
	"serial" varchar(255),
	"equipment" text,
	"has_os_license" boolean,
	"has_office_license" boolean,
	"warranty_until" date,
	CONSTRAINT "asset_placement" CHECK (
    ("internal_assets"."placement" = 'personal' AND "internal_assets"."destination" IS NULL AND "internal_assets"."recipient_id" IS NULL)
    OR ("internal_assets"."placement" = 'internal' AND "internal_assets"."user_id" IS NULL AND "internal_assets"."recipient_id" IS NULL)
    OR ("internal_assets"."placement" = 'transferred' AND "internal_assets"."user_id" IS NULL AND "internal_assets"."recipient_id" IS NOT NULL AND "internal_assets"."destination" IS NOT NULL)
  ),
	CONSTRAINT "asset_amount" CHECK ("internal_assets"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "internal_subscriptions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"supplier" varchar(255) NOT NULL,
	"purchased_on" date,
	"invoice_number" varchar(100),
	"amount" numeric(15, 2),
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"product" varchar(255) NOT NULL,
	"type" varchar(20) NOT NULL,
	"expires_on" date,
	"billing_frequency" varchar(20) NOT NULL,
	CONSTRAINT "license_amount" CHECK ("internal_subscriptions"."amount" >= 0),
	CONSTRAINT "license_frequency" CHECK ("internal_subscriptions"."billing_frequency" IN ('one_time','monthly','quarterly','annual')),
	CONSTRAINT "license_term" CHECK (("internal_subscriptions"."type" = 'perpetual' AND "internal_subscriptions"."expires_on" IS NULL AND "internal_subscriptions"."billing_frequency" = 'one_time') OR (("internal_subscriptions"."type" = 'term' AND "internal_subscriptions"."expires_on" IS NOT NULL OR "internal_subscriptions"."type" = 'ongoing') AND ("internal_subscriptions"."purchased_on" IS NULL OR "internal_subscriptions"."expires_on" IS NULL OR "internal_subscriptions"."purchased_on" <= "internal_subscriptions"."expires_on")))
);
--> statement-breakpoint
CREATE TABLE "inventory_options" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"kind" varchar(20) NOT NULL,
	"name" varchar(100) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "option_kind" CHECK ("inventory_options"."kind" IN ('flag','recipient','type'))
);
--> statement-breakpoint
CREATE TABLE "inventory_user_flags" (
	"user_id" varchar(50) NOT NULL,
	"flag_id" varchar(50) NOT NULL,
	CONSTRAINT "inventory_user_flags_user_id_flag_id_pk" PRIMARY KEY("user_id","flag_id")
);
--> statement-breakpoint
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_asset_id_internal_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."internal_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_recipient_id_inventory_options_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_recipient_id_inventory_options_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_type_inventory_options_id_fk" FOREIGN KEY ("type") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_user_flags" ADD CONSTRAINT "inventory_user_flags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_user_flags" ADD CONSTRAINT "inventory_user_flags_flag_id_inventory_options_id_fk" FOREIGN KEY ("flag_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_internal_assets_code" ON "internal_assets" USING btree (lower(trim("code")));--> statement-breakpoint
CREATE INDEX "idx_internal_assets_user" ON "internal_assets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_inventory_options_name" ON "inventory_options" USING btree ("kind",lower(trim("name")));