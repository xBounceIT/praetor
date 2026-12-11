// Checked by tsc in the lint job. These contracts have no runtime counterpart.
import type { KnownPermission, KnownUserRole, Permission, UserRole } from '../types';

const builtInRoles: KnownUserRole[] = ['admin', 'manager', 'user', 'top_manager'];
const roles: UserRole[] = [...builtInRoles, 'custom_role_from_db'];
// @ts-expect-error A misspelled built-in role must not become a known role.
const unknownRole: KnownUserRole = 'amdin';

const builtInPermissions: KnownPermission[] = ['crm.clients.view', 'administration.roles.update'];
const permissions: Permission[] = [...builtInPermissions, 'custom.module.view'];
// @ts-expect-error Unknown resource
const unknownResource: KnownPermission = 'crm.clinets.view';
// @ts-expect-error Unknown action
const unknownAction: KnownPermission = 'crm.clients.view2';

const permissionStrings: string[] = permissions;
void [roles, unknownRole, unknownResource, unknownAction, permissionStrings];
