-- Expand only existing rights, once, without deleting or rewriting a stored grant.
-- Built-in administrative grants are computed. Only legacy explicit grants need mapping.
-- The unconditional entries were available to every authenticated account before this release.
-- A later explicit revocation stays revoked because Drizzle records the migration hash.
WITH existing AS (
 SELECT role_id, array_agg(CASE WHEN permission LIKE 'configuration.%' THEN 'administration.' || substr(permission, 15)
   WHEN permission LIKE 'suppliers.quotes.%'
   THEN replace(permission,'suppliers.quotes.','sales.supplier_quotes.') ELSE permission END)::text[] AS grants
 FROM role_permissions GROUP BY role_id
), roles_before AS (
 SELECT id, is_system, is_admin, COALESCE(grants, ARRAY[]::text[]) AS grants
 FROM roles LEFT JOIN existing ON existing.role_id = roles.id
)
INSERT INTO role_permissions(role_id,permission)
SELECT id, action FROM roles_before CROSS JOIN LATERAL (VALUES
  ('projects.economics.view', (is_admin OR (is_system AND id IN ('manager','top_manager')) OR grants && ARRAY['reports.cost.view','projects.resales.view','projects.resales.update','projects.resales.create'])),
  ('projects.economics.edit', (is_admin OR (is_system AND id IN ('manager','top_manager')) OR grants && ARRAY['reports.cost.view','projects.resales.view','projects.resales.update','projects.resales.create']) AND grants && ARRAY['projects.manage.update','projects.manage_all.update','projects.tasks.update','projects.tasks_all.update','projects.manage.create','projects.manage_all.create','projects.tasks.create','projects.tasks_all.create','projects.resales.update','projects.resales.create']),
  ('projects.manage.transition', grants && ARRAY['projects.manage.update', 'projects.manage_all.update']),
  ('projects.manage.link', grants && ARRAY['projects.manage.create', 'projects.manage_all.create', 'projects.manage.update', 'projects.manage_all.update']),
  ('projects.assignments.tasks', grants && ARRAY['projects.assignments.update','hr.employee_assignments.update']),
  ('projects.assignments.projects', grants && ARRAY['projects.assignments.update','hr.employee_assignments.update']),
  ('timesheets.ril.save', grants && ARRAY['timesheets.ril.view']),
  ('timesheets.ril.discard', grants && ARRAY['timesheets.ril.view']),
  ('timesheets.tracker.bulk_delete', grants && ARRAY['timesheets.tracker.delete', 'timesheets.tracker_all.delete', 'timesheets.recurring.delete']),
  ('reports.time_report.export', grants && ARRAY['reports.time_report.view', 'reports.time_report_all.view']),
  ('reports.ai_reporting.rename', grants && ARRAY['reports.ai_reporting.view']),
  ('reports.ai_reporting.archive', grants && ARRAY['reports.ai_reporting.view']),
  ('reports.ai_reporting.edit', grants && ARRAY['reports.ai_reporting.create']),
  ('crm.clients.classify', grants && ARRAY['crm.clients.create', 'crm.clients.update', 'crm.clients_all.create', 'crm.clients_all.update']),
  ('crm.clients.add_classification', grants && ARRAY['crm.clients.view'] AND grants && ARRAY['crm.clients.update', 'crm.clients_all.update']),
  ('crm.clients.rename_classification', grants && ARRAY['crm.clients.view'] AND grants && ARRAY['crm.clients.update', 'crm.clients_all.update']),
  ('crm.clients.remove_classification', grants && ARRAY['crm.clients.view'] AND grants && ARRAY['crm.clients.update', 'crm.clients_all.update']),
  ('inventory.assets.add_type', grants && ARRAY['inventory.assets.view'] AND grants && ARRAY['inventory.catalog.update']),
  ('inventory.assets.edit_type', grants && ARRAY['inventory.assets.view'] AND grants && ARRAY['inventory.catalog.update']),
  ('inventory.assets.remove_type', grants && ARRAY['inventory.assets.view'] AND grants && ARRAY['inventory.catalog.update']),
  ('administration.email.test', grants && ARRAY['administration.email.update']),
  ('administration.general.brand', grants && ARRAY['administration.general.update']),
  ('administration.general.codes', grants && ARRAY['administration.general.update']),
  ('administration.general.validate', grants && ARRAY['administration.general.update']),
  ('administration.logs.test', grants && ARRAY['administration.logs.update']),
  ('administration.logs.forward', grants && ARRAY['administration.logs.update']),
  ('administration.roles.grant', grants && ARRAY['administration.roles.update', 'administration.roles.create']),
  ('administration.user_management.assign', grants && ARRAY['administration.user_management.update']),
  ('administration.user_management.sso', grants && ARRAY['administration.user_management.create'] AND grants && ARRAY['administration.authentication.update']),
  ('crm.clients.import', grants && ARRAY['crm.clients.create', 'crm.clients_all.create']),
  ('crm.suppliers.import', grants && ARRAY['crm.suppliers.create', 'crm.suppliers_all.create']),
  ('crm.clients.options', grants && ARRAY['crm.clients.update', 'crm.clients_all.update']),
  ('catalog.internal_listing.classify', grants && ARRAY['catalog.internal_listing.create', 'catalog.internal_listing.update', 'catalog.internal_listing.delete']),
  ('inventory.assets.history', grants && ARRAY['inventory.assets.view']),
  ('inventory.assets.flags', grants && ARRAY['inventory.assets.update']),
  ('hr.work_units.assign', grants && ARRAY['hr.work_units.update', 'hr.work_units_all.update']),
  ('sales.client_quotes.promote', grants && ARRAY['sales.client_quotes.update'] AND grants && ARRAY['sales.client_offers.create']),
  ('sales.client_quotes.rollback', grants && ARRAY['sales.client_quotes.update'] AND grants && ARRAY['sales.client_offers.delete']),
  ('sales.client_quotes.channels', grants && ARRAY['sales.client_quotes.create', 'sales.supplier_quotes.create', 'sales.client_quotes.update', 'sales.supplier_quotes.update', 'sales.client_quotes.delete', 'sales.supplier_quotes.delete']),
  ('sales.supplier_quotes.upload', grants && ARRAY['sales.supplier_quotes.update']),
  ('sales.supplier_quotes.download', grants && ARRAY['sales.supplier_quotes.view']),
  ('sales.supplier_quotes.detach', grants && ARRAY['sales.supplier_quotes.update']),
  ('sales.client_quotes.history', grants && ARRAY['sales.client_quotes.view']),
  ('sales.client_quotes.restore', grants && ARRAY['sales.client_quotes.update']),
  ('sales.client_quotes.retitle', grants && ARRAY['sales.client_quotes.update']),
  ('sales.client_quotes.accept', grants && ARRAY['sales.client_quotes.create', 'sales.client_quotes.update']),
  ('sales.client_quotes.deny', grants && ARRAY['sales.client_quotes.create', 'sales.client_quotes.update']),
  ('sales.client_quotes.transition', grants && ARRAY['sales.client_quotes.create', 'sales.client_quotes.update']),
  ('sales.client_offers.history', grants && ARRAY['sales.client_offers.view']),
  ('sales.client_offers.restore', grants && ARRAY['sales.client_offers.update']),
  ('sales.client_offers.retitle', grants && ARRAY['sales.client_offers.update']),
  ('sales.client_offers.accept', grants && ARRAY['sales.client_offers.create', 'sales.client_offers.update']),
  ('sales.client_offers.deny', grants && ARRAY['sales.client_offers.create', 'sales.client_offers.update']),
  ('sales.client_offers.transition', grants && ARRAY['sales.client_offers.create', 'sales.client_offers.update']),
  ('sales.supplier_quotes.history', grants && ARRAY['sales.supplier_quotes.view']),
  ('sales.supplier_quotes.restore', grants && ARRAY['sales.supplier_quotes.update']),
  ('sales.supplier_quotes.retitle', grants && ARRAY['sales.supplier_quotes.update']),
  ('accounting.clients_orders.history', grants && ARRAY['accounting.clients_orders.view']),
  ('accounting.clients_orders.restore', grants && ARRAY['accounting.clients_orders.update']),
  ('accounting.clients_orders.accept', grants && ARRAY['accounting.clients_orders.create', 'accounting.clients_orders.update']),
  ('accounting.clients_orders.deny', grants && ARRAY['accounting.clients_orders.create', 'accounting.clients_orders.update']),
  ('accounting.clients_orders.transition', grants && ARRAY['accounting.clients_orders.create', 'accounting.clients_orders.update']),
  ('accounting.supplier_orders.history', grants && ARRAY['accounting.supplier_orders.view']),
  ('accounting.supplier_orders.restore', grants && ARRAY['accounting.supplier_orders.update']),
  ('accounting.supplier_orders.transition', grants && ARRAY['accounting.supplier_orders.create', 'accounting.supplier_orders.update']),
  ('accounting.clients_invoices.payment', grants && ARRAY['accounting.clients_invoices.create', 'accounting.clients_invoices.update']),
  ('accounting.clients_invoices.transition', grants && ARRAY['accounting.clients_invoices.create', 'accounting.clients_invoices.update']),
  ('accounting.supplier_invoices.payment', grants && ARRAY['accounting.supplier_invoices.create', 'accounting.supplier_invoices.update']),
  ('accounting.supplier_invoices.transition', grants && ARRAY['accounting.supplier_invoices.create', 'accounting.supplier_invoices.update']),
  ('access.mcp.view', true),
  ('access.mcp.write', true),
  ('access.mcp.issue', true),
  ('access.mcp.bulk', true),
  ('access.personal.renew', true),
  ('access.tables.export', true),
  ('access.views.create', true),
  ('access.views.update', true),
  ('access.views.delete', true),
  ('access.views.share', true)
) AS mapping(action, allowed)
WHERE allowed
ON CONFLICT (role_id,permission) DO NOTHING;
