CREATE TABLE "app_branding" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"company_name" varchar(120),
	"logo_stored_name" varchar(255),
	"logo_mime_type" varchar(100),
	"logo_file_size" integer,
	"logo_updated_at" timestamp,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "app_branding_id_check" CHECK ("app_branding"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"action" varchar(100) DEFAULT 'user.login' NOT NULL,
	"entity_type" varchar(50),
	"entity_id" varchar(100),
	"ip_address" varchar(255) NOT NULL,
	"details" jsonb,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "auth_account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_bootstrap" (
	"id" text PRIMARY KEY NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "auth_rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "auth_session" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"impersonated_by" text,
	"active_role" text,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_sso_provider" (
	"id" text PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"oidc_config" text,
	"saml_config" text,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"organization_id" text,
	"domain" text NOT NULL,
	CONSTRAINT "auth_sso_provider_provider_id_unique" UNIQUE("provider_id")
);
--> statement-breakpoint
CREATE TABLE "auth_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"role" text,
	"banned" boolean DEFAULT false,
	"ban_reason" text,
	"ban_expires" timestamp with time zone,
	CONSTRAINT "auth_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "auth_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_profile_options" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"category" varchar(50) NOT NULL,
	"value" varchar(120) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_client_profile_options_category" CHECK ("client_profile_options"."category" IN ('sector', 'numberOfEmployees', 'revenue', 'officeCountRange'))
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"is_disabled" boolean DEFAULT false,
	"is_own_company" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"type" varchar(20) DEFAULT 'company',
	"contact_name" varchar(255),
	"client_code" varchar(50),
	"email" varchar(255),
	"phone" varchar(50),
	"address" text,
	"description" text,
	"ateco_code" varchar(50),
	"website" varchar(255),
	"sector" varchar(120),
	"number_of_employees" varchar(120),
	"revenue" varchar(120),
	"fiscal_code" varchar(50),
	"vat_number" varchar(50),
	"tax_code" varchar(50),
	"office_count_range" varchar(120),
	"contacts" jsonb DEFAULT '[]'::jsonb,
	"address_country" varchar(100),
	"address_state" varchar(100),
	"address_cap" varchar(20),
	"address_province" varchar(100),
	"address_civic_number" varchar(30),
	"address_line" text
);
--> statement-breakpoint
CREATE TABLE "user_clients" (
	"user_id" varchar(50) NOT NULL,
	"client_id" varchar(50) NOT NULL,
	"assignment_source" varchar(20) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "user_clients_user_id_client_id_pk" PRIMARY KEY("user_id","client_id"),
	CONSTRAINT "user_clients_assignment_source_check" CHECK ("user_clients"."assignment_source" IN ('manual', 'top_manager_auto', 'project_cascade'))
);
--> statement-breakpoint
CREATE TABLE "customer_offer_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"offer_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"product_name" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_mol_percentage" numeric(5, 2),
	"discount" numeric(5, 2) DEFAULT '0',
	"note" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"unit_type" varchar(10) DEFAULT 'hours',
	"supplier_quote_id" varchar(100),
	"supplier_quote_item_id" varchar(50),
	"supplier_quote_supplier_name" varchar(255),
	"supplier_quote_unit_price" numeric(19, 6),
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_customer_offer_items_unit_type" CHECK ("customer_offer_items"."unit_type" IN ('hours', 'days', 'unit')),
	CONSTRAINT "chk_customer_offer_items_product_cost_non_negative" CHECK ("customer_offer_items"."product_cost" >= 0),
	CONSTRAINT "chk_customer_offer_items_duration_months" CHECK ("customer_offer_items"."duration_months" >= 1),
	CONSTRAINT "chk_customer_offer_items_duration_unit" CHECK ("customer_offer_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_customer_offer_items_pricing_semantics_version" CHECK ("customer_offer_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "customer_offers" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"linked_quote_id" varchar(100) NOT NULL,
	"client_id" varchar(50) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(10) DEFAULT 'percentage' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"delivery_date" date,
	"expiration_date" date NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"linked_quote_candidate_id" varchar(100),
	"revision_number" integer DEFAULT 0 NOT NULL,
	"revision_code" varchar(50),
	"description" text,
	CONSTRAINT "customer_offers_status_check" CHECK ("customer_offers"."status" IN ('draft', 'sent', 'accepted', 'denied')),
	CONSTRAINT "chk_customer_offers_discount_type" CHECK ("customer_offers"."discount_type" IN ('percentage', 'currency')),
	CONSTRAINT "chk_customer_offers_revision" CHECK (("customer_offers"."revision_number" = 0 AND "customer_offers"."revision_code" IS NULL) OR ("customer_offers"."revision_number" > 0 AND "customer_offers"."revision_code" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "document_code_counters" (
	"module_id" varchar(50) NOT NULL,
	"year" integer NOT NULL,
	"next_sequence" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "document_code_counters_module_id_year_pk" PRIMARY KEY("module_id","year"),
	CONSTRAINT "document_code_counters_year_check" CHECK ("document_code_counters"."year" >= 1 AND "document_code_counters"."year" <= 9999),
	CONSTRAINT "document_code_counters_next_sequence_check" CHECK ("document_code_counters"."next_sequence" >= 1)
);
--> statement-breakpoint
CREATE TABLE "document_code_templates" (
	"module_id" varchar(50) PRIMARY KEY NOT NULL,
	"prefix" varchar(20) NOT NULL,
	"template" varchar(120) NOT NULL,
	"sequence_padding" integer DEFAULT 4 NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "document_code_templates_prefix_not_blank" CHECK (length(trim("document_code_templates"."prefix")) > 0),
	CONSTRAINT "document_code_templates_template_not_blank" CHECK (length(trim("document_code_templates"."template")) > 0),
	CONSTRAINT "document_code_templates_sequence_padding_check" CHECK ("document_code_templates"."sequence_padding" >= 1 AND "document_code_templates"."sequence_padding" <= 9)
);
--> statement-breakpoint
CREATE TABLE "email_config" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false,
	"smtp_host" varchar(255) DEFAULT '',
	"smtp_port" integer DEFAULT 587,
	"smtp_encryption" varchar(20) DEFAULT 'tls',
	"smtp_reject_unauthorized" boolean DEFAULT true,
	"smtp_user" varchar(255) DEFAULT '',
	"smtp_password" text DEFAULT '',
	"from_email" varchar(255) DEFAULT '',
	"from_name" varchar(255) DEFAULT 'Praetor',
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "email_config_id_check" CHECK ("email_config"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "general_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"currency" varchar(10) DEFAULT '€',
	"daily_limit" numeric(4, 2) DEFAULT '8.00',
	"start_of_week" varchar(10) DEFAULT 'Monday',
	"treat_saturday_as_holiday" boolean DEFAULT true,
	"enable_ai_reporting" boolean DEFAULT false,
	"session_idle_timeout_minutes" integer DEFAULT 30 NOT NULL,
	"gemini_api_key" text,
	"ai_provider" varchar(20) DEFAULT 'gemini',
	"openrouter_api_key" text,
	"anthropic_api_key" text,
	"openai_api_key" text,
	"local_api_key" text,
	"local_base_url" varchar(2048),
	"gemini_model_id" varchar(255),
	"openrouter_model_id" varchar(255),
	"anthropic_model_id" varchar(255),
	"openai_model_id" varchar(255),
	"local_model_id" varchar(255),
	"allow_weekend_selection" boolean DEFAULT true,
	"default_location" varchar(20) DEFAULT 'remote',
	"ril_company_name" varchar(255) DEFAULT '',
	"ril_default_start_time" varchar(5) DEFAULT '09:00',
	"ril_default_exit_time" varchar(5) DEFAULT '18:00',
	"ril_lunch_break_minutes" integer DEFAULT 60,
	"ril_note_options" jsonb DEFAULT '[{"value":"P","label":"Ferie"},{"value":"P2","label":"Permesso"},{"value":"M","label":"Malattia"},{"value":"F","label":"Festivita"}]'::jsonb,
	"ril_transfer_options" jsonb DEFAULT '["In sede","Telelavoro"]'::jsonb,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "general_settings_id_check" CHECK ("general_settings"."id" = 1),
	CONSTRAINT "general_settings_start_of_week_check" CHECK ("general_settings"."start_of_week" IN ('Monday', 'Sunday')),
	CONSTRAINT "general_settings_ai_provider_check" CHECK ("general_settings"."ai_provider" IN ('gemini', 'openrouter', 'anthropic', 'openai', 'local')),
	CONSTRAINT "general_settings_ril_default_start_time_check" CHECK ("general_settings"."ril_default_start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "general_settings_ril_default_exit_time_check" CHECK ("general_settings"."ril_default_exit_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "general_settings_ril_lunch_break_minutes_check" CHECK ("general_settings"."ril_lunch_break_minutes" >= 0 AND "general_settings"."ril_lunch_break_minutes" <= 240),
	CONSTRAINT "general_settings_ril_note_options_array_check" CHECK (jsonb_typeof("general_settings"."ril_note_options") = 'array'),
	CONSTRAINT "general_settings_ril_transfer_options_array_check" CHECK (jsonb_typeof("general_settings"."ril_transfer_options") = 'array'),
	CONSTRAINT "general_settings_session_idle_timeout_minutes_check" CHECK ("general_settings"."session_idle_timeout_minutes" >= 5 AND "general_settings"."session_idle_timeout_minutes" <= 1440)
);
--> statement-breakpoint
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
CREATE TABLE "invoice_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"invoice_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"description" varchar(255) NOT NULL,
	"unit_of_measure" varchar(20) DEFAULT 'unit' NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(5, 2) DEFAULT '0',
	"tax_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_invoice_items_duration_months" CHECK ("invoice_items"."duration_months" >= 1),
	CONSTRAINT "chk_invoice_items_duration_unit" CHECK ("invoice_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_invoice_items_pricing_semantics_version" CHECK ("invoice_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"linked_sale_id" varchar(100),
	"client_id" varchar(50) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"subtotal" numeric(12, 2) DEFAULT '0' NOT NULL,
	"tax_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"amount_paid" numeric(12, 2) DEFAULT '0' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" IN ('draft', 'sent', 'paid', 'overdue', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "mcp_tokens" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"role_id" varchar(50) NOT NULL,
	"name" varchar(120) NOT NULL,
	"token_prefix" varchar(32) NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"scope" varchar(16) DEFAULT 'full' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"last_used_at" timestamp,
	"revoked_at" timestamp,
	"token_version_at_issue" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"type" varchar(50) NOT NULL,
	"title" varchar(255) NOT NULL,
	"message" text,
	"data" jsonb,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "offer_versions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"offer_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" varchar(20) DEFAULT 'update' NOT NULL,
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_offer_versions_reason" CHECK ("offer_versions"."reason" IN ('update', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "order_versions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"order_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" varchar(20) DEFAULT 'update' NOT NULL,
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_order_versions_reason" CHECK ("order_versions"."reason" IN ('update', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "overtime_notification_events" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"event_date" date NOT NULL,
	"source" varchar(20) NOT NULL,
	"hours" numeric(10, 2) NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "overtime_notification_events_user_date_source_unique" UNIQUE("user_id","event_date","source"),
	CONSTRAINT "overtime_notification_events_source_check" CHECK ("overtime_notification_events"."source" IN ('tracker', 'ril_manual')),
	CONSTRAINT "overtime_notification_events_hours_check" CHECK ("overtime_notification_events"."hours" >= 0),
	CONSTRAINT "overtime_notification_events_reasons_array_check" CHECK (jsonb_typeof("overtime_notification_events"."reasons") = 'array')
);
--> statement-breakpoint
CREATE TABLE "personal_access_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"token_prefix" varchar(32) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"last_used_at" timestamp,
	"token_version_at_issue" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "personal_access_tokens_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "personal_access_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "internal_product_categories" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"type" varchar(50) NOT NULL,
	"cost_unit" varchar(20) DEFAULT 'unit' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "internal_product_categories_cost_unit_check" CHECK ("internal_product_categories"."cost_unit" IN ('unit', 'hours'))
);
--> statement-breakpoint
CREATE TABLE "internal_product_subcategories" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"category_id" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"product_code" varchar(50) NOT NULL,
	"costo" numeric(15, 2) DEFAULT '0' NOT NULL,
	"mol_percentage" numeric(5, 2) DEFAULT '0' NOT NULL,
	"cost_unit" varchar(20) DEFAULT 'unit' NOT NULL,
	"category" varchar(100),
	"type" varchar(50) DEFAULT 'item' NOT NULL,
	"description" text,
	"subcategory" varchar(100),
	"is_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"supplier_id" varchar(50)
);
--> statement-breakpoint
CREATE TABLE "product_types" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	"cost_unit" varchar(20) DEFAULT 'unit' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "product_types_cost_unit_check" CHECK ("product_types"."cost_unit" IN ('unit', 'hours'))
);
--> statement-breakpoint
CREATE TABLE "project_rules" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"project_id" varchar(50) NOT NULL,
	"name" varchar(255) NOT NULL,
	"field" varchar(50) NOT NULL,
	"operator" varchar(30) NOT NULL,
	"value" text NOT NULL,
	"condition_logic" varchar(10) DEFAULT 'and' NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"action_type" varchar(30) DEFAULT 'notify' NOT NULL,
	"action_config" jsonb DEFAULT '{"recipientUserIds":[],"recipientRoleIds":[]}'::jsonb NOT NULL,
	"evaluation_mode" varchar(20) DEFAULT 'continuous' NOT NULL,
	"schedule_config" jsonb DEFAULT '{"frequency":"monthly","userIds":[],"taskIds":[]}'::jsonb NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"condition_met" boolean DEFAULT false NOT NULL,
	"last_triggered_at" timestamp,
	"last_evaluated_period" varchar(160),
	"config_version" integer DEFAULT 0 NOT NULL,
	"created_by" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"client_id" varchar(50) NOT NULL,
	"description" text,
	"is_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"order_id" varchar(100),
	"offer_id" varchar(100),
	"start_date" date,
	"end_date" date,
	"revenue" numeric(15, 2),
	"billing_type" varchar(30) DEFAULT 'time_and_materials' NOT NULL,
	"billing_frequency" varchar(20) DEFAULT 'monthly' NOT NULL,
	"status" varchar(20) DEFAULT 'da_fare' NOT NULL,
	"tipo" varchar(20) DEFAULT 'attivo' NOT NULL,
	"tipo_confirmed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "projects_billing_type_check" CHECK ("projects"."billing_type" IN ('retainer', 'time_and_materials')),
	CONSTRAINT "projects_tipo_check" CHECK ("projects"."tipo" IN ('attivo', 'passivo', 'interno')),
	CONSTRAINT "projects_internal_links_check" CHECK ("projects"."tipo" <> 'interno' OR ("projects"."order_id" IS NULL AND "projects"."offer_id" IS NULL)),
	CONSTRAINT "projects_status_check" CHECK ("projects"."status" IN ('da_fare', 'in_corso', 'in_pausa', 'terminato', 'perpetuo')),
	CONSTRAINT "projects_billing_frequency_check" CHECK ("projects"."billing_frequency" IN ('monthly', 'one_time')),
	CONSTRAINT "projects_date_range_check" CHECK ("projects"."start_date" IS NULL OR "projects"."end_date" IS NULL OR "projects"."start_date" <= "projects"."end_date"),
	CONSTRAINT "projects_revenue_non_negative_check" CHECK ("projects"."revenue" IS NULL OR "projects"."revenue" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_projects" (
	"user_id" varchar(50) NOT NULL,
	"project_id" varchar(50) NOT NULL,
	"assignment_source" varchar(20) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "user_projects_user_id_project_id_pk" PRIMARY KEY("user_id","project_id"),
	CONSTRAINT "user_projects_assignment_source_check" CHECK ("user_projects"."assignment_source" IN ('manual', 'top_manager_auto', 'project_cascade'))
);
--> statement-breakpoint
CREATE TABLE "quote_communication_channels" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"icon" varchar(50) DEFAULT 'comments' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "quote_candidates" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"name" varchar(100) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"state" varchar(20) DEFAULT 'active' NOT NULL,
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(10) DEFAULT 'percentage' NOT NULL,
	"expiration_date" date NOT NULL,
	"communication_channel_id" varchar(50) NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "quote_candidates_state_check" CHECK ("quote_candidates"."state" IN ('active', 'selected', 'discarded')),
	CONSTRAINT "chk_quote_candidates_discount_type" CHECK ("quote_candidates"."discount_type" IN ('percentage', 'currency'))
);
--> statement-breakpoint
CREATE TABLE "quote_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"product_name" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_mol_percentage" numeric(5, 2),
	"supplier_quote_id" varchar(100),
	"supplier_quote_item_id" varchar(50),
	"supplier_quote_supplier_name" varchar(255),
	"supplier_quote_unit_price" numeric(19, 6),
	"discount" numeric(5, 2) DEFAULT '0',
	"note" text,
	"unit_type" varchar(10) DEFAULT 'hours',
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"position" integer DEFAULT 0 NOT NULL,
	"candidate_id" varchar(100),
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_quote_items_unit_type" CHECK ("quote_items"."unit_type" IN ('hours', 'days', 'unit')),
	CONSTRAINT "chk_quote_items_duration_months" CHECK ("quote_items"."duration_months" >= 1),
	CONSTRAINT "chk_quote_items_duration_unit" CHECK ("quote_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_quote_items_pricing_semantics_version" CHECK ("quote_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"client_id" varchar(50) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(10) DEFAULT 'percentage' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"expiration_date" date NOT NULL,
	"communication_channel_id" varchar(50) NOT NULL,
	"linked_supplier_quote_id" varchar(100),
	"revision_number" integer DEFAULT 0 NOT NULL,
	"revision_code" varchar(50),
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"description" text,
	CONSTRAINT "quotes_status_check" CHECK ("quotes"."status" IN ('draft', 'sent', 'offer', 'accepted', 'denied')),
	CONSTRAINT "chk_quotes_discount_type" CHECK ("quotes"."discount_type" IN ('percentage', 'currency')),
	CONSTRAINT "chk_quotes_revision" CHECK (("quotes"."revision_number" = 0 AND "quotes"."revision_code" IS NULL) OR ("quotes"."revision_number" > 0 AND "quotes"."revision_code" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "quote_versions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" varchar(20) DEFAULT 'update' NOT NULL,
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_quote_versions_reason" CHECK ("quote_versions"."reason" IN ('update', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "report_chat_messages" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"session_id" varchar(50) NOT NULL,
	"role" varchar(20) NOT NULL,
	"content" text NOT NULL,
	"thought_content" text,
	"ai_provider" varchar(20),
	"ai_model_id" varchar(255),
	"context_tokens_used" integer,
	"context_window_tokens" integer,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "report_chat_messages_role_check" CHECK ("report_chat_messages"."role" IN ('user', 'assistant'))
);
--> statement-breakpoint
CREATE TABLE "report_chat_sessions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"title" varchar(255) DEFAULT 'AI Reporting' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "resale_activities" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"resale_id" varchar(50) NOT NULL,
	"name" varchar(255) NOT NULL,
	"billing_frequency" varchar(20) DEFAULT 'one_time' NOT NULL,
	"category_id" varchar(50) NOT NULL,
	"cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"revenue" numeric(15, 2) DEFAULT '0' NOT NULL,
	"released" boolean DEFAULT false NOT NULL,
	"due_date" date,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "resale_activities_billing_frequency_check" CHECK ("resale_activities"."billing_frequency" IN ('monthly', 'quarterly', 'annual', 'one_time')),
	CONSTRAINT "resale_activities_cost_non_negative_check" CHECK ("resale_activities"."cost" >= 0),
	CONSTRAINT "resale_activities_revenue_non_negative_check" CHECK ("resale_activities"."revenue" >= 0)
);
--> statement-breakpoint
CREATE TABLE "resale_categories" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "resales" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"client_order_id" varchar(100) NOT NULL,
	"supplier_order_id" varchar(100) NOT NULL,
	"start_date" date,
	"due_date" date,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "offer_revisions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"revision_number" integer NOT NULL,
	"revision_code" varchar(50) NOT NULL,
	"title" varchar(200),
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"offer_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "chk_offer_revisions_number" CHECK ("offer_revisions"."revision_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "quote_revisions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"revision_number" integer NOT NULL,
	"revision_code" varchar(50) NOT NULL,
	"title" varchar(200),
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"quote_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "chk_quote_revisions_number" CHECK ("quote_revisions"."revision_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "revision_code_template" (
	"id" varchar(20) PRIMARY KEY NOT NULL,
	"prefix" varchar(20) DEFAULT 'REV' NOT NULL,
	"template" varchar(100) DEFAULT '{PREFIX}{SEQ}' NOT NULL,
	"sequence_padding" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_revision_code_template_singleton" CHECK ("revision_code_template"."id" = 'default'),
	CONSTRAINT "chk_revision_code_template_padding" CHECK ("revision_code_template"."sequence_padding" BETWEEN 1 AND 12),
	CONSTRAINT "chk_revision_code_template_sequence" CHECK ("revision_code_template"."template" LIKE '%{SEQ}%')
);
--> statement-breakpoint
CREATE TABLE "supplier_quote_revisions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"revision_number" integer NOT NULL,
	"revision_code" varchar(50) NOT NULL,
	"title" varchar(200),
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"quote_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "chk_supplier_quote_revisions_number" CHECK ("supplier_quote_revisions"."revision_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "ril_drafts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"month_key" varchar(7) NOT NULL,
	"rows" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "ril_drafts_user_month_unique" UNIQUE("user_id","month_key"),
	CONSTRAINT "ril_drafts_month_key_check" CHECK ("ril_drafts"."month_key" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "ril_drafts_rows_object_check" CHECK (jsonb_typeof("ril_drafts"."rows") = 'object')
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" varchar(50) NOT NULL,
	"permission" varchar(100) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "role_permissions_role_id_permission_pk" PRIMARY KEY("role_id","permission")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"is_system" boolean DEFAULT false,
	"is_admin" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "roles_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"sale_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"product_name" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"product_mol_percentage" numeric(5, 2),
	"discount" numeric(5, 2) DEFAULT '0',
	"unit_type" varchar(10) DEFAULT 'hours',
	"note" text,
	"supplier_quote_id" varchar(100),
	"supplier_quote_item_id" varchar(50),
	"supplier_quote_supplier_name" varchar(255),
	"supplier_quote_unit_price" numeric(19, 6),
	"supplier_sale_id" varchar(100),
	"supplier_sale_item_id" varchar(50),
	"supplier_sale_supplier_name" varchar(255),
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_sale_items_unit_type" CHECK ("sale_items"."unit_type" IN ('hours', 'days', 'unit')),
	CONSTRAINT "chk_sale_items_duration_months" CHECK ("sale_items"."duration_months" >= 1),
	CONSTRAINT "chk_sale_items_duration_unit" CHECK ("sale_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_sale_items_pricing_semantics_version" CHECK ("sale_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"linked_quote_id" varchar(100),
	"linked_offer_id" varchar(100),
	"client_id" varchar(50) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(10) DEFAULT 'percentage' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"description" text,
	CONSTRAINT "sales_status_check" CHECK ("sales"."status" IN ('draft', 'confirmed', 'denied')),
	CONSTRAINT "chk_sales_discount_type" CHECK ("sales"."discount_type" IN ('percentage', 'currency'))
);
--> statement-breakpoint
CREATE TABLE "saved_view_shares" (
	"view_id" varchar(50) NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"permission" varchar(10) DEFAULT 'read' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "saved_view_shares_view_id_user_id_pk" PRIMARY KEY("view_id","user_id"),
	CONSTRAINT "saved_view_shares_permission_check" CHECK ("saved_view_shares"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE TABLE "saved_views" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"owner_id" varchar(50) NOT NULL,
	"kind" varchar(20) NOT NULL,
	"scope_key" varchar(150) NOT NULL,
	"name" varchar(255) NOT NULL,
	"config" jsonb NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "saved_views_kind_check" CHECK ("saved_views"."kind" IN ('table', 'dashboard', 'report'))
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"full_name" varchar(255),
	"email" varchar(255),
	"language" varchar(10) DEFAULT 'auto' NOT NULL,
	"daily_goal" numeric(4, 2) DEFAULT '8.00',
	"start_of_week" varchar(10) DEFAULT 'Monday',
	"compact_view" boolean DEFAULT false,
	"treat_saturday_as_holiday" boolean DEFAULT true,
	"ril_weekday_transfer_defaults" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"default_table_rows_per_page" integer,
	CONSTRAINT "settings_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "settings_language_check" CHECK ("settings"."language" IN ('en', 'it', 'auto')),
	CONSTRAINT "settings_start_of_week_check" CHECK ("settings"."start_of_week" IN ('Monday', 'Sunday')),
	CONSTRAINT "settings_ril_weekday_transfer_defaults_object_check" CHECK (jsonb_typeof("settings"."ril_weekday_transfer_defaults") = 'object'),
	CONSTRAINT "settings_default_table_rows_per_page_check" CHECK ("settings"."default_table_rows_per_page" IN (5, 10, 20, 50))
);
--> statement-breakpoint
CREATE TABLE "siem_config" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"host" varchar(255) DEFAULT '' NOT NULL,
	"port" integer DEFAULT 6514 NOT NULL,
	"protocol" varchar(8) DEFAULT 'tls' NOT NULL,
	"tcp_framing" varchar(20) DEFAULT 'newline' NOT NULL,
	"source_identifier" varchar(255) DEFAULT 'praetor' NOT NULL,
	"facility" integer DEFAULT 16 NOT NULL,
	"runtime_level" varchar(8) DEFAULT 'info' NOT NULL,
	"include_runtime" boolean DEFAULT true NOT NULL,
	"include_audit" boolean DEFAULT true NOT NULL,
	"ca_pem" text DEFAULT '' NOT NULL,
	"server_name" varchar(255) DEFAULT '' NOT NULL,
	"client_cert_pem" text DEFAULT '' NOT NULL,
	"client_key" text DEFAULT '' NOT NULL,
	"retention_days" integer DEFAULT 30 NOT NULL,
	"max_events" integer DEFAULT 1000000 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"tested_revision" integer,
	"last_test_at" timestamp,
	"last_test_success" boolean,
	"last_delivery_at" timestamp,
	"last_error_at" timestamp,
	"last_error" text,
	"dropped_retention" integer DEFAULT 0 NOT NULL,
	"dropped_capacity" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "siem_config_id_check" CHECK ("siem_config"."id" = 1),
	CONSTRAINT "siem_config_port_check" CHECK ("siem_config"."port" BETWEEN 1 AND 65535),
	CONSTRAINT "siem_config_protocol_check" CHECK ("siem_config"."protocol" IN ('udp', 'tcp', 'tls')),
	CONSTRAINT "siem_config_tcp_framing_check" CHECK ("siem_config"."tcp_framing" IN ('newline', 'octet-counting')),
	CONSTRAINT "siem_config_facility_check" CHECK ("siem_config"."facility" BETWEEN 0 AND 23),
	CONSTRAINT "siem_config_runtime_level_check" CHECK ("siem_config"."runtime_level" IN ('trace', 'debug', 'info', 'warn', 'error', 'fatal')),
	CONSTRAINT "siem_config_retention_days_check" CHECK ("siem_config"."retention_days" BETWEEN 1 AND 30),
	CONSTRAINT "siem_config_max_events_check" CHECK ("siem_config"."max_events" BETWEEN 10000 AND 1000000)
);
--> statement-breakpoint
CREATE TABLE "siem_outbox" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"claim_token" varchar(100),
	"claimed_at" timestamp,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "supplier_invoice_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"invoice_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"description" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(5, 2) DEFAULT '0',
	"legacy_discount_rounding" boolean DEFAULT true NOT NULL,
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_supplier_invoice_items_duration_months" CHECK ("supplier_invoice_items"."duration_months" >= 1),
	CONSTRAINT "chk_supplier_invoice_items_duration_unit" CHECK ("supplier_invoice_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_supplier_invoice_items_pricing_semantics_version" CHECK ("supplier_invoice_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "supplier_invoices" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"linked_sale_id" varchar(100),
	"supplier_id" varchar(50) NOT NULL,
	"supplier_name" varchar(255) NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"subtotal" numeric(12, 2) DEFAULT '0' NOT NULL,
	"total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"amount_paid" numeric(12, 2) DEFAULT '0' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "supplier_invoices_status_check" CHECK ("supplier_invoices"."status" IN ('draft', 'sent', 'paid', 'overdue', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "supplier_order_versions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"order_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" varchar(20) DEFAULT 'update' NOT NULL,
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_supplier_order_versions_reason" CHECK ("supplier_order_versions"."reason" IN ('update', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "supplier_quote_attachments" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"stored_name" varchar(255) NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"file_size" integer NOT NULL,
	"uploaded_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "supplier_quote_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"product_name" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_price" numeric(19, 6) DEFAULT '0' NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"unit_type" varchar(10) DEFAULT 'hours',
	"list_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_supplier_quote_items_unit_type" CHECK ("supplier_quote_items"."unit_type" IN ('hours', 'days', 'unit')),
	CONSTRAINT "chk_supplier_quote_items_discount_percent" CHECK ("supplier_quote_items"."discount_percent" >= 0 AND "supplier_quote_items"."discount_percent" <= 100),
	CONSTRAINT "chk_supplier_quote_items_duration_months" CHECK ("supplier_quote_items"."duration_months" >= 1),
	CONSTRAINT "chk_supplier_quote_items_duration_unit" CHECK ("supplier_quote_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_supplier_quote_items_pricing_semantics_version" CHECK ("supplier_quote_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "supplier_quotes" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"description" text,
	"supplier_id" varchar(50) NOT NULL,
	"supplier_name" varchar(255) NOT NULL,
	"client_id" varchar(50),
	"client_name" varchar(255),
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"expiration_date" date NOT NULL,
	"communication_channel_id" varchar(50) NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"revision_number" integer DEFAULT 0 NOT NULL,
	"revision_code" varchar(50),
	CONSTRAINT "supplier_quotes_status_check" CHECK ("supplier_quotes"."status" IN ('draft', 'sent', 'offer', 'accepted', 'denied')),
	CONSTRAINT "chk_supplier_quotes_revision" CHECK (("supplier_quotes"."revision_number" = 0 AND "supplier_quotes"."revision_code" IS NULL) OR ("supplier_quotes"."revision_number" > 0 AND "supplier_quotes"."revision_code" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "supplier_quote_versions" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"quote_id" varchar(100) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" varchar(20) DEFAULT 'update' NOT NULL,
	"created_by_user_id" varchar(50),
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "chk_supplier_quote_versions_reason" CHECK ("supplier_quote_versions"."reason" IN ('update', 'restore'))
);
--> statement-breakpoint
CREATE TABLE "supplier_sale_items" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"sale_id" varchar(100) NOT NULL,
	"product_id" varchar(50),
	"product_name" varchar(255) NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_type" varchar(10) DEFAULT 'hours' NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(5, 2) DEFAULT '0',
	"legacy_discount_rounding" boolean DEFAULT true NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"duration_months" integer DEFAULT 1 NOT NULL,
	"duration_unit" text DEFAULT 'months' NOT NULL,
	"pricing_semantics_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_supplier_sale_items_unit_type" CHECK ("supplier_sale_items"."unit_type" IN ('hours', 'days', 'unit')),
	CONSTRAINT "chk_supplier_sale_items_duration_months" CHECK ("supplier_sale_items"."duration_months" >= 1),
	CONSTRAINT "chk_supplier_sale_items_duration_unit" CHECK ("supplier_sale_items"."duration_unit" IN ('months', 'years', 'na')),
	CONSTRAINT "chk_supplier_sale_items_pricing_semantics_version" CHECK ("supplier_sale_items"."pricing_semantics_version" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "supplier_sales" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"linked_quote_id" varchar(100),
	"supplier_id" varchar(50) NOT NULL,
	"supplier_name" varchar(255) NOT NULL,
	"payment_terms" varchar(20) DEFAULT 'immediate' NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(10) DEFAULT 'percentage' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "supplier_sales_status_check" CHECK ("supplier_sales"."status" IN ('draft', 'sent')),
	CONSTRAINT "chk_supplier_sales_discount_type" CHECK ("supplier_sales"."discount_type" IN ('percentage', 'currency'))
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"is_disabled" boolean DEFAULT false,
	"supplier_code" varchar(50),
	"contact_name" varchar(255),
	"email" varchar(255),
	"phone" varchar(50),
	"contacts" jsonb DEFAULT '[]'::jsonb,
	"address" text,
	"vat_number" varchar(50),
	"tax_code" varchar(50),
	"payment_terms" text,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"project_id" varchar(50) NOT NULL,
	"description" text,
	"is_recurring" boolean DEFAULT false,
	"recurrence_pattern" varchar(50),
	"recurrence_start" date,
	"recurrence_end" date,
	"recurrence_duration" numeric(10, 2) DEFAULT '0',
	"expected_effort" numeric(10, 2) DEFAULT '0',
	"revenue" numeric(15, 2) DEFAULT '0',
	"duration" numeric(10, 2) DEFAULT '1' NOT NULL,
	"notes" text,
	"is_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"billing_type" varchar(30) DEFAULT 'time_and_materials' NOT NULL,
	"billing_frequency" varchar(20) DEFAULT 'monthly' NOT NULL,
	"monthly_effort" numeric(10, 2) DEFAULT '0',
	CONSTRAINT "tasks_billing_type_check" CHECK ("tasks"."billing_type" IN ('retainer', 'time_and_materials')),
	CONSTRAINT "tasks_billing_frequency_check" CHECK ("tasks"."billing_frequency" IN ('monthly', 'one_time')),
	CONSTRAINT "tasks_recurrence_duration_max_check" CHECK ("tasks"."recurrence_duration" IS NULL OR ("tasks"."recurrence_duration" >= 0 AND "tasks"."recurrence_duration" <= 24)),
	CONSTRAINT "tasks_duration_non_negative_check" CHECK ("tasks"."duration" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_tasks" (
	"user_id" varchar(50) NOT NULL,
	"task_id" varchar(50) NOT NULL,
	"assignment_source" varchar(20) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "user_tasks_user_id_task_id_pk" PRIMARY KEY("user_id","task_id"),
	CONSTRAINT "user_tasks_assignment_source_check" CHECK ("user_tasks"."assignment_source" IN ('manual', 'top_manager_auto', 'project_cascade'))
);
--> statement-breakpoint
CREATE TABLE "time_entries" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"date" date NOT NULL,
	"client_id" varchar(50) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"project_id" varchar(50) NOT NULL,
	"project_name" varchar(255) NOT NULL,
	"task" varchar(255) NOT NULL,
	"task_id" varchar(50),
	"notes" text,
	"duration" numeric(10, 2) DEFAULT '0' NOT NULL,
	"hourly_cost" numeric(10, 2) DEFAULT '0',
	"is_placeholder" boolean DEFAULT false,
	"location" varchar(20) DEFAULT 'remote',
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "time_entries_location_check" CHECK ("time_entries"."location" IN ('remote', 'office', 'customer_premise', 'transfer')),
	CONSTRAINT "time_entries_duration_max_check" CHECK ("time_entries"."duration" >= 0 AND "time_entries"."duration" <= 24)
);
--> statement-breakpoint
CREATE TABLE "user_hourly_cost_periods" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"effective_from" date,
	"cost_per_hour" numeric(10, 2) NOT NULL,
	CONSTRAINT "user_hourly_cost_periods_cost_non_negative" CHECK ("user_hourly_cost_periods"."cost_per_hour" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" varchar(50) NOT NULL,
	"role_id" varchar(50) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"first_name" varchar(255),
	"last_name" varchar(255),
	"username" varchar(100) NOT NULL,
	"role" varchar(50) NOT NULL,
	"avatar_initials" varchar(5) NOT NULL,
	"cost_per_hour" numeric(10, 2) DEFAULT '0',
	"is_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	"first_login_at" timestamp,
	"employee_type" varchar(20) DEFAULT 'app_user',
	"phone" varchar(50),
	"job_title" varchar(150),
	"department" varchar(150),
	"employee_code" varchar(50),
	"hire_date" date,
	"termination_date" date,
	"contract_type" varchar(30),
	"employment_status" varchar(30),
	"work_location" varchar(30),
	"emergency_contact_name" varchar(255),
	"emergency_contact_phone" varchar(50),
	"address" text,
	"notes" text,
	"responsible_user_id" varchar(50),
	"auth_method" varchar(20) DEFAULT 'local' NOT NULL,
	"auth_provider_id" varchar(64),
	"auth_subject" text,
	"auth_issuer" text,
	"token_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_employee_type_check" CHECK ("users"."employee_type" IN ('app_user', 'internal', 'external')),
	CONSTRAINT "users_auth_method_check" CHECK ("users"."auth_method" IN ('local', 'oidc', 'saml')),
	CONSTRAINT "users_contract_type_check" CHECK ("users"."contract_type" IS NULL OR "users"."contract_type" IN ('permanent', 'fixed_term', 'contractor', 'internship', 'consultant', 'other')),
	CONSTRAINT "users_employment_status_check" CHECK ("users"."employment_status" IS NULL OR "users"."employment_status" IN ('active', 'onboarding', 'on_leave', 'terminated')),
	CONSTRAINT "users_work_location_check" CHECK ("users"."work_location" IS NULL OR "users"."work_location" IN ('office', 'remote', 'hybrid', 'customer_site', 'other')),
	CONSTRAINT "users_hr_date_range_check" CHECK ("users"."hire_date" IS NULL OR "users"."termination_date" IS NULL OR "users"."hire_date" <= "users"."termination_date"),
	CONSTRAINT "users_responsible_not_self_check" CHECK ("users"."responsible_user_id" IS NULL OR "users"."responsible_user_id" <> "users"."id"),
	CONSTRAINT "users_sso_binding_check" CHECK ((
      "users"."auth_method" = 'local' AND "users"."auth_provider_id" IS NULL AND "users"."auth_subject" IS NULL AND "users"."auth_issuer" IS NULL
    ) OR (
      "users"."auth_method" IN ('oidc', 'saml') AND "users"."auth_provider_id" IS NOT NULL AND "users"."auth_subject" IS NOT NULL AND "users"."auth_issuer" IS NOT NULL
    ))
);
--> statement-breakpoint
CREATE TABLE "user_work_units" (
	"user_id" varchar(50) NOT NULL,
	"work_unit_id" varchar(50) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "user_work_units_user_id_work_unit_id_pk" PRIMARY KEY("user_id","work_unit_id")
);
--> statement-breakpoint
CREATE TABLE "webhooks" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text DEFAULT '',
	"url" varchar(2000) NOT NULL,
	"http_method" varchar(10) DEFAULT 'POST' NOT NULL,
	"auth_type" varchar(20) DEFAULT 'none' NOT NULL,
	"auth_username" varchar(255) DEFAULT '',
	"auth_header_name" varchar(255) DEFAULT '',
	"auth_secret" text DEFAULT '',
	"custom_headers" jsonb DEFAULT '[]'::jsonb,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "webhooks_http_method_check" CHECK ("webhooks"."http_method" IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
	CONSTRAINT "webhooks_auth_type_check" CHECK ("webhooks"."auth_type" IN ('none', 'basic', 'bearer', 'api_key'))
);
--> statement-breakpoint
CREATE TABLE "work_unit_managers" (
	"work_unit_id" varchar(50) NOT NULL,
	"user_id" varchar(50) NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT "work_unit_managers_work_unit_id_user_id_pk" PRIMARY KEY("work_unit_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "work_units" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"is_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_account" ADD CONSTRAINT "auth_account_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sso_provider" ADD CONSTRAINT "auth_sso_provider_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_user" ADD CONSTRAINT "auth_user_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_clients" ADD CONSTRAINT "user_clients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_clients" ADD CONSTRAINT "user_clients_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD CONSTRAINT "customer_offer_items_offer_id_customer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD CONSTRAINT "customer_offer_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_linked_quote_id_quotes_id_fk" FOREIGN KEY ("linked_quote_id") REFERENCES "public"."quotes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_linked_quote_candidate_id_quote_candidates_id_fk" FOREIGN KEY ("linked_quote_candidate_id") REFERENCES "public"."quote_candidates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "document_code_counters" ADD CONSTRAINT "document_code_counters_module_id_document_code_templates_module_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."document_code_templates"("module_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_asset_id_internal_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."internal_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_recipient_id_inventory_options_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_recipient_id_inventory_options_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assets" ADD CONSTRAINT "internal_assets_type_inventory_options_id_fk" FOREIGN KEY ("type") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_user_flags" ADD CONSTRAINT "inventory_user_flags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_user_flags" ADD CONSTRAINT "inventory_user_flags_flag_id_inventory_options_id_fk" FOREIGN KEY ("flag_id") REFERENCES "public"."inventory_options"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_linked_sale_id_sales_id_fk" FOREIGN KEY ("linked_sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tokens" ADD CONSTRAINT "mcp_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tokens" ADD CONSTRAINT "mcp_tokens_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_versions" ADD CONSTRAINT "offer_versions_offer_id_customer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "offer_versions" ADD CONSTRAINT "offer_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_order_id_sales_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "order_versions" ADD CONSTRAINT "order_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_notification_events" ADD CONSTRAINT "overtime_notification_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_notification_events" ADD CONSTRAINT "overtime_notification_events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_access_tokens" ADD CONSTRAINT "personal_access_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_product_subcategories" ADD CONSTRAINT "internal_product_subcategories_category_id_internal_product_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."internal_product_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rules" ADD CONSTRAINT "project_rules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rules" ADD CONSTRAINT "project_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_order_id_sales_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_offer_id_customer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "user_projects" ADD CONSTRAINT "user_projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_projects" ADD CONSTRAINT "user_projects_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_candidates" ADD CONSTRAINT "quote_candidates_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_candidates" ADD CONSTRAINT "quote_candidates_communication_channel_id_quote_communication_channels_id_fk" FOREIGN KEY ("communication_channel_id") REFERENCES "public"."quote_communication_channels"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_candidate_id_quote_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."quote_candidates"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_communication_channel_id_quote_communication_channels_id_fk" FOREIGN KEY ("communication_channel_id") REFERENCES "public"."quote_communication_channels"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_linked_supplier_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("linked_supplier_quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_versions" ADD CONSTRAINT "quote_versions_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_versions" ADD CONSTRAINT "quote_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_chat_messages" ADD CONSTRAINT "report_chat_messages_session_id_report_chat_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."report_chat_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_chat_sessions" ADD CONSTRAINT "report_chat_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resale_activities" ADD CONSTRAINT "resale_activities_resale_id_resales_id_fk" FOREIGN KEY ("resale_id") REFERENCES "public"."resales"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "resale_activities" ADD CONSTRAINT "resale_activities_category_id_resale_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."resale_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "resales" ADD CONSTRAINT "resales_client_order_id_sales_id_fk" FOREIGN KEY ("client_order_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "resales" ADD CONSTRAINT "resales_supplier_order_id_supplier_sales_id_fk" FOREIGN KEY ("supplier_order_id") REFERENCES "public"."supplier_sales"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "offer_revisions" ADD CONSTRAINT "offer_revisions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_revisions" ADD CONSTRAINT "offer_revisions_offer_id_customer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quote_revisions" ADD CONSTRAINT "quote_revisions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_revisions" ADD CONSTRAINT "quote_revisions_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_quote_revisions" ADD CONSTRAINT "supplier_quote_revisions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_revisions" ADD CONSTRAINT "supplier_quote_revisions_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ril_drafts" ADD CONSTRAINT "ril_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_linked_quote_id_quotes_id_fk" FOREIGN KEY ("linked_quote_id") REFERENCES "public"."quotes"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_linked_offer_id_customer_offers_id_fk" FOREIGN KEY ("linked_offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_view_shares" ADD CONSTRAINT "saved_view_shares_view_id_saved_views_id_fk" FOREIGN KEY ("view_id") REFERENCES "public"."saved_views"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_view_shares" ADD CONSTRAINT "saved_view_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoice_items" ADD CONSTRAINT "supplier_invoice_items_invoice_id_supplier_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."supplier_invoices"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_invoice_items" ADD CONSTRAINT "supplier_invoice_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_linked_sale_id_supplier_sales_id_fk" FOREIGN KEY ("linked_sale_id") REFERENCES "public"."supplier_sales"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_order_versions" ADD CONSTRAINT "supplier_order_versions_order_id_supplier_sales_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."supplier_sales"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_order_versions" ADD CONSTRAINT "supplier_order_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_attachments" ADD CONSTRAINT "supplier_quote_attachments_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_quote_attachments" ADD CONSTRAINT "supplier_quote_attachments_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_items" ADD CONSTRAINT "supplier_quote_items_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_quote_items" ADD CONSTRAINT "supplier_quote_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotes" ADD CONSTRAINT "supplier_quotes_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotes" ADD CONSTRAINT "supplier_quotes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotes" ADD CONSTRAINT "supplier_quotes_communication_channel_id_quote_communication_channels_id_fk" FOREIGN KEY ("communication_channel_id") REFERENCES "public"."quote_communication_channels"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_quote_versions" ADD CONSTRAINT "supplier_quote_versions_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_quote_versions" ADD CONSTRAINT "supplier_quote_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_sale_items" ADD CONSTRAINT "supplier_sale_items_sale_id_supplier_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."supplier_sales"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_sale_items" ADD CONSTRAINT "supplier_sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_sales" ADD CONSTRAINT "supplier_sales_linked_quote_id_supplier_quotes_id_fk" FOREIGN KEY ("linked_quote_id") REFERENCES "public"."supplier_quotes"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "supplier_sales" ADD CONSTRAINT "supplier_sales_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tasks" ADD CONSTRAINT "user_tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tasks" ADD CONSTRAINT "user_tasks_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_hourly_cost_periods" ADD CONSTRAINT "user_hourly_cost_periods_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_roles_id_fk" FOREIGN KEY ("role") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_responsible_user_id_users_id_fk" FOREIGN KEY ("responsible_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_work_units" ADD CONSTRAINT "user_work_units_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_work_units" ADD CONSTRAINT "user_work_units_work_unit_id_work_units_id_fk" FOREIGN KEY ("work_unit_id") REFERENCES "public"."work_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_unit_managers" ADD CONSTRAINT "work_unit_managers_work_unit_id_work_units_id_fk" FOREIGN KEY ("work_unit_id") REFERENCES "public"."work_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_unit_managers" ADD CONSTRAINT "work_unit_managers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_audit_logs_created_at" ON "audit_logs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_audit_logs_user_id" ON "audit_logs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "auth_account_user_idx" ON "auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_account_provider_identity_idx" ON "auth_account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "auth_session_user_idx" ON "auth_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_verification_identifier_idx" ON "auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_client_profile_options_category_value_unique" ON "client_profile_options" USING btree ("category",LOWER("value"));--> statement-breakpoint
CREATE INDEX "idx_client_profile_options_category_sort" ON "client_profile_options" USING btree ("category","sort_order","value");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_clients_fiscal_code_unique" ON "clients" USING btree (LOWER("fiscal_code")) WHERE "clients"."fiscal_code" IS NOT NULL AND "clients"."fiscal_code" <> '';--> statement-breakpoint
CREATE UNIQUE INDEX "idx_clients_vat_number_unique" ON "clients" USING btree (LOWER("vat_number")) WHERE "clients"."vat_number" IS NOT NULL AND "clients"."vat_number" <> '';--> statement-breakpoint
CREATE UNIQUE INDEX "idx_clients_tax_code_unique" ON "clients" USING btree (LOWER("tax_code")) WHERE "clients"."tax_code" IS NOT NULL AND "clients"."tax_code" <> '';--> statement-breakpoint
CREATE UNIQUE INDEX "idx_clients_client_code_unique" ON "clients" USING btree ("client_code") WHERE "clients"."client_code" IS NOT NULL AND "clients"."client_code" <> '';--> statement-breakpoint
CREATE UNIQUE INDEX "idx_clients_one_own_company" ON "clients" USING btree ("is_own_company") WHERE "clients"."is_own_company" = TRUE;--> statement-breakpoint
CREATE INDEX "idx_customer_offer_items_offer_id" ON "customer_offer_items" USING btree ("offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_customer_offers_linked_quote_id" ON "customer_offers" USING btree ("linked_quote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_customer_offers_linked_quote_candidate_id" ON "customer_offers" USING btree ("linked_quote_candidate_id") WHERE "customer_offers"."linked_quote_candidate_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_customer_offers_client_id" ON "customer_offers" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_customer_offers_status" ON "customer_offers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_customer_offers_created_at" ON "customer_offers" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_internal_assets_code" ON "internal_assets" USING btree (lower(trim("code")));--> statement-breakpoint
CREATE INDEX "idx_internal_assets_user" ON "internal_assets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_inventory_options_name" ON "inventory_options" USING btree ("kind",lower(trim("name")));--> statement-breakpoint
CREATE INDEX "idx_invoice_items_invoice_id" ON "invoice_items" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "idx_invoices_client_id" ON "invoices" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_invoices_status" ON "invoices" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_invoices_issue_date" ON "invoices" USING btree ("issue_date");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_mcp_tokens_token_hash_unique" ON "mcp_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "idx_mcp_tokens_user_id" ON "mcp_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_mcp_tokens_active_user" ON "mcp_tokens" USING btree ("user_id","revoked_at");--> statement-breakpoint
CREATE INDEX "idx_notifications_user_id" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_notifications_user_unread" ON "notifications" USING btree ("user_id","is_read") WHERE "notifications"."is_read" = false;--> statement-breakpoint
CREATE INDEX "idx_offer_versions_offer_id_created_at" ON "offer_versions" USING btree ("offer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_order_versions_order_id_created_at" ON "order_versions" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_overtime_notification_events_user_date" ON "overtime_notification_events" USING btree ("user_id","event_date");--> statement-breakpoint
CREATE INDEX "idx_internal_product_categories_type" ON "internal_product_categories" USING btree ("type");--> statement-breakpoint
CREATE UNIQUE INDEX "internal_product_categories_name_type_key" ON "internal_product_categories" USING btree (lower("name"),"type");--> statement-breakpoint
CREATE INDEX "idx_internal_product_subcategories_category_id" ON "internal_product_subcategories" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "internal_product_subcategories_category_id_name_key" ON "internal_product_subcategories" USING btree ("category_id","name");--> statement-breakpoint
CREATE INDEX "idx_products_name" ON "products" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_products_name_unique" ON "products" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_products_product_code_unique" ON "products" USING btree ("product_code");--> statement-breakpoint
CREATE INDEX "idx_products_supplier_id" ON "products" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "idx_products_type" ON "products" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_product_types_name" ON "product_types" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "product_types_name_unique" ON "product_types" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "idx_project_rules_project_id" ON "project_rules" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_project_rules_enabled" ON "project_rules" USING btree ("is_enabled");--> statement-breakpoint
CREATE INDEX "idx_project_rules_condition_met" ON "project_rules" USING btree ("condition_met");--> statement-breakpoint
CREATE INDEX "idx_project_rules_evaluation_mode" ON "project_rules" USING btree ("evaluation_mode");--> statement-breakpoint
CREATE INDEX "idx_projects_client_id" ON "projects" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_quote_communication_channels_name" ON "quote_communication_channels" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "quote_communication_channels_name_unique" ON "quote_communication_channels" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "idx_quote_candidates_quote_id_position" ON "quote_candidates" USING btree ("quote_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_quote_candidates_quote_name_unique" ON "quote_candidates" USING btree ("quote_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "idx_quote_candidates_one_selected" ON "quote_candidates" USING btree ("quote_id") WHERE "quote_candidates"."state" = 'selected';--> statement-breakpoint
CREATE INDEX "idx_quote_items_quote_id" ON "quote_items" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "idx_quote_items_candidate_id" ON "quote_items" USING btree ("candidate_id");--> statement-breakpoint
CREATE INDEX "idx_quote_items_quote_position" ON "quote_items" USING btree ("quote_id","position");--> statement-breakpoint
CREATE INDEX "idx_quote_items_supplier_quote_id" ON "quote_items" USING btree ("supplier_quote_id") WHERE "quote_items"."supplier_quote_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_quotes_client_id" ON "quotes" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_quotes_status" ON "quotes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_quotes_created_at" ON "quotes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_quotes_communication_channel_id" ON "quotes" USING btree ("communication_channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_quotes_linked_supplier_quote_id_unique" ON "quotes" USING btree ("linked_supplier_quote_id") WHERE "quotes"."linked_supplier_quote_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_quote_versions_quote_id_created_at" ON "quote_versions" USING btree ("quote_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_report_chat_messages_session_created" ON "report_chat_messages" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_report_chat_sessions_user_updated" ON "report_chat_sessions" USING btree ("user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_report_chat_sessions_user_archived" ON "report_chat_sessions" USING btree ("user_id","is_archived");--> statement-breakpoint
CREATE INDEX "idx_resale_activities_resale_id" ON "resale_activities" USING btree ("resale_id");--> statement-breakpoint
CREATE INDEX "idx_resale_activities_category_id" ON "resale_activities" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_resale_categories_name_unique" ON "resale_categories" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "idx_resales_client_order_id" ON "resales" USING btree ("client_order_id");--> statement-breakpoint
CREATE INDEX "idx_resales_supplier_order_id" ON "resales" USING btree ("supplier_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_resales_client_supplier_order_unique" ON "resales" USING btree ("client_order_id","supplier_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_offer_revisions_number" ON "offer_revisions" USING btree ("offer_id","revision_number");--> statement-breakpoint
CREATE INDEX "idx_offer_revisions_offer_created" ON "offer_revisions" USING btree ("offer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_quote_revisions_number" ON "quote_revisions" USING btree ("quote_id","revision_number");--> statement-breakpoint
CREATE INDEX "idx_quote_revisions_quote_created" ON "quote_revisions" USING btree ("quote_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_supplier_quote_revisions_number" ON "supplier_quote_revisions" USING btree ("quote_id","revision_number");--> statement-breakpoint
CREATE INDEX "idx_supplier_quote_revisions_quote_created" ON "supplier_quote_revisions" USING btree ("quote_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_sale_items_sale_id" ON "sale_items" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "idx_sale_items_supplier_sale_id" ON "sale_items" USING btree ("supplier_sale_id");--> statement-breakpoint
CREATE INDEX "idx_sales_client_id" ON "sales" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_sales_status" ON "sales" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_sales_linked_quote_id" ON "sales" USING btree ("linked_quote_id");--> statement-breakpoint
CREATE INDEX "idx_sales_linked_offer_id" ON "sales" USING btree ("linked_offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sales_linked_offer_id_unique" ON "sales" USING btree ("linked_offer_id") WHERE "sales"."linked_offer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_sales_created_at" ON "sales" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_saved_view_shares_user_id" ON "saved_view_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_saved_views_owner_kind_scope" ON "saved_views" USING btree ("owner_id","kind","scope_key");--> statement-breakpoint
CREATE INDEX "idx_saved_views_kind_scope" ON "saved_views" USING btree ("kind","scope_key");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_saved_views_report_owner_scope_name_unique" ON "saved_views" USING btree ("owner_id","kind","scope_key",lower("name")) WHERE "saved_views"."kind" = 'report';--> statement-breakpoint
CREATE INDEX "idx_siem_outbox_available" ON "siem_outbox" USING btree ("available_at","created_at");--> statement-breakpoint
CREATE INDEX "idx_siem_outbox_claimed_at" ON "siem_outbox" USING btree ("claimed_at");--> statement-breakpoint
CREATE INDEX "idx_siem_outbox_created_at" ON "siem_outbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_supplier_invoice_items_invoice_id" ON "supplier_invoice_items" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_invoices_supplier_id" ON "supplier_invoices" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_invoices_status" ON "supplier_invoices" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_supplier_invoices_issue_date" ON "supplier_invoices" USING btree ("issue_date");--> statement-breakpoint
CREATE INDEX "idx_supplier_invoices_linked_sale_id" ON "supplier_invoices" USING btree ("linked_sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_supplier_invoices_linked_sale_id_unique" ON "supplier_invoices" USING btree ("linked_sale_id") WHERE "supplier_invoices"."linked_sale_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_supplier_order_versions_order_id_created_at" ON "supplier_order_versions" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_supplier_quote_attachments_quote_id" ON "supplier_quote_attachments" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_quote_items_quote_id" ON "supplier_quote_items" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_quotes_supplier_id" ON "supplier_quotes" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_quotes_client_id" ON "supplier_quotes" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_quotes_status" ON "supplier_quotes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_supplier_quotes_created_at" ON "supplier_quotes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_supplier_quotes_communication_channel_id" ON "supplier_quotes" USING btree ("communication_channel_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_quote_versions_quote_id_created_at" ON "supplier_quote_versions" USING btree ("quote_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_supplier_sale_items_sale_id" ON "supplier_sale_items" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_sales_supplier_id" ON "supplier_sales" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_sales_status" ON "supplier_sales" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_supplier_sales_linked_quote_id" ON "supplier_sales" USING btree ("linked_quote_id");--> statement-breakpoint
CREATE INDEX "idx_suppliers_name" ON "suppliers" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_suppliers_supplier_code_unique" ON "suppliers" USING btree (LOWER("supplier_code")) WHERE "suppliers"."supplier_code" IS NOT NULL AND "suppliers"."supplier_code" <> '';--> statement-breakpoint
CREATE INDEX "idx_tasks_project_id" ON "tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_time_entries_user_id" ON "time_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_time_entries_date" ON "time_entries" USING btree ("date");--> statement-breakpoint
CREATE INDEX "idx_time_entries_client_id" ON "time_entries" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "idx_time_entries_project_id" ON "time_entries" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_time_entries_task_id" ON "time_entries" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "idx_time_entries_user_date_project_task" ON "time_entries" USING btree ("user_id","date","project_id","task");--> statement-breakpoint
CREATE INDEX "idx_time_entries_created_at_id" ON "time_entries" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_time_entries_user_id_created_at_id" ON "time_entries" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_user_hourly_cost_periods_user_from_unique" ON "user_hourly_cost_periods" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_user_hourly_cost_periods_baseline_unique" ON "user_hourly_cost_periods" USING btree ("user_id") WHERE "user_hourly_cost_periods"."effective_from" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_user_hourly_cost_periods_lookup" ON "user_hourly_cost_periods" USING btree ("user_id","effective_from" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_users_username_lower_unique" ON "users" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "idx_users_employee_code_unique" ON "users" USING btree ("employee_code");--> statement-breakpoint
CREATE INDEX "idx_users_responsible_user_id" ON "users" USING btree ("responsible_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_users_sso_identity" ON "users" USING btree ("auth_provider_id","auth_issuer","auth_subject");--> statement-breakpoint
CREATE INDEX "idx_webhooks_created_at" ON "webhooks" USING btree ("created_at");
--> statement-breakpoint
-- Reference rows for a clean installation, derived from the upstream initialized schema.
INSERT INTO "client_profile_options" ("id", "value", "category", "sort_order") VALUES
  ('cpo-employees-251-1000', '251..1000', 'numberOfEmployees', 3),
  ('cpo-employees-50-250', '50..250', 'numberOfEmployees', 2),
  ('cpo-employees-over1000', '> 1000', 'numberOfEmployees', 4),
  ('cpo-employees-under50', '< 50', 'numberOfEmployees', 1),
  ('cpo-office-1', '1', 'officeCountRange', 1),
  ('cpo-office-2-5', '2...5', 'officeCountRange', 2),
  ('cpo-office-6-10', '6...10', 'officeCountRange', 3),
  ('cpo-office-over10', '>10', 'officeCountRange', 4),
  ('cpo-revenue-11-50', '11..50', 'revenue', 2),
  ('cpo-revenue-51-1000', '51..1000', 'revenue', 3),
  ('cpo-revenue-over1000', '> 1000', 'revenue', 4),
  ('cpo-revenue-under10', '< 10', 'revenue', 1),
  ('cpo-sector-altro', 'ALTRO', 'sector', 11),
  ('cpo-sector-energy', 'ENERGY', 'sector', 4),
  ('cpo-sector-finance', 'FINANCE', 'sector', 1),
  ('cpo-sector-gdo', 'GDO', 'sector', 6),
  ('cpo-sector-health', 'HEALTH', 'sector', 7),
  ('cpo-sector-industry', 'INDUSTRY', 'sector', 8),
  ('cpo-sector-pa', 'PA', 'sector', 9),
  ('cpo-sector-services', 'SERVICES', 'sector', 5),
  ('cpo-sector-telco', 'TELCO', 'sector', 2),
  ('cpo-sector-trasporti', 'TRASPORTI', 'sector', 10),
  ('cpo-sector-utilities', 'UTILITIES', 'sector', 3);
--> statement-breakpoint
INSERT INTO "clients" ("id", "name", "type", "email", "phone", "sector", "address", "revenue", "website", "contacts", "tax_code", "ateco_code", "vat_number", "address_cap", "client_code", "description", "fiscal_code", "is_disabled", "address_line", "contact_name", "address_state", "is_own_company", "address_country", "address_province", "office_count_range", "number_of_employees", "address_civic_number") VALUES
  ('praetor-own-company', 'PRAETOR', 'company', NULL, NULL, NULL, NULL, NULL, NULL, '[]', NULL, NULL, NULL, NULL, NULL, 'Company identified by Praetor for internal projects.', NULL, false, NULL, NULL, NULL, true, NULL, NULL, NULL, NULL, NULL);
--> statement-breakpoint
INSERT INTO "document_code_templates" ("prefix", "template", "module_id", "sequence_padding") VALUES
  ('FORN', '{PREFIX}_{YY}_{SEQ}', 'supplier_quote', 4),
  ('INV', '{PREFIX}_{YY}_{SEQ}', 'client_invoice', 4),
  ('OFF', '{PREFIX}_{YY}_{SEQ}', 'client_offer', 4),
  ('ORD', '{PREFIX}_{YY}_{SEQ}', 'client_order', 4),
  ('PREV', '{PREFIX}_{YY}_{SEQ}', 'client_quote', 4),
  ('SINV', '{PREFIX}_{YY}_{SEQ}', 'supplier_invoice', 4),
  ('SORD', '{PREFIX}_{YY}_{SEQ}', 'supplier_order', 4);
--> statement-breakpoint
INSERT INTO "email_config" ("id", "enabled", "from_name", "smtp_host", "smtp_port", "smtp_user", "from_email", "smtp_password", "smtp_encryption", "smtp_reject_unauthorized") VALUES
  (1, false, 'Praetor', '', 587, '', '', '', 'tls', true);
--> statement-breakpoint
INSERT INTO "general_settings" ("id", "currency", "ai_provider", "daily_limit", "local_api_key", "start_of_week", "gemini_api_key", "local_base_url", "local_model_id", "openai_api_key", "gemini_model_id", "openai_model_id", "default_location", "ril_company_name", "ril_note_options", "anthropic_api_key", "anthropic_model_id", "openrouter_api_key", "enable_ai_reporting", "openrouter_model_id", "ril_transfer_options", "ril_default_exit_time", "ril_default_start_time", "allow_weekend_selection", "ril_lunch_break_minutes", "treat_saturday_as_holiday", "session_idle_timeout_minutes") VALUES
  (1, '€', 'gemini', 8, NULL, 'Monday', NULL, NULL, NULL, NULL, NULL, NULL, 'remote', '', '[{"label":"Ferie","value":"P"},{"label":"Permesso","value":"P2"},{"label":"Malattia","value":"M"},{"label":"Festivita","value":"F"}]', NULL, NULL, NULL, false, NULL, '["In sede","Telelavoro"]', '18:00', '09:00', true, 60, true, 30);
--> statement-breakpoint
INSERT INTO "internal_product_categories" ("id", "name", "type", "cost_unit") VALUES
  ('ipc-consulting-governance', 'Governance', 'consulting', 'hours'),
  ('ipc-consulting-specialistic', 'Specialistic', 'consulting', 'hours'),
  ('ipc-consulting-technical', 'Technical', 'consulting', 'hours'),
  ('ipc-service-maintenance', 'Maintenance', 'service', 'hours'),
  ('ipc-service-monitoring', 'Monitoring', 'service', 'hours'),
  ('ipc-service-reports', 'Reports', 'service', 'hours'),
  ('ipc-supply-hardware', 'Hardware', 'supply', 'unit'),
  ('ipc-supply-license', 'License', 'supply', 'unit'),
  ('ipc-supply-subscription', 'Subscription', 'supply', 'unit');
--> statement-breakpoint
INSERT INTO "product_types" ("id", "name", "cost_unit") VALUES
  ('pt-consulting', 'consulting', 'hours'),
  ('pt-service', 'service', 'hours'),
  ('pt-supply', 'supply', 'unit');
--> statement-breakpoint
INSERT INTO "quote_communication_channels" ("id", "icon", "name", "is_default") VALUES
  ('qcc_email', 'envelope', 'Email', true),
  ('qcc_telefono', 'phone', 'Telefono', true),
  ('qcc_whatsapp', 'whatsapp', 'WhatsApp', true);
--> statement-breakpoint
INSERT INTO "resale_categories" ("id", "name") VALUES
  ('rvc-hardware', 'Hardware'),
  ('rvc-licenza', 'Licenza'),
  ('rvc-sottoscrizione', 'Sottoscrizione');
--> statement-breakpoint
INSERT INTO "revision_code_template" ("id", "prefix", "template", "sequence_padding") VALUES
  ('default', 'REV', '{PREFIX}{SEQ}', 1);
--> statement-breakpoint
INSERT INTO "roles" ("id", "name", "is_admin", "is_system") VALUES
  ('admin', 'Admin', true, true),
  ('manager', 'Manager', false, true),
  ('top_manager', 'Top Manager', false, true),
  ('user', 'User', false, true);
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") VALUES
  ('manager', 'accounting.clients_invoices.create'),
  ('manager', 'accounting.clients_invoices.delete'),
  ('manager', 'accounting.clients_invoices.update'),
  ('manager', 'accounting.clients_invoices.view'),
  ('manager', 'accounting.clients_orders.create'),
  ('manager', 'accounting.clients_orders.delete'),
  ('manager', 'accounting.clients_orders.update'),
  ('manager', 'accounting.clients_orders.view'),
  ('manager', 'accounting.supplier_invoices.create'),
  ('manager', 'accounting.supplier_invoices.delete'),
  ('manager', 'accounting.supplier_invoices.update'),
  ('manager', 'accounting.supplier_invoices.view'),
  ('manager', 'accounting.supplier_orders.create'),
  ('manager', 'accounting.supplier_orders.delete'),
  ('manager', 'accounting.supplier_orders.update'),
  ('manager', 'accounting.supplier_orders.view'),
  ('manager', 'catalog.internal_listing.create'),
  ('manager', 'catalog.internal_listing.delete'),
  ('manager', 'catalog.internal_listing.update'),
  ('manager', 'catalog.internal_listing.view'),
  ('manager', 'crm.clients.create'),
  ('manager', 'crm.clients.delete'),
  ('manager', 'crm.clients.update'),
  ('manager', 'crm.clients.view'),
  ('manager', 'crm.suppliers.create'),
  ('manager', 'crm.suppliers.delete'),
  ('manager', 'crm.suppliers.update'),
  ('manager', 'crm.suppliers.view'),
  ('manager', 'crm.suppliers_all.view'),
  ('manager', 'docs.api.view'),
  ('manager', 'docs.frontend.view'),
  ('manager', 'hr.costs_all.view'),
  ('manager', 'hr.employee_assignments.update'),
  ('manager', 'hr.external.create'),
  ('manager', 'hr.external.delete'),
  ('manager', 'hr.external.update'),
  ('manager', 'hr.external.view'),
  ('manager', 'hr.internal.update'),
  ('manager', 'hr.internal.view'),
  ('manager', 'notifications.delete'),
  ('manager', 'notifications.update'),
  ('manager', 'notifications.view'),
  ('manager', 'projects.assignments.update'),
  ('manager', 'projects.assignments.view'),
  ('manager', 'projects.manage.create'),
  ('manager', 'projects.manage.delete'),
  ('manager', 'projects.manage.update'),
  ('manager', 'projects.manage.view'),
  ('manager', 'projects.tasks.create'),
  ('manager', 'projects.tasks.delete'),
  ('manager', 'projects.tasks.update'),
  ('manager', 'projects.tasks.view'),
  ('manager', 'reports.ai_reporting.create'),
  ('manager', 'reports.ai_reporting.view'),
  ('manager', 'sales.client_offers.create'),
  ('manager', 'sales.client_offers.delete'),
  ('manager', 'sales.client_offers.update'),
  ('manager', 'sales.client_offers.view'),
  ('manager', 'sales.client_quotes.create'),
  ('manager', 'sales.client_quotes.delete'),
  ('manager', 'sales.client_quotes.update'),
  ('manager', 'sales.client_quotes.view'),
  ('manager', 'sales.supplier_quotes.create'),
  ('manager', 'sales.supplier_quotes.delete'),
  ('manager', 'sales.supplier_quotes.update'),
  ('manager', 'sales.supplier_quotes.view'),
  ('manager', 'settings.update'),
  ('manager', 'settings.view'),
  ('manager', 'suppliers.quotes.create'),
  ('manager', 'suppliers.quotes.delete'),
  ('manager', 'suppliers.quotes.update'),
  ('manager', 'suppliers.quotes.view'),
  ('manager', 'timesheets.recurring.create'),
  ('manager', 'timesheets.recurring.delete'),
  ('manager', 'timesheets.recurring.update'),
  ('manager', 'timesheets.recurring.view'),
  ('manager', 'timesheets.tracker.create'),
  ('manager', 'timesheets.tracker.delete'),
  ('manager', 'timesheets.tracker.update'),
  ('manager', 'timesheets.tracker.view'),
  ('manager', 'crm.suppliers_all.delete'),
  ('manager', 'crm.suppliers_all.update'),
  ('manager', 'hr.costs.update'),
  ('manager', 'hr.costs.view'),
  ('manager', 'projects.details.view'),
  ('manager', 'projects.resales.create'),
  ('manager', 'projects.resales.delete'),
  ('manager', 'projects.resales.update'),
  ('manager', 'projects.resales.view'),
  ('manager', 'projects.rules.create'),
  ('manager', 'projects.rules.delete'),
  ('manager', 'projects.rules.update'),
  ('manager', 'projects.rules.view'),
  ('manager', 'reports.cost.view'),
  ('manager', 'reports.time_report.view'),
  ('manager', 'reports.time_report_all.view'),
  ('manager', 'timesheets.expired_projects.create'),
  ('manager', 'timesheets.ril.view'),
  ('top_manager', 'accounting.clients_invoices.create'),
  ('top_manager', 'accounting.clients_invoices.delete'),
  ('top_manager', 'accounting.clients_invoices.update'),
  ('top_manager', 'accounting.clients_invoices.view'),
  ('top_manager', 'accounting.clients_orders.create'),
  ('top_manager', 'accounting.clients_orders.delete'),
  ('top_manager', 'accounting.clients_orders.update'),
  ('top_manager', 'accounting.clients_orders.view'),
  ('top_manager', 'accounting.supplier_invoices.create'),
  ('top_manager', 'accounting.supplier_invoices.delete'),
  ('top_manager', 'accounting.supplier_invoices.update'),
  ('top_manager', 'accounting.supplier_invoices.view'),
  ('top_manager', 'accounting.supplier_orders.create'),
  ('top_manager', 'accounting.supplier_orders.delete'),
  ('top_manager', 'accounting.supplier_orders.update'),
  ('top_manager', 'accounting.supplier_orders.view'),
  ('top_manager', 'catalog.internal_listing.create'),
  ('top_manager', 'catalog.internal_listing.delete'),
  ('top_manager', 'catalog.internal_listing.update'),
  ('top_manager', 'catalog.internal_listing.view'),
  ('top_manager', 'crm.clients.create'),
  ('top_manager', 'crm.clients.delete'),
  ('top_manager', 'crm.clients.update'),
  ('top_manager', 'crm.clients.view'),
  ('top_manager', 'crm.clients_all.view'),
  ('top_manager', 'crm.suppliers.create'),
  ('top_manager', 'crm.suppliers.delete'),
  ('top_manager', 'crm.suppliers.update'),
  ('top_manager', 'crm.suppliers.view'),
  ('top_manager', 'crm.suppliers_all.view'),
  ('top_manager', 'docs.api.view'),
  ('top_manager', 'docs.frontend.view'),
  ('top_manager', 'hr.costs_all.update'),
  ('top_manager', 'hr.costs_all.view'),
  ('top_manager', 'hr.employee_assignments.update'),
  ('top_manager', 'hr.external.create'),
  ('top_manager', 'hr.external.delete'),
  ('top_manager', 'hr.external.update'),
  ('top_manager', 'hr.external.view'),
  ('top_manager', 'hr.internal.update'),
  ('top_manager', 'hr.internal.view'),
  ('top_manager', 'hr.work_units.create'),
  ('top_manager', 'hr.work_units.delete'),
  ('top_manager', 'hr.work_units.update'),
  ('top_manager', 'hr.work_units.view'),
  ('top_manager', 'hr.work_units_all.view'),
  ('top_manager', 'notifications.delete'),
  ('top_manager', 'notifications.update'),
  ('top_manager', 'notifications.view'),
  ('top_manager', 'projects.assignments.update'),
  ('top_manager', 'projects.assignments.view'),
  ('top_manager', 'projects.manage.create'),
  ('top_manager', 'projects.manage.delete'),
  ('top_manager', 'projects.manage.update'),
  ('top_manager', 'projects.manage.view'),
  ('top_manager', 'projects.manage_all.view'),
  ('top_manager', 'projects.tasks.create'),
  ('top_manager', 'projects.tasks.delete'),
  ('top_manager', 'projects.tasks.update'),
  ('top_manager', 'projects.tasks.view'),
  ('top_manager', 'projects.tasks_all.view'),
  ('top_manager', 'reports.ai_reporting.create'),
  ('top_manager', 'reports.ai_reporting.view'),
  ('top_manager', 'sales.client_offers.create'),
  ('top_manager', 'sales.client_offers.delete'),
  ('top_manager', 'sales.client_offers.update'),
  ('top_manager', 'sales.client_offers.view'),
  ('top_manager', 'sales.client_quotes.create'),
  ('top_manager', 'sales.client_quotes.delete'),
  ('top_manager', 'sales.client_quotes.update'),
  ('top_manager', 'sales.client_quotes.view'),
  ('top_manager', 'sales.supplier_quotes.create'),
  ('top_manager', 'sales.supplier_quotes.delete'),
  ('top_manager', 'sales.supplier_quotes.update'),
  ('top_manager', 'sales.supplier_quotes.view'),
  ('top_manager', 'settings.update'),
  ('top_manager', 'settings.view'),
  ('top_manager', 'suppliers.quotes.create'),
  ('top_manager', 'suppliers.quotes.delete'),
  ('top_manager', 'suppliers.quotes.update'),
  ('top_manager', 'suppliers.quotes.view'),
  ('top_manager', 'timesheets.recurring.create'),
  ('top_manager', 'timesheets.recurring.delete'),
  ('top_manager', 'timesheets.recurring.update'),
  ('top_manager', 'timesheets.recurring.view'),
  ('top_manager', 'timesheets.tracker.create'),
  ('top_manager', 'timesheets.tracker.delete'),
  ('top_manager', 'timesheets.tracker.update'),
  ('top_manager', 'timesheets.tracker.view'),
  ('top_manager', 'timesheets.tracker_all.view'),
  ('top_manager', 'crm.suppliers_all.delete'),
  ('top_manager', 'crm.suppliers_all.update'),
  ('top_manager', 'hr.costs.update'),
  ('top_manager', 'hr.costs.view'),
  ('top_manager', 'hr.work_units_all.create'),
  ('top_manager', 'hr.work_units_all.delete'),
  ('top_manager', 'hr.work_units_all.update'),
  ('top_manager', 'projects.details.view'),
  ('top_manager', 'projects.resales.create'),
  ('top_manager', 'projects.resales.delete'),
  ('top_manager', 'projects.resales.update'),
  ('top_manager', 'projects.resales.view'),
  ('top_manager', 'projects.rules.create'),
  ('top_manager', 'projects.rules.delete'),
  ('top_manager', 'projects.rules.update'),
  ('top_manager', 'projects.rules.view'),
  ('top_manager', 'reports.cost.view'),
  ('top_manager', 'reports.time_report.view'),
  ('top_manager', 'reports.time_report_all.view'),
  ('top_manager', 'timesheets.expired_projects.create'),
  ('top_manager', 'timesheets.ril.view'),
  ('top_manager', 'timesheets.tracker_all.create'),
  ('top_manager', 'timesheets.tracker_all.delete'),
  ('top_manager', 'timesheets.tracker_all.update'),
  ('user', 'docs.api.view'),
  ('user', 'docs.frontend.view'),
  ('user', 'notifications.delete'),
  ('user', 'notifications.update'),
  ('user', 'notifications.view'),
  ('user', 'projects.manage.view'),
  ('user', 'projects.tasks.view'),
  ('user', 'settings.update'),
  ('user', 'settings.view'),
  ('user', 'timesheets.recurring.create'),
  ('user', 'timesheets.recurring.delete'),
  ('user', 'timesheets.recurring.update'),
  ('user', 'timesheets.recurring.view'),
  ('user', 'timesheets.tracker.create'),
  ('user', 'timesheets.tracker.delete'),
  ('user', 'timesheets.tracker.update'),
  ('user', 'timesheets.tracker.view'),
  ('user', 'reports.time_report.view'),
  ('user', 'timesheets.ril.view');
--> statement-breakpoint
INSERT INTO "siem_config" ("id", "host", "port", "ca_pem", "enabled", "facility", "protocol", "revision", "client_key", "last_error", "max_events", "server_name", "tcp_framing", "last_test_at", "include_audit", "last_error_at", "runtime_level", "retention_days", "client_cert_pem", "include_runtime", "tested_revision", "dropped_capacity", "last_delivery_at", "dropped_retention", "last_test_success", "source_identifier") VALUES
  (1, '', 6514, '', false, 16, 'tls', 1, '', NULL, 1000000, '', 'newline', NULL, true, NULL, 'info', 30, '', true, NULL, 0, NULL, 0, NULL, 'praetor');
--> statement-breakpoint
CREATE FUNCTION public.ensure_legacy_customer_offer_candidate()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  resolved_candidate_id varchar(100);
BEGIN
  IF NEW."linked_quote_candidate_id" IS NULL THEN
    INSERT INTO "quote_candidates" (
      "id", "quote_id", "name", "position", "state", "payment_terms", "discount",
      "discount_type", "expiration_date", "communication_channel_id", "notes", "created_at", "updated_at"
    )
    SELECT
      'qc_legacy_' || md5(q."id" || ':' || COALESCE(q."created_at"::text, '')),
      q."id", 'Variante A', 0, 'active', q."payment_terms", q."discount",
      q."discount_type", q."expiration_date", q."communication_channel_id", q."notes",
      q."created_at", q."updated_at"
    FROM "quotes" q
    WHERE q."id" = NEW."linked_quote_id"
      AND NOT EXISTS (
        SELECT 1 FROM "quote_candidates" qc WHERE qc."quote_id" = NEW."linked_quote_id"
      )
    ON CONFLICT DO NOTHING;

    SELECT qc."id" INTO resolved_candidate_id
    FROM "quote_candidates" qc
    WHERE qc."quote_id" = NEW."linked_quote_id"
    ORDER BY
      CASE qc."state" WHEN 'selected' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
      qc."position",
      qc."id"
    LIMIT 1
    FOR UPDATE;

    IF resolved_candidate_id IS NULL THEN
      RAISE EXCEPTION 'No quote candidate available for legacy customer offer %', NEW."linked_quote_id";
    END IF;

    UPDATE "quote_candidates"
    SET "state" = 'discarded', "updated_at" = CURRENT_TIMESTAMP
    WHERE "quote_id" = NEW."linked_quote_id"
      AND "id" <> resolved_candidate_id;

    UPDATE "quote_candidates" qc
    SET
      "state" = 'selected',
      "payment_terms" = q."payment_terms",
      "discount" = q."discount",
      "discount_type" = q."discount_type",
      "expiration_date" = q."expiration_date",
      "communication_channel_id" = q."communication_channel_id",
      "notes" = q."notes",
      "updated_at" = q."updated_at"
    FROM "quotes" q
    WHERE qc."id" = resolved_candidate_id
      AND q."id" = NEW."linked_quote_id";

    NEW."linked_quote_candidate_id" := resolved_candidate_id;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER customer_offers_legacy_candidate_trigger BEFORE INSERT ON customer_offers FOR EACH ROW WHEN (new.linked_quote_candidate_id IS NULL) EXECUTE FUNCTION ensure_legacy_customer_offer_candidate();
--> statement-breakpoint
CREATE FUNCTION public.bump_project_rules_config_version()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW."config_version" := OLD."config_version" + 1;
  IF (
    OLD."field" IS DISTINCT FROM NEW."field"
    OR OLD."operator" IS DISTINCT FROM NEW."operator"
    OR OLD."value" IS DISTINCT FROM NEW."value"
    OR OLD."condition_logic" IS DISTINCT FROM NEW."condition_logic"
    OR OLD."conditions" IS DISTINCT FROM NEW."conditions"
    OR OLD."evaluation_mode" IS DISTINCT FROM NEW."evaluation_mode"
    OR OLD."schedule_config" IS DISTINCT FROM NEW."schedule_config"
    OR (OLD."is_enabled" = false AND NEW."is_enabled" = true)
  ) THEN
    NEW."condition_met" := false;
    NEW."last_triggered_at" := NULL;
    NEW."last_evaluated_period" := NULL;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER project_rules_config_version_trigger BEFORE UPDATE OF name, field, operator, value, condition_logic, conditions, action_type, action_config, evaluation_mode, schedule_config, is_enabled ON project_rules FOR EACH ROW EXECUTE FUNCTION bump_project_rules_config_version();
--> statement-breakpoint
CREATE FUNCTION public.ensure_legacy_quote_item_candidate()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  resolved_candidate_id varchar(100);
BEGIN
  IF NEW."candidate_id" IS NULL THEN
    INSERT INTO "quote_candidates" (
      "id", "quote_id", "name", "position", "state", "payment_terms", "discount",
      "discount_type", "expiration_date", "communication_channel_id", "notes", "created_at", "updated_at"
    )
    SELECT
      'qc_legacy_' || md5(q."id" || ':' || COALESCE(q."created_at"::text, '')),
      q."id", 'Variante A', 0, 'active', q."payment_terms", q."discount",
      q."discount_type", q."expiration_date", q."communication_channel_id", q."notes",
      q."created_at", q."updated_at"
    FROM "quotes" q
    WHERE q."id" = NEW."quote_id"
      AND NOT EXISTS (
        SELECT 1 FROM "quote_candidates" qc WHERE qc."quote_id" = NEW."quote_id"
      )
    ON CONFLICT DO NOTHING;

    SELECT qc."id" INTO resolved_candidate_id
    FROM "quote_candidates" qc
    WHERE qc."quote_id" = NEW."quote_id"
    ORDER BY
      CASE qc."state" WHEN 'selected' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
      qc."position",
      qc."id"
    LIMIT 1;

    IF resolved_candidate_id IS NULL THEN
      RAISE EXCEPTION 'No quote candidate available for legacy quote item %', NEW."quote_id";
    END IF;

    UPDATE "quote_candidates" qc
    SET
      "payment_terms" = q."payment_terms",
      "discount" = q."discount",
      "discount_type" = q."discount_type",
      "expiration_date" = q."expiration_date",
      "communication_channel_id" = q."communication_channel_id",
      "notes" = q."notes",
      "updated_at" = q."updated_at"
    FROM "quotes" q
    WHERE qc."id" = resolved_candidate_id
      AND qc."state" = 'active'
      AND q."id" = NEW."quote_id";

    NEW."candidate_id" := resolved_candidate_id;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER quote_items_legacy_candidate_trigger BEFORE INSERT ON quote_items FOR EACH ROW WHEN (new.candidate_id IS NULL) EXECUTE FUNCTION ensure_legacy_quote_item_candidate();
--> statement-breakpoint
CREATE FUNCTION public.sync_user_hourly_cost_periods_from_legacy()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.cost_per_hour IS NOT DISTINCT FROM OLD.cost_per_hour THEN
    RETURN NEW;
  END IF;

  DELETE FROM user_hourly_cost_periods WHERE user_id = NEW.id;
  INSERT INTO user_hourly_cost_periods (user_id, effective_from, cost_per_hour)
  VALUES (NEW.id, NULL, COALESCE(NEW.cost_per_hour, 0));
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER users_sync_hourly_cost_periods_legacy AFTER INSERT OR UPDATE OF cost_per_hour ON users FOR EACH ROW EXECUTE FUNCTION sync_user_hourly_cost_periods_from_legacy();
--> statement-breakpoint
-- Editable defaults belong to the inventory only. They are unrelated to the commercial catalog.
INSERT INTO inventory_options(id,kind,name) VALUES
  ('pc','type','PC'), ('phone','type','Telefono'), ('monitor','type','Monitor'), ('sim','type','SIM'),
  ('office','type','Licenza Office'), ('server','type','Server'), ('nas','type','NAS'), ('ups','type','UPS'),
  ('other','type','Altro')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Append one placement snapshot per transition, including automatic release via ON DELETE SET NULL.
-- The first row needs its parent already inserted. A release must advance the version before UPDATE.
CREATE FUNCTION record_asset_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.placement, OLD.user_id, OLD.recipient_id, OLD.destination, OLD.effective_on)
      IS NOT DISTINCT FROM (NEW.placement, NEW.user_id, NEW.recipient_id, NEW.destination, NEW.effective_on)
    THEN RETURN NEW;
    END IF;
    IF NEW.version = OLD.version THEN
      NEW.version := OLD.version + 1;
      NEW.effective_on := CURRENT_DATE;
    END IF;
  END IF;

  INSERT INTO asset_history(asset_id, version, placement, user_id, recipient_id, destination, effective_on, actor_id)
  VALUES (NEW.id, NEW.version, NEW.placement, NEW.user_id, NEW.recipient_id, NEW.destination,
          NEW.effective_on, NULLIF(current_setting('praetor.inventory_actor', true), ''));
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER asset_initial_placement AFTER INSERT ON internal_assets
FOR EACH ROW EXECUTE FUNCTION record_asset_placement();
--> statement-breakpoint
CREATE TRIGGER asset_placement_change BEFORE UPDATE ON internal_assets
FOR EACH ROW EXECUTE FUNCTION record_asset_placement();
--> statement-breakpoint
INSERT INTO role_permissions(role_id, permission)
SELECT r.id, p.permission FROM roles r CROSS JOIN (VALUES
  ('inventory.assets.view'), ('inventory.assets.create'), ('inventory.assets.update'),
  ('inventory.catalog.update'),
  ('inventory.subscriptions.view'), ('inventory.subscriptions.create'), ('inventory.subscriptions.update')
) AS p(permission)
WHERE r.is_system AND r.id IN ('manager', 'top_manager')
ON CONFLICT DO NOTHING;
