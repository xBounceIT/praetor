// One entry per supported action. Grants never imply their prerequisites.
// Each inner list is an alternative group. Row, ownership and field checks stay in the domain.
type Action = { readOnly?: boolean; requires?: readonly (readonly string[])[] };
export const ACTIONS = {
  'timesheets.expired_projects.create': {},
  'timesheets.recurring.view': { readOnly: true },
  'timesheets.recurring.create': {},
  'timesheets.recurring.update': {},
  'timesheets.recurring.delete': {},
  'timesheets.ril.view': { readOnly: true },
  'timesheets.ril.save': { requires: [['timesheets.ril.view']] },
  'timesheets.ril.discard': { requires: [['timesheets.ril.view']] },
  'timesheets.tracker.view': { readOnly: true },
  'timesheets.tracker.create': {},
  'timesheets.tracker.update': {},
  'timesheets.tracker.delete': {},
  'timesheets.tracker.bulk_delete': {
    requires: [['timesheets.tracker.delete', 'timesheets.recurring.delete']],
  },
  'timesheets.tracker_all.view': { readOnly: true },
  'timesheets.tracker_all.create': {},
  'timesheets.tracker_all.update': {},
  'timesheets.tracker_all.delete': {},
  'crm.clients.view': { readOnly: true },
  'crm.clients.create': {},
  'crm.clients.update': {},
  'crm.clients.delete': {},
  'crm.clients.import': { requires: [['crm.clients.create']] },
  'crm.clients.classify': { requires: [['crm.clients.create', 'crm.clients.update']] },
  'crm.clients.add_classification': { requires: [['crm.clients.view'], ['crm.clients.update']] },
  'crm.clients.rename_classification': { requires: [['crm.clients.view'], ['crm.clients.update']] },
  'crm.clients.remove_classification': { requires: [['crm.clients.view'], ['crm.clients.update']] },
  'crm.clients.options': { requires: [['crm.clients.update']] },
  'crm.clients_all.view': { readOnly: true },
  'crm.clients_all.create': {},
  'crm.clients_all.update': {},
  'crm.clients_all.delete': {},
  'crm.suppliers.view': { readOnly: true },
  'crm.suppliers.create': {},
  'crm.suppliers.update': {},
  'crm.suppliers.delete': {},
  'crm.suppliers.import': { requires: [['crm.suppliers.create']] },
  'crm.suppliers_all.view': { readOnly: true },
  'crm.suppliers_all.create': {},
  'crm.suppliers_all.update': {},
  'crm.suppliers_all.delete': {},
  'sales.client_offers.view': { readOnly: true },
  'sales.client_offers.create': {},
  'sales.client_offers.update': {},
  'sales.client_offers.delete': {},
  'sales.client_offers.history': { readOnly: true, requires: [['sales.client_offers.view']] },
  'sales.client_offers.restore': { requires: [['sales.client_offers.update']] },
  'sales.client_offers.retitle': { requires: [['sales.client_offers.update']] },
  'sales.client_offers.accept': {
    requires: [['sales.client_offers.create', 'sales.client_offers.update']],
  },
  'sales.client_offers.deny': {
    requires: [['sales.client_offers.create', 'sales.client_offers.update']],
  },
  'sales.client_offers.transition': {
    requires: [['sales.client_offers.create', 'sales.client_offers.update']],
  },
  'sales.client_quotes.view': { readOnly: true },
  'sales.client_quotes.create': {},
  'sales.client_quotes.update': {},
  'sales.client_quotes.delete': {},
  'sales.client_quotes.promote': {
    requires: [['sales.client_quotes.update'], ['sales.client_offers.create']],
  },
  'sales.client_quotes.rollback': {
    requires: [['sales.client_quotes.update'], ['sales.client_offers.delete']],
  },
  'sales.client_quotes.channels': {
    requires: [
      [
        'sales.client_quotes.create',
        'sales.supplier_quotes.create',
        'sales.client_quotes.update',
        'sales.supplier_quotes.update',
        'sales.client_quotes.delete',
        'sales.supplier_quotes.delete',
      ],
    ],
  },
  'sales.client_quotes.history': { readOnly: true, requires: [['sales.client_quotes.view']] },
  'sales.client_quotes.restore': { requires: [['sales.client_quotes.update']] },
  'sales.client_quotes.retitle': { requires: [['sales.client_quotes.update']] },
  'sales.client_quotes.accept': {
    requires: [['sales.client_quotes.create', 'sales.client_quotes.update']],
  },
  'sales.client_quotes.deny': {
    requires: [['sales.client_quotes.create', 'sales.client_quotes.update']],
  },
  'sales.client_quotes.transition': {
    requires: [['sales.client_quotes.create', 'sales.client_quotes.update']],
  },
  'sales.supplier_quotes.view': { readOnly: true },
  'sales.supplier_quotes.create': {},
  'sales.supplier_quotes.update': {},
  'sales.supplier_quotes.delete': {},
  'sales.supplier_quotes.upload': { requires: [['sales.supplier_quotes.update']] },
  'sales.supplier_quotes.download': { readOnly: true, requires: [['sales.supplier_quotes.view']] },
  'sales.supplier_quotes.detach': { requires: [['sales.supplier_quotes.update']] },
  'sales.supplier_quotes.history': { readOnly: true, requires: [['sales.supplier_quotes.view']] },
  'sales.supplier_quotes.restore': { requires: [['sales.supplier_quotes.update']] },
  'sales.supplier_quotes.retitle': { requires: [['sales.supplier_quotes.update']] },
  'catalog.internal_listing.view': { readOnly: true },
  'catalog.internal_listing.create': {},
  'catalog.internal_listing.update': {},
  'catalog.internal_listing.delete': {},
  'catalog.internal_listing.view_packages': {
    readOnly: true,
    requires: [['catalog.internal_listing.view']],
  },
  'catalog.internal_listing.add_package': {
    requires: [['catalog.internal_listing.view'], ['catalog.internal_listing.view_packages']],
  },
  'catalog.internal_listing.edit_package': {
    requires: [['catalog.internal_listing.view'], ['catalog.internal_listing.view_packages']],
  },
  'catalog.internal_listing.remove_package': {
    requires: [['catalog.internal_listing.view'], ['catalog.internal_listing.view_packages']],
  },
  'catalog.internal_listing.classify': {
    requires: [
      [
        'catalog.internal_listing.create',
        'catalog.internal_listing.update',
        'catalog.internal_listing.delete',
      ],
    ],
  },
  'inventory.assets.view': { readOnly: true },
  'inventory.assets.create': {},
  'inventory.assets.update': {},
  'inventory.assets.history': { readOnly: true, requires: [['inventory.assets.view']] },
  'inventory.assets.add_type': { requires: [['inventory.assets.view']] },
  'inventory.assets.edit_type': { requires: [['inventory.assets.view']] },
  'inventory.assets.remove_type': { requires: [['inventory.assets.view']] },
  'inventory.assets.flags': { requires: [['inventory.assets.update']] },
  'inventory.catalog.update': {},
  'inventory.own_assets.view': { readOnly: true },
  'inventory.subscriptions.view': { readOnly: true },
  'inventory.subscriptions.create': {},
  'inventory.subscriptions.update': {},
  'accounting.clients_invoices.view': { readOnly: true },
  'accounting.clients_invoices.create': {},
  'accounting.clients_invoices.update': {},
  'accounting.clients_invoices.delete': {},
  'accounting.clients_invoices.payment': {
    requires: [['accounting.clients_invoices.create', 'accounting.clients_invoices.update']],
  },
  'accounting.clients_invoices.transition': {
    requires: [['accounting.clients_invoices.create', 'accounting.clients_invoices.update']],
  },
  'accounting.clients_orders.view': { readOnly: true },
  'accounting.clients_orders.create': {},
  'accounting.clients_orders.update': {},
  'accounting.clients_orders.delete': {},
  'accounting.clients_orders.history': {
    readOnly: true,
    requires: [['accounting.clients_orders.view']],
  },
  'accounting.clients_orders.restore': { requires: [['accounting.clients_orders.update']] },
  'accounting.clients_orders.accept': {
    requires: [['accounting.clients_orders.create', 'accounting.clients_orders.update']],
  },
  'accounting.clients_orders.deny': {
    requires: [['accounting.clients_orders.create', 'accounting.clients_orders.update']],
  },
  'accounting.clients_orders.transition': {
    requires: [['accounting.clients_orders.create', 'accounting.clients_orders.update']],
  },
  'accounting.supplier_invoices.view': { readOnly: true },
  'accounting.supplier_invoices.create': {},
  'accounting.supplier_invoices.update': {},
  'accounting.supplier_invoices.delete': {},
  'accounting.supplier_invoices.payment': {
    requires: [['accounting.supplier_invoices.create', 'accounting.supplier_invoices.update']],
  },
  'accounting.supplier_invoices.transition': {
    requires: [['accounting.supplier_invoices.create', 'accounting.supplier_invoices.update']],
  },
  'accounting.supplier_orders.view': { readOnly: true },
  'accounting.supplier_orders.create': {},
  'accounting.supplier_orders.update': {},
  'accounting.supplier_orders.delete': {},
  'accounting.supplier_orders.history': {
    readOnly: true,
    requires: [['accounting.supplier_orders.view']],
  },
  'accounting.supplier_orders.restore': { requires: [['accounting.supplier_orders.update']] },
  'accounting.supplier_orders.transition': {
    requires: [['accounting.supplier_orders.create', 'accounting.supplier_orders.update']],
  },
  'projects.manage.view': { readOnly: true },
  'projects.details.view': { readOnly: true, requires: [['projects.manage.view']] },
  'projects.economics.view': { readOnly: true },
  'projects.economics.edit': { requires: [['projects.economics.view']] },
  'projects.manage.create': {},
  'projects.manage.update': {},
  'projects.manage.delete': {},
  'projects.manage.transition': { requires: [['projects.manage.update']] },
  'projects.manage.link': { requires: [['projects.manage.create', 'projects.manage.update']] },
  'projects.manage_all.view': { readOnly: true },
  'projects.manage_all.create': {},
  'projects.manage_all.update': {},
  'projects.manage_all.delete': {},
  'projects.assignments.view': { readOnly: true },
  'projects.assignments.update': {},
  'projects.assignments.tasks': {
    requires: [['projects.assignments.update', 'hr.employee_assignments.update']],
  },
  'projects.assignments.projects': {
    requires: [['projects.assignments.update', 'hr.employee_assignments.update']],
  },
  'projects.resales.view': { readOnly: true, requires: [['projects.economics.view']] },
  'projects.resales.create': {
    requires: [['projects.economics.view'], ['projects.economics.edit']],
  },
  'projects.resales.update': {
    requires: [['projects.economics.view'], ['projects.economics.edit']],
  },
  'projects.resales.delete': { requires: [['projects.economics.view']] },
  'projects.rules.view': { readOnly: true },
  'projects.rules.create': {},
  'projects.rules.update': {},
  'projects.rules.delete': {},
  'projects.tasks.view': { readOnly: true },
  'projects.tasks.create': {},
  'projects.tasks.update': {},
  'projects.tasks.delete': {},
  'projects.tasks_all.view': { readOnly: true },
  'projects.tasks_all.create': {},
  'projects.tasks_all.update': {},
  'projects.tasks_all.delete': {},
  'hr.costs.view': { readOnly: true },
  'hr.costs.update': {},
  'hr.costs_all.view': { readOnly: true },
  'hr.costs_all.update': {},
  'hr.employee_assignments.update': {},
  'hr.external.view': { readOnly: true },
  'hr.external.create': {},
  'hr.external.update': {},
  'hr.external.delete': {},
  'hr.internal.view': { readOnly: true },
  'hr.internal.update': {},
  'hr.work_units.view': { readOnly: true },
  'hr.work_units.create': {},
  'hr.work_units.update': {},
  'hr.work_units.delete': {},
  'hr.work_units.assign': { requires: [['hr.work_units.update']] },
  'hr.work_units_all.view': { readOnly: true },
  'hr.work_units_all.create': {},
  'hr.work_units_all.update': {},
  'hr.work_units_all.delete': {},
  'reports.ai_reporting.view': { readOnly: true },
  'reports.ai_reporting.create': {},
  'reports.ai_reporting.rename': { requires: [['reports.ai_reporting.view']] },
  'reports.ai_reporting.archive': { requires: [['reports.ai_reporting.view']] },
  'reports.ai_reporting.edit': { requires: [['reports.ai_reporting.create']] },
  'reports.cost.view': { readOnly: true, requires: [['projects.economics.view']] },
  'reports.time_report.view': { readOnly: true },
  'reports.time_report.export': { readOnly: true, requires: [['reports.time_report.view']] },
  'reports.time_report_all.view': { readOnly: true },
  'administration.authentication.view': { readOnly: true },
  'administration.authentication.update': {},
  'administration.email.view': { readOnly: true },
  'administration.email.update': {},
  'administration.email.test': { requires: [['administration.email.update']] },
  'administration.general.view': { readOnly: true },
  'administration.general.update': {},
  'administration.general.brand': { requires: [['administration.general.update']] },
  'administration.general.codes': { requires: [['administration.general.update']] },
  'administration.general.validate': { requires: [['administration.general.update']] },
  'administration.logs.view': { readOnly: true },
  'administration.logs.update': {},
  'administration.logs.test': { requires: [['administration.logs.update']] },
  'administration.logs.forward': { requires: [['administration.logs.update']] },
  'administration.roles.view': { readOnly: true },
  'administration.roles.create': {},
  'administration.roles.update': {},
  'administration.roles.delete': {},
  'administration.roles.grant': {
    requires: [['administration.roles.update', 'administration.roles.create']],
  },
  'administration.user_management.view': { readOnly: true },
  'administration.user_management.create': {},
  'administration.user_management.update': {},
  'administration.user_management.delete': {},
  'administration.user_management.sso': {
    requires: [['administration.user_management.create'], ['administration.authentication.update']],
  },
  'administration.user_management.assign': {
    requires: [['administration.user_management.update']],
  },
  'administration.user_management_all.view': { readOnly: true },
  'administration.webhooks.view': { readOnly: true },
  'administration.webhooks.create': {},
  'administration.webhooks.update': {},
  'administration.webhooks.delete': {},
  'settings.view': { readOnly: true },
  'settings.update': {},
  'docs.api.view': { readOnly: true },
  'docs.frontend.view': { readOnly: true },
  'notifications.view': { readOnly: true },
  'notifications.update': {},
  'notifications.delete': {},
  'access.mcp.view': { readOnly: true },
  'access.mcp.write': { requires: [['access.mcp.view']] },
  'access.mcp.issue': { requires: [['access.mcp.view']] },
  'access.mcp.bulk': { readOnly: true, requires: [['access.mcp.view']] },
  'access.personal.renew': {},
  'access.tables.export': { readOnly: true },
  'access.views.create': {},
  'access.views.update': {},
  'access.views.delete': {},
  'access.views.share': {},
} as const satisfies Record<string, Action>;
export type ActionId = keyof typeof ACTIONS;
export const actionIds = Object.keys(ACTIONS) as ActionId[];
export const isAction = (id: string): id is ActionId => Object.hasOwn(ACTIONS, id);
export const definitionFor = (id: ActionId): Action => ACTIONS[id];
export const isReadAction = (id: string) => isAction(id) && definitionFor(id).readOnly === true;
export const actionResource = (id: string) => id.slice(0, id.lastIndexOf('.'));
export const actionArea = (id: string) => id.split('.')[0];
export const scopeOf = (id: string) =>
  actionResource(id) + '_all.' + id.slice(id.lastIndexOf('.') + 1);
export function missingRequirements(id: ActionId, grants: readonly string[]) {
  return (definitionFor(id).requires ?? []).filter(
    (group) =>
      !group.some(
        (key) => grants.includes(key) || (isAction(scopeOf(key)) && grants.includes(scopeOf(key))),
      ),
  );
}
export const canReadEconomics = (grants?: readonly string[]) =>
  grants?.includes('projects.economics.view') === true;
export const canReadCosts = (grants?: readonly string[]) =>
  canReadEconomics(grants) && grants?.includes('reports.cost.view') === true;
export const canEditEconomics = (grants?: readonly string[]) =>
  canReadEconomics(grants) && grants?.includes('projects.economics.edit') === true;

// Preserve the resource index used by existing scope and navigation helpers.
export type PermissionDefinition = {
  id: string;
  module: string;
  actions: string[];
  isScope?: boolean;
};
const resources = new Map<string, PermissionDefinition>();
for (const key of actionIds) {
  const id = actionResource(key);
  const resource = resources.get(id) ?? {
    id,
    module: actionArea(key),
    actions: [] as string[],
    ...(id.endsWith('_all') ? { isScope: true } : {}),
  };
  resource.actions.push(key.slice(id.length + 1));
  resources.set(id, resource);
}
export const PERMISSION_DEFINITIONS = [...resources.values()];
