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
	"second_factor_verified" boolean DEFAULT false NOT NULL,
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
CREATE TABLE "auth_two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp with time zone,
	CONSTRAINT "auth_two_factor_user_id_unique" UNIQUE("user_id")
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
	"two_factor_enabled" boolean DEFAULT false NOT NULL,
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
	"enable_totp" boolean DEFAULT true NOT NULL,
	"enforce_totp_for_admins" boolean DEFAULT false NOT NULL,
	"totp_enforced_role_ids" jsonb DEFAULT '[]'::jsonb,
	"totp_exempt_role_ids" jsonb DEFAULT '[]'::jsonb,
	"totp_exempt_user_ids" jsonb DEFAULT '[]'::jsonb,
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
	CONSTRAINT "general_settings_totp_enforced_role_ids_array_check" CHECK (jsonb_typeof("general_settings"."totp_enforced_role_ids") = 'array'),
	CONSTRAINT "general_settings_totp_exempt_role_ids_array_check" CHECK (jsonb_typeof("general_settings"."totp_exempt_role_ids") = 'array'),
	CONSTRAINT "general_settings_totp_exempt_user_ids_array_check" CHECK (jsonb_typeof("general_settings"."totp_exempt_user_ids") = 'array'),
	CONSTRAINT "general_settings_session_idle_timeout_minutes_check" CHECK ("general_settings"."session_idle_timeout_minutes" >= 5 AND "general_settings"."session_idle_timeout_minutes" <= 1440)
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
	CONSTRAINT "settings_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "settings_language_check" CHECK ("settings"."language" IN ('en', 'it', 'auto')),
	CONSTRAINT "settings_start_of_week_check" CHECK ("settings"."start_of_week" IN ('Monday', 'Sunday')),
	CONSTRAINT "settings_ril_weekday_transfer_defaults_object_check" CHECK (jsonb_typeof("settings"."ril_weekday_transfer_defaults") = 'object')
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
ALTER TABLE "auth_two_factor" ADD CONSTRAINT "auth_two_factor_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_user" ADD CONSTRAINT "auth_user_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_clients" ADD CONSTRAINT "user_clients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_clients" ADD CONSTRAINT "user_clients_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD CONSTRAINT "customer_offer_items_offer_id_customer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."customer_offers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_offer_items" ADD CONSTRAINT "customer_offer_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_linked_quote_id_quotes_id_fk" FOREIGN KEY ("linked_quote_id") REFERENCES "public"."quotes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offers" ADD CONSTRAINT "customer_offers_linked_quote_candidate_id_quote_candidates_id_fk" FOREIGN KEY ("linked_quote_candidate_id") REFERENCES "public"."quote_candidates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "document_code_counters" ADD CONSTRAINT "document_code_counters_module_id_document_code_templates_module_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."document_code_templates"("module_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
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