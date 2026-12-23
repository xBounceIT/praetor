import type { View } from '../types';

import { PERMISSION_DEFINITIONS, isAction } from '../server/utils/actionCatalog.ts';
export {
  PERMISSION_DEFINITIONS,
  type PermissionDefinition,
} from '../server/utils/actionCatalog.ts';
export type PermissionAction = string;
export type PermissionResource = string;
export type Permission = string;
export const ADMIN_ROLE_ID = 'admin';
export const TOP_MANAGER_ROLE_ID = 'top_manager';
export const ALWAYS_GRANTED_MODULES = ['settings', 'docs', 'notifications'];
export const ROLE_EDITOR_EXCLUDED_MODULES = ['notifications', 'administration', 'settings', 'docs'];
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
  isAction(permission) && (permissions?.includes(permission) ?? false);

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
export const canEditTaskAssignments = (permissions: Permission[] | undefined) =>
  hasPermission(permissions, 'projects.assignments.tasks') &&
  hasScopedActionPermission(permissions, 'projects.assignments', 'update');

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
  view === 'projects/resales'
    ? hasPermission(permissions, 'projects.economics.view') &&
      hasPermission(permissions, 'projects.resales.view')
    : view === 'projects/detail'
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
