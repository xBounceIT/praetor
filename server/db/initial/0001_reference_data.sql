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
INSERT INTO "general_settings" ("id", "currency", "ai_provider", "daily_limit", "enable_totp", "local_api_key", "start_of_week", "gemini_api_key", "local_base_url", "local_model_id", "openai_api_key", "gemini_model_id", "openai_model_id", "default_location", "ril_company_name", "ril_note_options", "anthropic_api_key", "anthropic_model_id", "openrouter_api_key", "enable_ai_reporting", "openrouter_model_id", "ril_transfer_options", "totp_exempt_role_ids", "totp_exempt_user_ids", "ril_default_exit_time", "ril_default_start_time", "totp_enforced_role_ids", "allow_weekend_selection", "enforce_totp_for_admins", "ril_lunch_break_minutes", "treat_saturday_as_holiday", "session_idle_timeout_minutes") VALUES
  (1, '€', 'gemini', 8, true, NULL, 'Monday', NULL, NULL, NULL, NULL, NULL, NULL, 'remote', '', '[{"label":"Ferie","value":"P"},{"label":"Permesso","value":"P2"},{"label":"Malattia","value":"M"},{"label":"Festivita","value":"F"}]', NULL, NULL, NULL, false, NULL, '["In sede","Telelavoro"]', '[]', '[]', '18:00', '09:00', '[]', true, false, 60, true, 30);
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
CREATE OR REPLACE FUNCTION public.ensure_legacy_customer_offer_candidate()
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
CREATE OR REPLACE FUNCTION public.bump_project_rules_config_version()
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
CREATE OR REPLACE FUNCTION public.ensure_legacy_quote_item_candidate()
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
CREATE OR REPLACE FUNCTION public.sync_user_hourly_cost_periods_from_legacy()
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
