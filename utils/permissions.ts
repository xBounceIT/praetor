import type { KnownPermissionResource, View } from '../types';

export type PermissionAction = 'view' | 'create' | 'update' | 'delete';
export type PermissionResource = string;
export type Permission = `${PermissionResource}.${PermissionAction}` | string;

const CRUD: PermissionAction[] = ['view', 'create', 'update', 'delete'];
const VIEW_ONLY: PermissionAction[] = ['view'];
const VIEW_UPDATE: PermissionAction[] = ['view', 'update'];
const VIEW_UPDATE_DELETE: PermissionAction[] = ['view', 'update', 'delete'];

export type PermissionDefinition = {
  // Typed as the canonical literal union (not the loose PermissionResource) so adding a runtime
  // definition without registering its resource in KnownPermissionResource is a compile error —
  // this keeps the typed permission set in types.ts in sync with the runtime list below.
  id: KnownPermissionResource;
  actions: PermissionAction[];
  isScope?: boolean;
  module: string;
};

const getModuleId = (resource: string) => resource.split('.')[0];
const ADMINISTRATION_MODULE = 'administration';
export const ADMIN_ROLE_ID = 'admin';
export const TOP_MANAGER_ROLE_ID = 'top_manager';

export const ALWAYS_GRANTED_MODULES: string[] = ['docs', 'settings', 'notifications'];
export const ROLE_EDITOR_EXCLUDED_MODULES = [...ALWAYS_GRANTED_MODULES, ADMINISTRATION_MODULE];

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // Timesheets
  { id: 'timesheets.tracker', actions: CRUD, module: 'timesheets' },
  { id: 'timesheets.ril', actions: VIEW_ONLY, module: 'timesheets' },
  { id: 'timesheets.recurring', actions: CRUD, module: 'timesheets' },
  { id: 'timesheets.tracker_all', actions: CRUD, isScope: true, module: 'timesheets' },
  { id: 'timesheets.expired_projects', actions: ['create'], module: 'timesheets' },

  // CRM
  { id: 'crm.clients', actions: CRUD, module: 'crm' },
  { id: 'crm.clients_all', actions: CRUD, isScope: true, module: 'crm' },
  { id: 'crm.suppliers', actions: CRUD, module: 'crm' },
  { id: 'crm.suppliers_all', actions: CRUD, isScope: true, module: 'crm' },

  // Sales
  { id: 'sales.client_quotes', actions: CRUD, module: 'sales' },
  { id: 'sales.client_offers', actions: CRUD, module: 'sales' },
  { id: 'sales.supplier_quotes', actions: CRUD, module: 'sales' },

  // Catalog
  { id: 'catalog.internal_listing', actions: CRUD, module: 'catalog' },

  // Inventory
  { id: 'inventory.own_assets', actions: VIEW_ONLY, module: 'inventory' },
  { id: 'inventory.assets', actions: ['view', 'create', 'update'], module: 'inventory' },
  { id: 'inventory.catalog', actions: ['update'], module: 'inventory' },
  { id: 'inventory.subscriptions', actions: ['view', 'create', 'update'], module: 'inventory' },

  // Accounting
  { id: 'accounting.clients_orders', actions: CRUD, module: 'accounting' },
  { id: 'accounting.clients_invoices', actions: CRUD, module: 'accounting' },
  { id: 'accounting.supplier_orders', actions: CRUD, module: 'accounting' },
  { id: 'accounting.supplier_invoices', actions: CRUD, module: 'accounting' },

  // Projects
  { id: 'projects.manage', actions: CRUD, module: 'projects' },
  { id: 'projects.manage_all', actions: CRUD, isScope: true, module: 'projects' },
  { id: 'projects.details', actions: VIEW_ONLY, module: 'projects' },
  { id: 'projects.resales', actions: CRUD, module: 'projects' },
  { id: 'projects.tasks', actions: CRUD, module: 'projects' },
  { id: 'projects.tasks_all', actions: CRUD, isScope: true, module: 'projects' },
  { id: 'projects.rules', actions: CRUD, module: 'projects' },
  { id: 'projects.assignments', actions: VIEW_UPDATE, module: 'projects' },

  // HR
  { id: 'hr.internal', actions: VIEW_UPDATE, module: 'hr' },
  { id: 'hr.external', actions: CRUD, module: 'hr' },
  { id: 'hr.costs', actions: VIEW_UPDATE, module: 'hr' },
  { id: 'hr.costs_all', actions: VIEW_UPDATE, isScope: true, module: 'hr' },
  { id: 'hr.employee_assignments', actions: ['update'], module: 'hr' },
  { id: 'hr.work_units', actions: CRUD, module: 'hr' },
  { id: 'hr.work_units_all', actions: CRUD, isScope: true, module: 'hr' },

  // Reports
  { id: 'reports.ai_reporting', actions: ['view', 'create'], module: 'reports' },
  { id: 'reports.time_report', actions: VIEW_ONLY, module: 'reports' },
  { id: 'reports.time_report_all', actions: VIEW_ONLY, isScope: true, module: 'reports' },
  { id: 'reports.cost', actions: ['view'], module: 'reports' },

  // Administration
  { id: 'administration.authentication', actions: VIEW_UPDATE, module: 'administration' },
  { id: 'administration.general', actions: VIEW_UPDATE, module: 'administration' },
  { id: 'administration.user_management', actions: CRUD, module: 'administration' },
  {
    id: 'administration.user_management_all',
    actions: VIEW_ONLY,
    isScope: true,
    module: 'administration',
  },
  { id: 'administration.email', actions: VIEW_UPDATE, module: 'administration' },
  { id: 'administration.roles', actions: CRUD, module: 'administration' },
  { id: 'administration.logs', actions: VIEW_UPDATE, module: 'administration' },
  { id: 'administration.webhooks', actions: CRUD, module: 'administration' },

  // Standalone
  { id: 'settings', actions: VIEW_UPDATE, module: getModuleId('settings') },
  { id: 'docs.api', actions: VIEW_ONLY, module: getModuleId('docs.api') },
  { id: 'docs.frontend', actions: VIEW_ONLY, module: getModuleId('docs.frontend') },
  { id: 'notifications', actions: VIEW_UPDATE_DELETE, module: getModuleId('notifications') },
];

export const buildPermission = (resource: PermissionResource, action: PermissionAction) =>
  `${resource}.${action}` as Permission;

export const buildPermissions = (resource: PermissionResource, actions: PermissionAction[]) =>
  actions.map((action) => buildPermission(resource, action));

export const ALL_PERMISSIONS: Permission[] = PERMISSION_DEFINITIONS.flatMap((definition) =>
  buildPermissions(definition.id, definition.actions),
);

export const CONFIGURATION_PERMISSIONS: Permission[] = PERMISSION_DEFINITIONS.reduce<Permission[]>(
  (permissions, def) => {
    if (def.id.startsWith('administration.')) {
      permissions.push(...buildPermissions(def.id, def.actions));
    }
    return permissions;
  },
  [],
);

export const isTopManagerOnlyPermission = (permission: string) => {
  const matchesResource = (resource: string) =>
    permission === resource || permission.startsWith(`${resource}.`);
  return matchesResource('hr.work_units') || matchesResource('hr.work_units_all');
};

export const formatPermissionLabel = (resource: string) => {
  const parts = resource.split('.');
  const resourceName = parts.length > 1 ? parts.slice(1).join('.') : parts[0];
  if (resourceName.endsWith('_all')) {
    const base = resourceName.replace('_all', '');
    return `${toTitleCase(base)} (All)`;
  }
  return toTitleCase(resourceName)
    .replace(/\bApi\b/, 'API')
    .replace(/\bRil\b/, 'RIL');
};

export const toTitleCase = (value: string) =>
  value
    .split('_')
    .map((word) => (word.length ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');

export const hasPermission = (permissions: Permission[] | undefined, permission: Permission) =>
  permissions?.includes(permission) ?? false;

export const hasAnyPermission = (permissions: Permission[] | undefined, required: Permission[]) =>
  required.some((permission) => hasPermission(permissions, permission));

const scopeResourceFor = (resource: PermissionResource): PermissionResource | undefined => {
  const scoped = `${resource}_all`;
  return PERMISSION_DEFINITIONS.some((definition) => definition.id === scoped) ? scoped : undefined;
};

export const equivalentPermissionsFor = (
  resource: PermissionResource,
  action: PermissionAction,
): Permission[] => {
  const permissions = [buildPermission(resource, action)];
  const scopeResource = scopeResourceFor(resource);
  if (scopeResource) permissions.push(buildPermission(scopeResource, action));
  return permissions;
};

export const hasScopedActionPermission = (
  permissions: Permission[] | undefined,
  resource: PermissionResource,
  action: PermissionAction,
) => hasAnyPermission(permissions, equivalentPermissionsFor(resource, action));
export const canViewProjectDetails = (permissions: Permission[] | undefined) =>
  hasScopedActionPermission(permissions, 'projects.manage', 'view') &&
  hasPermission(permissions, buildPermission('projects.details', 'view'));

export const VIEW_PERMISSION_MAP: Record<View, Permission> = {
  'timesheets/tracker': buildPermission('timesheets.tracker', 'view'),
  'timesheets/ril': buildPermission('timesheets.ril', 'view'),
  'timesheets/recurring': buildPermission('timesheets.recurring', 'view'),
  'administration/authentication': buildPermission('administration.authentication', 'view'),
  'administration/general': buildPermission('administration.general', 'view'),
  'administration/user-management': buildPermission('administration.user_management', 'view'),
  'administration/email': buildPermission('administration.email', 'view'),
  'administration/roles': buildPermission('administration.roles', 'view'),
  'administration/logs': buildPermission('administration.logs', 'view'),
  'administration/webhooks': buildPermission('administration.webhooks', 'view'),
  'crm/clients': buildPermission('crm.clients', 'view'),
  'crm/suppliers': buildPermission('crm.suppliers_all', 'view'),
  'sales/client-quotes': buildPermission('sales.client_quotes', 'view'),
  'sales/client-offers': buildPermission('sales.client_offers', 'view'),
  'sales/supplier-quotes': buildPermission('sales.supplier_quotes', 'view'),
  'inventory/personal': 'inventory.assets.view',
  'inventory/internal': 'inventory.assets.view',
  'inventory/subscriptions': 'inventory.subscriptions.view',
  'catalog/internal-listing': buildPermission('catalog.internal_listing', 'view'),
  'accounting/clients-orders': buildPermission('accounting.clients_orders', 'view'),
  'accounting/clients-invoices': buildPermission('accounting.clients_invoices', 'view'),
  'accounting/supplier-orders': buildPermission('accounting.supplier_orders', 'view'),
  'accounting/supplier-invoices': buildPermission('accounting.supplier_invoices', 'view'),
  'projects/manage': buildPermission('projects.manage', 'view'),
  'projects/detail': buildPermission('projects.details', 'view'),
  'projects/resales': buildPermission('projects.resales', 'view'),
  'projects/tasks': buildPermission('projects.tasks', 'view'),
  'hr/internal': buildPermission('hr.internal', 'view'),
  'hr/external': buildPermission('hr.external', 'view'),
  'hr/work-units': buildPermission('hr.work_units', 'view'),
  'reports/ai-reporting': buildPermission('reports.ai_reporting', 'view'),
  'reports/time-report': buildPermission('reports.time_report', 'view'),
  docs: buildPermission('docs.frontend', 'view'),
  'docs/api': buildPermission('docs.api', 'view'),
};

const VIEW_PERMISSION_OPTIONS: Record<View, Permission[]> = Object.fromEntries(
  Object.entries(VIEW_PERMISSION_MAP).map(([view, permission]) => {
    const [resource, action] = permission.split(/\.(?=[^.]+$)/) as [
      PermissionResource,
      PermissionAction,
    ];
    const options = equivalentPermissionsFor(resource, action);
    if (view === 'inventory/personal') options.push('inventory.own_assets.view');
    return [view, options];
  }),
) as Record<View, Permission[]>;

export const hasViewAccess = (permissions: Permission[] | undefined, view: View) =>
  view === 'projects/detail'
    ? canViewProjectDetails(permissions)
    : hasAnyPermission(permissions, VIEW_PERMISSION_OPTIONS[view] ?? []);

export const getDefaultViewForPermissions = (
  permissions: Permission[] | undefined,
  validViews: View[],
): View => {
  const allowedView = validViews.find((view) => hasViewAccess(permissions, view));

  return allowedView || 'timesheets/tracker';
};

export const getNotFoundReturnView = (
  permissions: Permission[] | undefined,
  validViews: View[],
): View => {
  const authSettingsView: View = 'administration/authentication';
  const authSettingsPermission = VIEW_PERMISSION_MAP[authSettingsView];

  if (hasPermission(permissions, authSettingsPermission)) {
    return authSettingsView;
  }

  return getDefaultViewForPermissions(permissions, validViews);
};
