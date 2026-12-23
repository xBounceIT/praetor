import { describe, expect, test } from 'bun:test';
import {
  ALL_PERMISSIONS,
  ALWAYS_GRANTED_MODULES,
  buildPermission,
  buildPermissions,
  CONFIGURATION_PERMISSIONS,
  canEditTaskAssignments,
  canViewProjectDetails,
  formatPermissionLabel,
  hasAnyPermission,
  hasPermission,
  hasScopedActionPermission,
  hasViewAccess,
  isTopManagerOnlyPermission,
  PERMISSION_DEFINITIONS,
  ROLE_EDITOR_EXCLUDED_MODULES,
  VIEW_PERMISSION_MAP,
} from '../../utils/permissions';

test('task membership updates depend on the task grant independently of project membership', () => {
  const update = 'projects.assignments.update';
  const tasks = 'projects.assignments.tasks';
  expect(canEditTaskAssignments([update, tasks])).toBe(true);
  expect(canEditTaskAssignments([update, 'projects.assignments.projects'])).toBe(false);
  expect(canEditTaskAssignments([tasks, 'projects.assignments.view'])).toBe(false);
  expect(canEditTaskAssignments(['projects.tasks.update'])).toBe(false);
  expect(canEditTaskAssignments(undefined)).toBe(false);
});

describe('buildPermission / buildPermissions', () => {
  test('builds a "<resource>.<action>" permission string', () => {
    expect(buildPermission('crm.clients', 'view')).toBe('crm.clients.view');
  });

  test('builds permissions for every action in order', () => {
    expect(buildPermissions('crm.clients', ['view', 'create'])).toEqual([
      'crm.clients.view',
      'crm.clients.create',
    ]);
  });
});

describe('PERMISSION_DEFINITIONS / ALL_PERMISSIONS', () => {
  test('every definition expands into one permission per declared action', () => {
    const expected = PERMISSION_DEFINITIONS.reduce((sum, def) => sum + def.actions.length, 0);
    expect(ALL_PERMISSIONS.length).toBe(expected);
  });

  test('every definition has a module set', () => {
    PERMISSION_DEFINITIONS.forEach((def) => {
      expect(typeof def.module).toBe('string');
      expect(def.module.length).toBeGreaterThan(0);
    });
  });

  test('contains expected representative permissions', () => {
    expect(ALL_PERMISSIONS).toContain('crm.clients.view');
    expect(ALL_PERMISSIONS).toContain('crm.clients_all.create');
    expect(ALL_PERMISSIONS).toContain('projects.tasks_all.update');
    expect(ALL_PERMISSIONS).toContain('timesheets.ril.view');
    expect(ALL_PERMISSIONS).toContain('projects.rules.view');
    expect(ALL_PERMISSIONS).toContain('projects.rules.create');
    expect(ALL_PERMISSIONS).toContain('projects.rules.update');
    expect(ALL_PERMISSIONS).toContain('projects.rules.delete');
    expect(ALL_PERMISSIONS).toContain('projects.details.view');
    expect(ALL_PERMISSIONS).toContain('projects.resales.view');
    expect(ALL_PERMISSIONS).toContain('projects.resales.create');
    expect(ALL_PERMISSIONS).toContain('projects.resales.update');
    expect(ALL_PERMISSIONS).toContain('projects.resales.delete');
    expect(ALL_PERMISSIONS).toContain('timesheets.tracker_all.delete');
    expect(ALL_PERMISSIONS).toContain('timesheets.expired_projects.create');
    expect(ALL_PERMISSIONS).toContain('hr.work_units.delete');
    expect(ALL_PERMISSIONS).toContain('hr.work_units_all.delete');
    expect(ALL_PERMISSIONS).toContain('administration.roles.update');
    expect(ALL_PERMISSIONS).toContain('administration.webhooks.view');
    expect(ALL_PERMISSIONS).toContain('administration.webhooks.create');
    expect(ALL_PERMISSIONS).toContain('administration.webhooks.update');
    expect(ALL_PERMISSIONS).toContain('administration.webhooks.delete');
    expect(ALL_PERMISSIONS).toContain('hr.costs.view');
    expect(ALL_PERMISSIONS).toContain('hr.costs.update');
    expect(ALL_PERMISSIONS).toContain('hr.costs_all.view');
    expect(ALL_PERMISSIONS).toContain('hr.costs_all.update');
  });

  test('hr.costs is view+update only — no create/delete on either scope', () => {
    expect(ALL_PERMISSIONS).toContain('hr.costs.view');
    expect(ALL_PERMISSIONS).toContain('hr.costs.update');
    expect(ALL_PERMISSIONS).not.toContain('hr.costs.create');
    expect(ALL_PERMISSIONS).not.toContain('hr.costs.delete');
    expect(ALL_PERMISSIONS).not.toContain('hr.costs_all.create');
    expect(ALL_PERMISSIONS).not.toContain('hr.costs_all.delete');
  });

  test('hr.internal is view+update only; create/delete are user-management permissions', () => {
    expect(ALL_PERMISSIONS).toContain('hr.internal.view');
    expect(ALL_PERMISSIONS).toContain('hr.internal.update');
    expect(ALL_PERMISSIONS).not.toContain('hr.internal.create');
    expect(ALL_PERMISSIONS).not.toContain('hr.internal.delete');
    expect(ALL_PERMISSIONS).toContain('administration.user_management.create');
    expect(ALL_PERMISSIONS).toContain('administration.user_management.delete');
  });

  test('timesheets.ril is view-only', () => {
    expect(ALL_PERMISSIONS).toContain('timesheets.ril.view');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.ril.create');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.ril.update');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.ril.delete');
  });

  test('timesheets.expired_projects has only the create override action', () => {
    expect(ALL_PERMISSIONS).toContain('timesheets.expired_projects.create');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.expired_projects.view');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.expired_projects.update');
    expect(ALL_PERMISSIONS).not.toContain('timesheets.expired_projects.delete');
  });
});

describe('CONFIGURATION_PERMISSIONS', () => {
  test('contains only administration.* permissions', () => {
    expect(CONFIGURATION_PERMISSIONS.every((p) => p.startsWith('administration.'))).toBe(true);
    expect(CONFIGURATION_PERMISSIONS.length).toBeGreaterThan(0);
  });
});

describe('ALWAYS_GRANTED_MODULES / ROLE_EDITOR_EXCLUDED_MODULES', () => {
  test('always-granted modules include docs, settings, notifications', () => {
    expect(ALWAYS_GRANTED_MODULES).toContain('docs');
    expect(ALWAYS_GRANTED_MODULES).toContain('settings');
    expect(ALWAYS_GRANTED_MODULES).toContain('notifications');
  });

  test('role-editor exclusions include the always-granted set plus administration', () => {
    expect(ROLE_EDITOR_EXCLUDED_MODULES).toContain('administration');
    for (const m of ALWAYS_GRANTED_MODULES) expect(ROLE_EDITOR_EXCLUDED_MODULES).toContain(m);
  });
});

describe('isTopManagerOnlyPermission', () => {
  test('matches hr.work_units.* permissions', () => {
    expect(isTopManagerOnlyPermission('hr.work_units.view')).toBe(true);
    expect(isTopManagerOnlyPermission('hr.work_units.create')).toBe(true);
  });

  test('matches hr.work_units_all.* scope permissions', () => {
    expect(isTopManagerOnlyPermission('hr.work_units_all.view')).toBe(true);
    expect(isTopManagerOnlyPermission('hr.work_units_all.update')).toBe(true);
    expect(isTopManagerOnlyPermission('hr.work_units_all.delete')).toBe(true);
  });

  test('matches bare resource ids without an action suffix', () => {
    expect(isTopManagerOnlyPermission('hr.work_units')).toBe(true);
    expect(isTopManagerOnlyPermission('hr.work_units_all')).toBe(true);
  });

  test('does not match unrelated permissions', () => {
    expect(isTopManagerOnlyPermission('hr.internal.view')).toBe(false);
    expect(isTopManagerOnlyPermission('crm.clients.view')).toBe(false);
  });

  test('does not match look-alike resource names', () => {
    expect(isTopManagerOnlyPermission('hr.work_units_foo')).toBe(false);
    expect(isTopManagerOnlyPermission('hr.work_units_foo.view')).toBe(false);
  });
});

describe('formatPermissionLabel', () => {
  test('uppercases the first letter of a single-word resource', () => {
    expect(formatPermissionLabel('settings')).toBe('Settings');
  });

  test('drops the module prefix and title-cases the remaining segment', () => {
    expect(formatPermissionLabel('crm.clients')).toBe('Clients');
  });

  test('replaces underscores with spaces and title-cases each word', () => {
    expect(formatPermissionLabel('administration.user_management')).toBe('User Management');
    expect(formatPermissionLabel('timesheets.expired_projects')).toBe('Expired Projects');
  });

  test('formats _all scope suffix as " (All)"', () => {
    expect(formatPermissionLabel('crm.clients_all')).toBe('Clients (All)');
    expect(formatPermissionLabel('hr.work_units_all')).toBe('Work Units (All)');
  });

  test('renders the literal string "API" instead of "Api" (acronym fix)', () => {
    expect(formatPermissionLabel('docs.api')).toBe('API');
  });

  test('renders the literal string "RIL" instead of "Ril" (acronym fix)', () => {
    expect(formatPermissionLabel('timesheets.ril')).toBe('RIL');
  });
});

describe('hasPermission', () => {
  test('returns true when the array contains the permission', () => {
    expect(hasPermission(['crm.clients.view'], 'crm.clients.view')).toBe(true);
  });

  test('returns false when the permission is missing', () => {
    expect(hasPermission(['crm.clients.update'], 'crm.clients.view')).toBe(false);
  });

  test('returns false for undefined permissions', () => {
    expect(hasPermission(undefined, 'crm.clients.view')).toBe(false);
  });

  test('returns false for empty array', () => {
    expect(hasPermission([], 'crm.clients.view')).toBe(false);
  });
});

describe('hasAnyPermission', () => {
  test('returns true when at least one required permission is present', () => {
    expect(hasAnyPermission(['crm.clients.view'], ['crm.clients.view', 'hr.internal.view'])).toBe(
      true,
    );
  });

  test('returns false when no required permission is present', () => {
    expect(hasAnyPermission(['crm.clients.update'], ['crm.clients.view', 'hr.internal.view'])).toBe(
      false,
    );
  });

  test('returns false for undefined permissions', () => {
    expect(hasAnyPermission(undefined, ['crm.clients.view'])).toBe(false);
  });

  test('returns false when required is empty', () => {
    expect(hasAnyPermission(['crm.clients.view'], [])).toBe(false);
  });
});

describe('hasScopedActionPermission', () => {
  test('returns true for the base action permission', () => {
    expect(hasScopedActionPermission(['crm.clients.create'], 'crm.clients', 'create')).toBe(true);
  });

  test('returns true for the matching all-scope action permission', () => {
    expect(hasScopedActionPermission(['crm.clients_all.delete'], 'crm.clients', 'delete')).toBe(
      true,
    );
  });

  test('does not treat all-scope view as an all-scope write', () => {
    expect(hasScopedActionPermission(['crm.clients_all.view'], 'crm.clients', 'update')).toBe(
      false,
    );
  });
});

describe('hasViewAccess', () => {
  test('allows a scoped view with either base view or all-scope view', () => {
    expect(hasViewAccess(['crm.clients.view'], 'crm/clients')).toBe(true);
    expect(hasViewAccess(['crm.clients_all.view'], 'crm/clients')).toBe(true);
  });

  test('does not allow a scoped view with write permission only', () => {
    expect(hasViewAccess(['crm.clients_all.update'], 'crm/clients')).toBe(false);
  });

  test('requires all-scope view for the global supplier directory', () => {
    expect(hasViewAccess(['crm.suppliers.view'], 'crm/suppliers')).toBe(false);
    expect(hasViewAccess(['crm.suppliers_all.view'], 'crm/suppliers')).toBe(true);
  });

  test('gates the RIL page behind the dedicated RIL view permission', () => {
    expect(hasViewAccess(['timesheets.ril.view'], 'timesheets/ril')).toBe(true);
    expect(hasViewAccess(['timesheets.tracker.view'], 'timesheets/ril')).toBe(false);
  });

  test('gates project resales behind the dedicated resale view permission', () => {
    expect(hasViewAccess(['projects.resales.view'], 'projects/resales')).toBe(false);
    expect(
      hasViewAccess(['projects.resales.view', 'projects.economics.view'], 'projects/resales'),
    ).toBe(true);
    expect(hasViewAccess(['projects.manage.view'], 'projects/resales')).toBe(false);
  });

  test('requires project list and advanced-data permissions for project details', () => {
    expect(hasViewAccess(['projects.manage.view'], 'projects/detail')).toBe(false);
    expect(hasViewAccess(['projects.details.view'], 'projects/detail')).toBe(false);
    expect(
      hasViewAccess(['projects.manage.view', 'projects.details.view'], 'projects/detail'),
    ).toBe(true);
    expect(
      hasViewAccess(['projects.manage_all.view', 'projects.details.view'], 'projects/detail'),
    ).toBe(true);
  });

  test('exposes the same combined project-detail predicate for row navigation', () => {
    expect(canViewProjectDetails(['projects.manage.view', 'projects.details.view'])).toBe(true);
    expect(canViewProjectDetails(['projects.manage.view'])).toBe(false);
    expect(canViewProjectDetails(['projects.details.view'])).toBe(false);
  });

  test('allows administration/user-management with either base or all-scope view', () => {
    expect(
      hasViewAccess(['administration.user_management.view'], 'administration/user-management'),
    ).toBe(true);
    expect(
      hasViewAccess(['administration.user_management_all.view'], 'administration/user-management'),
    ).toBe(true);
  });

  test('does not allow administration/user-management with non-view all-scope permission', () => {
    expect(
      hasViewAccess(
        ['administration.user_management_all.update'],
        'administration/user-management',
      ),
    ).toBe(false);
  });
});

describe('VIEW_PERMISSION_MAP', () => {
  test('every mapped permission is a known permission in ALL_PERMISSIONS', () => {
    for (const [view, perm] of Object.entries(VIEW_PERMISSION_MAP)) {
      expect(ALL_PERMISSIONS).toContain(perm);
      expect(typeof view).toBe('string');
    }
  });

  test('all mapped permissions are .view actions', () => {
    for (const perm of Object.values(VIEW_PERMISSION_MAP)) {
      expect(perm.endsWith('.view')).toBe(true);
    }
  });
});
