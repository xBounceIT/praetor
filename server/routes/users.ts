import { APIError } from 'better-auth/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authConfiguration, provisionAuthUser } from '../auth/betterAuth.ts';
import {
  isValidLoginEmail,
  isValidPassword,
  MAX_PASSWORD_LENGTH,
  normalizeLoginEmail,
} from '../auth/config.ts';
import { isPendingOidcSubject, pendingOidcSubject } from '../auth/oidcBinding.ts';
import { withDbTransaction } from '../db/drizzle.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import {
  authenticateToken,
  requireAnyPermission,
  requirePermission,
  requireSessionAuth,
} from '../middleware/auth.ts';
import * as clientsRepo from '../repositories/clientsRepo.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as rolesRepo from '../repositories/rolesRepo.ts';
import * as settingsRepo from '../repositories/settingsRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userAssignmentsRepo from '../repositories/userAssignmentsRepo.ts';
import * as userHourlyCostPeriodsRepo from '../repositories/userHourlyCostPeriodsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import {
  messageResponseSchema,
  standardErrorResponses,
  standardRateLimitedErrorResponses,
} from '../schemas/common.ts';
import { runMutation, mutationHeaders } from '../services/mutation.ts';
import { canReadTrackerEntriesForUser } from '../services/timeEntries.ts';
import {
  canManageAllUsersWithPermissions,
  canViewUserEmailWithPermissions,
  getUserVisibilityScope,
  HR_DETAIL_FIELDS,
  HR_VIEW_PERMISSION_BY_EMPLOYEE_TYPE,
  maskUserResponse,
} from '../services/userVisibility.ts';
import { getAuditChangedFields, getAuditCounts, stageAudit, logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { todayLocalDateOnly } from '../utils/date.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
import { computeAvatarInitials } from '../utils/initials.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import {
  ADMIN_ROLE_ID,
  requestHasPermission as hasPermission,
  TOP_MANAGER_ROLE_ID,
} from '../utils/permissions.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  ensureArrayOfStrings,
  optionalArrayOfStrings,
  optionalDateString,
  optionalEmail,
  optionalLocalizedNonNegativeNumber,
  optionalNonEmptyString,
  requireNonEmptyString,
  validateEnum,
  sameAssignmentIds,
} from '../utils/validation.ts';

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const CONTRACT_TYPES = [
  'permanent',
  'fixed_term',
  'contractor',
  'internship',
  'consultant',
  'other',
] as const;
const EMPLOYMENT_STATUSES = ['active', 'onboarding', 'on_leave', 'terminated'] as const;
const WORK_LOCATIONS = ['office', 'remote', 'hybrid', 'customer_site', 'other'] as const;
const nullableStringSchema = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;
const nullableDateSchema = {
  anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
} as const;
const nullableContractTypeSchema = {
  anyOf: [{ type: 'string', enum: CONTRACT_TYPES }, { type: 'null' }],
} as const;
const nullableEmploymentStatusSchema = {
  anyOf: [{ type: 'string', enum: EMPLOYMENT_STATUSES }, { type: 'null' }],
} as const;
const nullableWorkLocationSchema = {
  anyOf: [{ type: 'string', enum: WORK_LOCATIONS }, { type: 'null' }],
} as const;

const hourlyCostPeriodInputSchema = {
  type: 'object',
  properties: {
    effectiveFrom: nullableDateSchema,
    costPerHour: { type: 'number', minimum: 0 },
  },
  required: ['effectiveFrom', 'costPerHour'],
  additionalProperties: false,
} as const;

const hourlyCostPeriodSchema = {
  type: 'object',
  properties: {
    id: { type: 'number' },
    effectiveFrom: nullableDateSchema,
    effectiveTo: nullableDateSchema,
    costPerHour: { type: 'number' },
  },
  required: ['id', 'effectiveFrom', 'effectiveTo', 'costPerHour'],
} as const;

const userSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    username: { type: 'string' },
    email: { type: 'string' },
    role: { type: 'string' },
    avatarInitials: { type: 'string' },
    costPerHour: { type: 'number' },
    isDisabled: { type: 'boolean' },
    employeeType: { type: 'string', enum: ['app_user', 'internal', 'external'] },
    firstName: nullableStringSchema,
    lastName: nullableStringSchema,
    phone: nullableStringSchema,
    jobTitle: nullableStringSchema,
    department: nullableStringSchema,
    responsibleUserId: nullableStringSchema,
    responsibleUserName: nullableStringSchema,
    employeeCode: nullableStringSchema,
    hireDate: nullableDateSchema,
    terminationDate: nullableDateSchema,
    contractType: nullableContractTypeSchema,
    employmentStatus: nullableEmploymentStatusSchema,
    workLocation: nullableWorkLocationSchema,
    emergencyContactName: nullableStringSchema,
    emergencyContactPhone: nullableStringSchema,
    address: nullableStringSchema,
    notes: nullableStringSchema,
    authMethod: { type: 'string', enum: ['local', 'oidc', 'saml'] },
    authProviderId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    authProviderName: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    hasTopManagerRole: { type: 'boolean' },
    isAdminOnly: { type: 'boolean' },
  },
  required: [
    'id',
    'name',
    'username',
    'email',
    'role',
    'avatarInitials',
    'costPerHour',
    'isDisabled',
    'employeeType',
    'authMethod',
    'authProviderId',
    'authProviderName',
    'hasTopManagerRole',
    'isAdminOnly',
  ],
} as const;

const userRolesSchema = {
  type: 'object',
  properties: {
    roleIds: { type: 'array', items: { type: 'string' } },
    primaryRoleId: { type: 'string' },
  },
  required: ['roleIds', 'primaryRoleId'],
} as const;

// Existing HR forms submit an empty string when clearing an optional date.
const employeeDateInput = {
  anyOf: [...nullableDateSchema.anyOf, { type: 'string', enum: [''] }],
} as const;

const userCreateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string', maxLength: 255 },
    username: { type: 'string', maxLength: 100 },
    password: {
      type: 'string',
      maxLength: MAX_PASSWORD_LENGTH,
      description:
        'Required for local accounts. Blank passwords and published defaults are rejected.',
    },
    authProviderId: { type: 'string', maxLength: 63 },
    authSubject: {
      type: 'string',
      maxLength: 255,
      description:
        'IdP subject. Omit only for OIDC providers with bindOnFirstLogin enabled. SSO users must omit password.',
    },
    ...userRolesSchema.properties,
    role: { type: 'string' },
    email: { type: 'string' },
    costPerHour: { type: 'number' },
    hourlyCostPeriods: { type: 'array', items: hourlyCostPeriodInputSchema, minItems: 1 },
    employeeType: { type: 'string', enum: ['app_user', 'internal', 'external'] },
    firstName: nullableStringSchema,
    lastName: nullableStringSchema,
    phone: nullableStringSchema,
    jobTitle: nullableStringSchema,
    department: nullableStringSchema,
    responsibleUserId: nullableStringSchema,
    employeeCode: nullableStringSchema,
    hireDate: employeeDateInput,
    terminationDate: employeeDateInput,
    contractType: nullableContractTypeSchema,
    employmentStatus: nullableEmploymentStatusSchema,
    workLocation: nullableWorkLocationSchema,
    emergencyContactName: nullableStringSchema,
    emergencyContactPhone: nullableStringSchema,
    address: nullableStringSchema,
    notes: nullableStringSchema,
  },
  required: ['name'],
} as const;

const userUpdateBodySchema = {
  type: 'object',
  properties: {
    ...userRolesSchema.properties,
    expectedHr: {
      type: 'object',
      additionalProperties: nullableStringSchema,
      description:
        'Original values of precisely the edited HR fields, including null. Use with Idempotency-Key for HR profile edits only.',
    },
    expectedHourlyCostPeriods: {
      type: 'array',
      items: hourlyCostPeriodInputSchema,
      minItems: 1,
      description: 'Full original calendar including the baseline. Required for keyed rate edits.',
    },
    name: { type: 'string' },
    expectedName: {
      type: 'string',
      description:
        'Original display name for a rename. A mismatch returns 409 without applying the edit.',
    },
    isDisabled: { type: 'boolean' },
    costPerHour: { type: 'number' },
    hourlyCostPeriods: { type: 'array', items: hourlyCostPeriodInputSchema, minItems: 1 },
    role: { type: 'string' },
    email: { type: 'string' },
    firstName: nullableStringSchema,
    lastName: nullableStringSchema,
    phone: nullableStringSchema,
    jobTitle: nullableStringSchema,
    department: nullableStringSchema,
    responsibleUserId: nullableStringSchema,
    employeeCode: nullableStringSchema,
    hireDate: employeeDateInput,
    terminationDate: employeeDateInput,
    contractType: nullableContractTypeSchema,
    employmentStatus: nullableEmploymentStatusSchema,
    workLocation: nullableWorkLocationSchema,
    emergencyContactName: nullableStringSchema,
    emergencyContactPhone: nullableStringSchema,
    address: nullableStringSchema,
    notes: nullableStringSchema,
  },
} as const;

const responsibleUserOptionSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    username: { type: 'string' },
    avatarInitials: { type: 'string' },
  },
  required: ['id', 'name', 'username', 'avatarInitials'],
} as const;

const assignmentIdProperties = {
  clientIds: { type: 'array', items: { type: 'string' } },
  projectIds: { type: 'array', items: { type: 'string' } },
  taskIds: { type: 'array', items: { type: 'string' } },
} as const;

const assignmentsSchema = {
  type: 'object',
  properties: {
    ...assignmentIdProperties,
    cascadeClientIds: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Clients assigned through projects only. Returned to HR assignment editors who request client sources.',
    },
    taskDetails: {
      type: 'array',
      description: 'Included when includeTaskDetails is true. Rows cover current task assignments.',
      items: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          assignmentSource: {
            type: 'string',
            enum: ['manual', 'top_manager_auto', 'project_cascade'],
          },
          time: {
            type: 'object',
            nullable: true,
            description:
              'Non-placeholder entries linked by task ID for the selected user. Null when there are no matching entries or Tracker access is unavailable.',
            properties: {
              loggedHours: { type: 'number' },
              entryCount: { type: 'integer' },
              lastEntryDate: { type: 'string', format: 'date' },
            },
            required: ['loggedHours', 'entryCount', 'lastEntryDate'],
          },
        },
        required: ['taskId', 'assignmentSource', 'time'],
      },
    },
  },
  required: ['clientIds', 'projectIds', 'taskIds'],
} as const;

const trackerCatalogsSchema = {
  type: 'object',
  properties: {
    clients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          isDisabled: { type: 'boolean' },
        },
        required: ['id', 'name', 'isDisabled'],
      },
    },
    projects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          clientId: { type: 'string' },
          description: nullableStringSchema,
          isDisabled: { type: 'boolean' },
          billingType: { type: 'string' },
          billingFrequency: { type: 'string' },
        },
        required: ['id', 'name', 'clientId', 'isDisabled', 'billingType', 'billingFrequency'],
      },
    },
    projectTasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          projectId: { type: 'string' },
          description: nullableStringSchema,
          isDisabled: { type: 'boolean' },
        },
        required: ['id', 'name', 'projectId', 'isDisabled'],
      },
    },
  },
  required: ['clients', 'projects', 'projectTasks'],
} as const;

const assignmentsUpdateBodySchema = {
  type: 'object',
  properties: {
    ...assignmentIdProperties,
    expectedAssignments: {
      type: 'object',
      description:
        'Previously loaded IDs for each edited group. A stale group returns 409. Unchanged associations retain their source.',
      properties: assignmentIdProperties,
    },
  },
} as const;

type AssignmentGroups = Partial<Record<keyof typeof assignmentIdProperties, string[]>>;
const assignmentGroupKeys = ['clientIds', 'projectIds', 'taskIds'] as const;

const parseRoleAssignment = (ids: unknown, primary: unknown) => {
  const roles = ensureArrayOfStrings(ids, 'roleIds');
  if (!roles.ok) return roles;
  if (!roles.value.length) return { ok: false, message: 'roleIds must not be empty' } as const;
  const selected = requireNonEmptyString(primary, 'primaryRoleId');
  if (!selected.ok) return selected;
  if (!roles.value.includes(selected.value)) {
    return { ok: false, message: 'primaryRoleId must be included in roleIds' } as const;
  }
  return { ok: true, roleIds: roles.value, primaryRoleId: selected.value } as const;
};

const validateRoleIds = async (ids: string[]) => {
  const found = await rolesRepo.findExistingIds(ids);
  const missing = ids.filter((id) => !found.has(id));
  return missing.length ? `Invalid role(s): ${missing.join(', ')}` : null;
};

const canManageAllUsers = (request: FastifyRequest) =>
  canManageAllUsersWithPermissions(request.user?.permissions);

const canViewTargetUserAssignments = async (request: FastifyRequest, targetUserId: string) => {
  if (request.user?.id === targetUserId) return true;

  const hasAssignmentPermission =
    hasPermission(request, 'timesheets.tracker.view') ||
    hasPermission(request, 'hr.employee_assignments.update');

  if (!hasAssignmentPermission) return false;
  if (canManageAllUsers(request)) return true;

  return usersRepo.canManageUser(targetUserId, request.user?.id ?? '');
};

const mergeById = <T extends { id: string }>(items: T[], extraItems: Iterable<T>) => {
  const seen = new Set(items.map((item) => item.id));
  const merged = [...items];
  for (const item of extraItems) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
};

const uniqueMissingIds = (ids: string[], existingIds: Set<string>) =>
  Array.from(new Set(ids.filter((id) => !existingIds.has(id))));

const USER_MANAGEMENT_CREATE_PERMISSION = 'administration.user_management.create';
const USER_MANAGEMENT_DELETE_PERMISSION = 'administration.user_management.delete';
const HR_EXTERNAL_CREATE_PERMISSION = 'hr.external.create';
const HR_EXTERNAL_DELETE_PERMISSION = 'hr.external.delete';

const CREATE_PERM_BY_EMPLOYEE_TYPE: Record<usersRepo.EmployeeType, string> = {
  app_user: USER_MANAGEMENT_CREATE_PERMISSION,
  internal: USER_MANAGEMENT_CREATE_PERMISSION,
  external: HR_EXTERNAL_CREATE_PERMISSION,
};

const UPDATE_PERM_BY_EMPLOYEE_TYPE: Record<usersRepo.EmployeeType, string> = {
  app_user: 'administration.user_management.update',
  internal: 'hr.internal.update',
  external: 'hr.external.update',
};

const DELETE_PERM_BY_EMPLOYEE_TYPE: Record<usersRepo.EmployeeType, string> = {
  app_user: USER_MANAGEMENT_DELETE_PERMISSION,
  internal: USER_MANAGEMENT_DELETE_PERMISSION,
  external: HR_EXTERNAL_DELETE_PERMISSION,
};

const HR_UPDATE_PERM_BY_EMPLOYEE_TYPE: Record<usersRepo.EmployeeType, string> = {
  app_user: 'hr.internal.update',
  internal: 'hr.internal.update',
  external: 'hr.external.update',
};

const canViewHrDetailsFor = (request: FastifyRequest, employeeType: usersRepo.EmployeeType) =>
  hasPermission(request, HR_VIEW_PERMISSION_BY_EMPLOYEE_TYPE[employeeType]);

const canUpdateHrDetailsFor = (request: FastifyRequest, employeeType: usersRepo.EmployeeType) =>
  hasPermission(request, HR_UPDATE_PERM_BY_EMPLOYEE_TYPE[employeeType]);

const canViewEmailFor = (request: FastifyRequest, user: usersRepo.UserListRow) =>
  canViewUserEmailWithPermissions(request.user?.permissions, user.employeeType);

const maskUserForRequest = (request: FastifyRequest, user: usersRepo.UserListRow) =>
  maskUserResponse(user, {
    canViewCosts: canViewCostFor(request, user.id),
    canViewEmails: canViewEmailFor(request, user),
    canViewHrDetails: canViewHrDetailsFor(request, user.employeeType),
  });

// Cost visibility per row — the two scopes are strictly independent:
//   - own row    → hr.costs.view       (personal-scope, read-only counterpart of hr.costs.update)
//   - other row  → hr.costs_all.view   (others-scope, intentionally does NOT subsume own)
// A role wanting to see every user's cost must hold BOTH grants; the default
// manager/top_manager roles do (see migration 0055).
const canViewCostFor = (request: FastifyRequest, targetUserId: string | null | undefined) => {
  if (!targetUserId) return false;
  if (targetUserId === request.user?.id) return hasPermission(request, 'hr.costs.view');
  return hasPermission(request, 'hr.costs_all.view');
};

const parseNullableHrEnum = <T extends string>(
  value: unknown,
  allowedValues: readonly T[],
  fieldName: string,
): { ok: true; value: T | null } | { ok: false; message: string } => {
  if (value === null || value === '') return { ok: true, value: null };
  const result = validateEnum(value, allowedValues, fieldName);
  if (!result.ok) return result;
  return { ok: true, value: result.value };
};

type HourlyCostPeriodsParseResult =
  | { ok: true; value: userHourlyCostPeriodsRepo.HourlyCostPeriodInput[] }
  | { ok: false; message: string };

const parseHourlyCostPeriods = (value: unknown): HourlyCostPeriodsParseResult => {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, message: 'hourlyCostPeriods must contain at least one period' };
  }

  const periods: userHourlyCostPeriodsRepo.HourlyCostPeriodInput[] = [];
  const effectiveDates = new Set<string>();
  let baselineCount = 0;

  for (const [index, rawPeriod] of value.entries()) {
    if (rawPeriod === null || typeof rawPeriod !== 'object' || Array.isArray(rawPeriod)) {
      return { ok: false, message: `hourlyCostPeriods[${index}] must be an object` };
    }
    const period = rawPeriod as Record<string, unknown>;
    const dateResult = optionalDateString(
      period.effectiveFrom,
      `hourlyCostPeriods[${index}].effectiveFrom`,
    );
    if (!dateResult.ok) return dateResult;
    const costResult = optionalLocalizedNonNegativeNumber(
      period.costPerHour,
      `hourlyCostPeriods[${index}].costPerHour`,
    );
    if (!costResult.ok) return costResult;
    if (costResult.value === null) {
      return {
        ok: false,
        message: `hourlyCostPeriods[${index}].costPerHour is required`,
      };
    }

    if (dateResult.value === null) {
      baselineCount += 1;
    } else {
      if (effectiveDates.has(dateResult.value)) {
        return { ok: false, message: 'hourlyCostPeriods contains duplicate effective dates' };
      }
      effectiveDates.add(dateResult.value);
    }
    periods.push({
      effectiveFrom: dateResult.value,
      costPerHour: costResult.value,
    });
  }

  if (baselineCount !== 1) {
    return {
      ok: false,
      message: 'hourlyCostPeriods must contain exactly one baseline period',
    };
  }

  periods.sort((left, right) => {
    if (left.effectiveFrom === null) return -1;
    if (right.effectiveFrom === null) return 1;
    return left.effectiveFrom.localeCompare(right.effectiveFrom);
  });
  return { ok: true, value: periods };
};

const parseHrDetails = (
  body: Record<string, unknown>,
): { ok: true; fields: usersRepo.UserHrFields } | { ok: false; message: string } => {
  const fields: usersRepo.UserHrFields = {};
  const stringFields = [
    'firstName',
    'lastName',
    'phone',
    'jobTitle',
    'department',
    'responsibleUserId',
    'employeeCode',
    'emergencyContactName',
    'emergencyContactPhone',
    'address',
    'notes',
  ] as const;

  for (const field of stringFields) {
    if (!Object.hasOwn(body, field)) continue;
    const result = optionalNonEmptyString(body[field], field);
    if (!result.ok) return { ok: false, message: result.message };
    fields[field] = result.value;
  }

  if (Object.hasOwn(body, 'hireDate')) {
    const result = optionalDateString(body.hireDate, 'hireDate');
    if (!result.ok) return { ok: false, message: result.message };
    fields.hireDate = result.value;
  }

  if (Object.hasOwn(body, 'terminationDate')) {
    const result = optionalDateString(body.terminationDate, 'terminationDate');
    if (!result.ok) return { ok: false, message: result.message };
    fields.terminationDate = result.value;
  }

  if (
    fields.hireDate !== undefined &&
    fields.terminationDate !== undefined &&
    fields.hireDate &&
    fields.terminationDate &&
    fields.hireDate > fields.terminationDate
  ) {
    return { ok: false, message: 'hireDate must be on or before terminationDate' };
  }

  if (Object.hasOwn(body, 'contractType')) {
    const result = parseNullableHrEnum(body.contractType, CONTRACT_TYPES, 'contractType');
    if (!result.ok) return { ok: false, message: result.message };
    fields.contractType = result.value;
  }

  if (Object.hasOwn(body, 'employmentStatus')) {
    const result = parseNullableHrEnum(
      body.employmentStatus,
      EMPLOYMENT_STATUSES,
      'employmentStatus',
    );
    if (!result.ok) return { ok: false, message: result.message };
    fields.employmentStatus = result.value;
  }

  if (Object.hasOwn(body, 'workLocation')) {
    const result = parseNullableHrEnum(body.workLocation, WORK_LOCATIONS, 'workLocation');
    if (!result.ok) return { ok: false, message: result.message };
    fields.workLocation = result.value;
  }

  return { ok: true, fields };
};

const hasHrDetailPatch = (fields: usersRepo.UserHrFields) =>
  HR_DETAIL_FIELDS.some((field) => fields[field] !== undefined);

const hasNonEmptyHrDetailPatch = (fields: usersRepo.UserHrFields) =>
  HR_DETAIL_FIELDS.some((field) => fields[field] !== undefined && fields[field] !== null);

const getHrDateRangeError = (
  fields: usersRepo.UserHrFields,
  current?: Pick<usersRepo.UserListRow, 'hireDate' | 'terminationDate'>,
): string | null => {
  const hireDate = fields.hireDate !== undefined ? fields.hireDate : (current?.hireDate ?? null);
  const terminationDate =
    fields.terminationDate !== undefined
      ? fields.terminationDate
      : (current?.terminationDate ?? null);

  if (hireDate && terminationDate && hireDate > terminationDate) {
    return 'hireDate must be on or before terminationDate';
  }
  return null;
};

const getResponsibleUserValidationError = async (
  fields: usersRepo.UserHrFields,
  targetUserId: string,
  currentResponsibleUserId: string | null = null,
  ...executor: [tx?: import('../db/drizzle.ts').DbExecutor]
): Promise<string | null> => {
  if (fields.responsibleUserId === undefined || fields.responsibleUserId === null) return null;
  if (fields.responsibleUserId === targetUserId) {
    return 'responsibleUserId cannot reference the same user';
  }
  if (fields.responsibleUserId === currentResponsibleUserId) return null;
  if (!(await usersRepo.isActiveAppUser(fields.responsibleUserId, ...executor))) {
    return 'responsibleUserId must reference an active app user';
  }
  return null;
};

const getUserUniqueViolationMessage = (err: unknown) => {
  const violation = getUniqueViolation(err);
  if (!violation) return null;
  if (violation.constraint === 'auth_user_email_unique')
    return 'A user with this sign-in email already exists';
  if (violation.constraint === 'idx_users_sso_identity')
    return 'This SSO identity is already assigned';
  if (
    violation.constraint === 'idx_users_employee_code_unique' ||
    violation.detail?.includes('employee_code')
  ) {
    return 'Employee code already exists';
  }
  if (
    violation.constraint === 'users_username_unique' ||
    violation.constraint === 'users_username_key' ||
    violation.constraint === 'idx_users_username_lower_unique' ||
    violation.detail?.includes('(username)') ||
    violation.detail?.includes('(lower(username))')
  ) {
    return 'Username already exists';
  }
  return null;
};

const assignmentScopes = {
  clientIds: { all: 'crm.clients_all.view', filter: 'filterAssignedClientIds' },
  projectIds: {
    all: 'projects.manage_all.view',
    filter: 'filterAssignedProjectIds',
  },
  taskIds: { all: 'projects.tasks_all.view', filter: 'filterAssignedTaskIds' },
} as const;

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - List users
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'administration.user_management.view',
          'administration.user_management_all.view',
          'hr.internal.view',
          'hr.external.view',
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.ril.view',
          'projects.manage.view',
          'projects.manage_all.view',
          'projects.tasks.view',
          'projects.tasks_all.view',
          'hr.work_units.view',
          'hr.work_units_all.view',
        ),
      ],
      schema: {
        tags: ['users'],
        summary: 'List users',
        response: {
          200: { type: 'array', items: userSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { canViewAllUsers: canViewAll, ...managerScope } = getUserVisibilityScope(request);
      const users = canViewAll
        ? await usersRepo.listAllForAdmin()
        : await usersRepo.listScopedForManager(request.user.id, managerScope);

      const visibleCostUserIds = users.reduce<string[]>((ids, user) => {
        if (canViewCostFor(request, user.id)) ids.push(user.id);
        return ids;
      }, []);
      const currentCosts = await userHourlyCostPeriodsRepo.listCostsForDate(
        visibleCostUserIds,
        todayLocalDateOnly(),
      );
      return users.map((user) =>
        maskUserForRequest(request, {
          ...user,
          costPerHour: currentCosts.get(user.id) ?? user.costPerHour,
        }),
      );
    },
  );

  // GET /responsible-options - Active app users eligible as HR responsible users
  fastify.get(
    '/responsible-options',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission(
          'administration.user_management_all.view',
          'administration.user_management.update',
          HR_EXTERNAL_CREATE_PERMISSION,
          'hr.internal.update',
          'hr.external.update',
        ),
      ],
      schema: {
        tags: ['users'],
        summary: 'List responsible user options',
        response: {
          200: { type: 'array', items: responsibleUserOptionSchema },
          ...standardErrorResponses,
        },
      },
    },
    async () => usersRepo.listResponsibleOptions(),
  );

  // GET /:id/hourly-cost-periods - Effective-dated HR cost calendar.
  fastify.get(
    '/:id/hourly-cost-periods',
    {
      onRequest: [authenticateToken, requireAnyPermission('hr.costs.view', 'hr.costs_all.view')],
      schema: {
        tags: ['users'],
        summary: 'List hourly cost periods for a user',
        params: idParamSchema,
        response: {
          200: { type: 'array', items: hourlyCostPeriodSchema },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      if (!canViewCostFor(request, idResult.value)) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.hourly_cost_periods.read.denied',
          entityType: 'user',
          entityId: idResult.value,
        });
      }
      if (!(await usersRepo.findCoreById(idResult.value))) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.hourly_cost_periods.read.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }
      return userHourlyCostPeriodsRepo.listForUser(idResult.value);
    },
  );

  // POST / - Create user (admin only for app_user/internal, manager can create external)
  fastify.post(
    '/',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission(USER_MANAGEMENT_CREATE_PERMISSION, HR_EXTERNAL_CREATE_PERMISSION),
      ],
      // Give identity fields a field-specific error before schema validation.
      preValidation: async (request, reply) => {
        const body = request.body as Record<string, unknown> | null;
        const ids = body?.roleIds;
        if (ids !== undefined && (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')))
          return badRequest(reply, 'roleIds must be an array of strings');
        for (const key of ['role', 'primaryRoleId', 'authProviderId', 'authSubject', 'username']) {
          if (body?.[key] !== undefined && typeof body[key] !== 'string')
            return badRequest(reply, `${key} must be a string`);
        }
      },
      schema: {
        tags: ['users'],
        summary: 'Create user',
        description:
          'For app users send either role or both roleIds and primaryRoleId. The set must be non-empty, contain distinct existing roles and include the primary role. Assigning a set or a single role other than user requires an interactive session, administration.user_management.assign, administration.user_management.update and administration.user_management_all.view in addition to create permission. SSO also requires an interactive session, administration.user_management.sso and administration.authentication.update.',
        body: userCreateBodySchema,
        response: {
          201: userSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as Record<string, unknown>;
      const hourlyCostPeriods = body.hourlyCostPeriods;
      const {
        name,
        username,
        password,
        role,
        email,
        costPerHour,
        employeeType,
        authProviderId,
        authSubject,
      } = body as {
        name: string;
        username?: string;
        password?: string;
        authProviderId?: string;
        authSubject?: string;
        role?: string;
        email?: string;
        costPerHour?: number;
        employeeType?: string;
      };

      const employeeTypeResult:
        | { ok: true; value: usersRepo.EmployeeType }
        | { ok: false; message: string } = employeeType
        ? validateEnum(employeeType, ['app_user', 'internal', 'external'] as const, 'employeeType')
        : { ok: true, value: 'app_user' };
      if (!employeeTypeResult.ok) return badRequest(reply, employeeTypeResult.message);

      const effectiveEmployeeType = employeeTypeResult.value;

      if (!hasPermission(request, CREATE_PERM_BY_EMPLOYEE_TYPE[effectiveEmployeeType])) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.create.denied',
          entityType: 'user',
          details: { secondaryLabel: `employee_type_${effectiveEmployeeType}` },
        });
      }

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return badRequest(reply, nameResult.message);

      const emailResult = optionalEmail(email, 'email');
      if (!emailResult.ok) return badRequest(reply, emailResult.message);

      // Validate `costPerHour` regardless of permission so malformed input still
      // returns 400 — matches the pre-split contract. The permission gate only
      // decides whether the validated value is *applied* to the new row.
      if (costPerHour !== undefined && hourlyCostPeriods !== undefined) {
        return badRequest(reply, 'costPerHour and hourlyCostPeriods cannot be submitted together');
      }
      const costPerHourResult = optionalLocalizedNonNegativeNumber(costPerHour, 'costPerHour');
      if (!costPerHourResult.ok) return badRequest(reply, costPerHourResult.message);

      let parsedHourlyCostPeriods: userHourlyCostPeriodsRepo.HourlyCostPeriodInput[] | undefined;
      if (hourlyCostPeriods !== undefined) {
        const periodsResult = parseHourlyCostPeriods(hourlyCostPeriods);
        if (!periodsResult.ok) return badRequest(reply, periodsResult.message);
        parsedHourlyCostPeriods = periodsResult.value;
      }

      const canApplyCost = hasPermission(request, 'hr.costs_all.update');
      if (parsedHourlyCostPeriods && !canApplyCost) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.hourly_cost_periods.create.denied',
          entityType: 'user',
        });
      }
      const appliedHourlyCostPeriods = parsedHourlyCostPeriods ?? [
        {
          effectiveFrom: null,
          costPerHour: canApplyCost ? (costPerHourResult.value ?? 0) : 0,
        },
      ];
      const currentCostPerHour = userHourlyCostPeriodsRepo.resolveCostForDate(
        appliedHourlyCostPeriods,
        todayLocalDateOnly(),
      );
      const hrDetailsResult = parseHrDetails(body);
      if (!hrDetailsResult.ok) return badRequest(reply, hrDetailsResult.message);
      const hasNonEmptyHrDetails = hasNonEmptyHrDetailPatch(hrDetailsResult.fields);
      const hasInternalEmail = effectiveEmployeeType === 'internal' && emailResult.value !== null;
      const canApplyHrDetails =
        effectiveEmployeeType === 'external' ||
        canUpdateHrDetailsFor(request, effectiveEmployeeType);
      const dateRangeError = getHrDateRangeError(hrDetailsResult.fields);
      if (dateRangeError) return badRequest(reply, dateRangeError);
      if ((hasNonEmptyHrDetails || hasInternalEmail) && !canApplyHrDetails) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.create.denied',
          entityType: 'user',
          details: { secondaryLabel: `employee_type_${effectiveEmployeeType}` },
        });
      }
      const hrDetails = canApplyHrDetails ? hrDetailsResult.fields : {};

      let usernameValue: string;
      let loginEmail: string | undefined;
      let authMethod: usersRepo.AuthMethod = 'local';
      let authIssuer: string | undefined;
      let roleValue: string;
      let assignedRoleIds: string[] | undefined;
      const hasRoleSet = body.roleIds !== undefined || body.primaryRoleId !== undefined;

      if (effectiveEmployeeType === 'internal' || effectiveEmployeeType === 'external') {
        if (authProviderId !== undefined || authSubject !== undefined) {
          return badRequest(reply, 'Only app users can sign in');
        }
        if (hasRoleSet) return badRequest(reply, 'Only app users can be assigned roles');
        usernameValue = generatePrefixedId('emp');
        roleValue = 'user';
      } else {
        const usernameResult = requireNonEmptyString(username, 'username');
        if (!usernameResult.ok) return badRequest(reply, usernameResult.message);
        usernameValue = usernameResult.value;

        loginEmail = normalizeLoginEmail(emailResult.value ?? '');
        if (!isValidLoginEmail(loginEmail)) return badRequest(reply, 'A sign-in email is required');
        if (authProviderId !== undefined || authSubject !== undefined) {
          if (
            request.auth?.source !== 'session' ||
            !hasPermission(request, 'administration.user_management.sso') ||
            !hasPermission(request, 'administration.authentication.update')
          ) {
            return reply
              .code(403)
              .send({ error: 'Insufficient permissions to bind an SSO identity' });
          }
          const provider = authConfiguration().providers.find(({ id }) => id === authProviderId);
          if (!provider || password !== undefined) {
            return badRequest(reply, 'Select a configured provider and omit the password');
          }
          if (
            authSubject === undefined &&
            provider.protocol === 'oidc' &&
            provider.bindOnFirstLogin
          ) {
            if (normalizeLoginEmail(usernameValue) === loginEmail)
              return badRequest(reply, 'The SSO username must differ from the sign-in email');
          } else if (
            !authSubject?.trim() ||
            (provider.protocol === 'oidc' && isPendingOidcSubject(authSubject))
          ) {
            return badRequest(reply, 'Enter the IdP subject');
          }
          authMethod = provider.protocol;
          authIssuer = provider.issuer;
        } else if (typeof password !== 'string' || !isValidPassword(password)) {
          return badRequest(
            reply,
            `Choose a nonblank password of up to ${MAX_PASSWORD_LENGTH} characters. Avoid published defaults.`,
          );
        }

        // An unassigned user is outside a scoped editor's reach. Keep the default
        // role for create-only callers, but guard both assignment formats equally.
        if (
          (hasRoleSet || (role !== undefined && role.trim() !== 'user')) &&
          (request.auth?.source !== 'session' ||
            !hasPermission(request, 'administration.user_management.assign') ||
            !hasPermission(request, 'administration.user_management.update') ||
            !hasPermission(request, 'administration.user_management_all.view'))
        ) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Insufficient permissions to assign user roles',
            action: 'user.create.denied',
            entityType: 'user',
            details: { secondaryLabel: 'role_assignment_denied' },
          });
        }
        if (hasRoleSet) {
          if (role !== undefined) return badRequest(reply, 'Use either role or a role set');
          const assignment = parseRoleAssignment(body.roleIds, body.primaryRoleId);
          if (!assignment.ok) return badRequest(reply, assignment.message);
          assignedRoleIds = assignment.roleIds;
          if (new Set(assignedRoleIds).size !== assignedRoleIds.length)
            return badRequest(reply, 'roleIds must contain distinct roles');
          const error = await validateRoleIds(assignedRoleIds);
          if (error) return badRequest(reply, error);
          roleValue = assignment.primaryRoleId;
        } else {
          const roleResult = requireNonEmptyString(role, 'role');
          if (!roleResult.ok) return badRequest(reply, roleResult.message);
          roleValue = roleResult.value;
          if (!(await rolesRepo.findById(roleValue))) return badRequest(reply, 'Invalid role');
        }
        if (await usersRepo.existsByUsername(usernameValue))
          return badRequest(reply, 'Username already exists');
      }

      const effectiveRoleIds = assignedRoleIds ?? [roleValue];
      const avatarInitials = computeAvatarInitials(nameResult.value);
      const id = generatePrefixedId('u');
      const responsibleUserError = await getResponsibleUserValidationError(hrDetails, id);
      if (responsibleUserError) return badRequest(reply, responsibleUserError);
      const responsibleUserName = hrDetails.responsibleUserId
        ? ((await usersRepo.findById(hrDetails.responsibleUserId))?.name ?? null)
        : null;

      try {
        // Keep the account, roles, settings and top-manager assignments atomic.
        await withDbTransaction(async (tx) => {
          await usersRepo.insertUser(
            {
              id,
              name: nameResult.value,
              username: usernameValue,
              authMethod,
              authProviderId,
              authSubject:
                authMethod === 'oidc' ? (authSubject ?? pendingOidcSubject(id)) : authSubject,
              authIssuer,
              role: roleValue,
              avatarInitials,
              costPerHour: currentCostPerHour,
              isDisabled: false,
              employeeType: effectiveEmployeeType,
              ...hrDetails,
            },
            tx,
          );
          if (loginEmail) {
            await provisionAuthUser(
              { id, name: nameResult.value, email: loginEmail, password },
              tx,
            );
          }
          await userHourlyCostPeriodsRepo.replaceForUser(id, appliedHourlyCostPeriods, tx);

          // Keep user_roles in sync with users.role (primary/default role).
          await Promise.all([
            assignedRoleIds
              ? usersRepo.replaceUserRolesAndSetPrimary(id, assignedRoleIds, roleValue, tx)
              : usersRepo.addUserRole(id, roleValue, tx),
            settingsRepo.upsertForUser(
              id,
              {
                fullName: nameResult.value,
                email: emailResult.value || '',
                language: null,
              },
              tx,
            ),
          ]);

          if (effectiveRoleIds.includes(TOP_MANAGER_ROLE_ID)) {
            await userAssignmentsRepo.syncTopManagerAssignmentsForUser(id, tx);
          }
        });

        await logAudit({
          request,
          action: 'user.created',
          entityType: 'user',
          entityId: id,
          details: {
            targetLabel: nameResult.value,
            secondaryLabel: usernameValue,
            counts: getAuditCounts({ roles: effectiveRoleIds.length }),
            toValue: roleValue,
          },
        });
        const createdUser: usersRepo.UserListRow = {
          id,
          name: nameResult.value,
          username: usernameValue,
          email: emailResult.value || '',
          role: roleValue,
          avatarInitials,
          // Mirror maskUserResponse's view-based mask used by GET / and PUT:
          // a caller without hr.costs_all.view always sees 0 in the response,
          // matching what a subsequent GET would return for the same row.
          // Personal-scope `hr.costs.view` is deliberately NOT consulted here:
          // the newly-created user is, by construction, never the caller, so
          // the self-only personal-scope view can never apply on this branch.
          costPerHour:
            hasPermission(request, 'hr.costs_all.view') && canApplyCost ? currentCostPerHour : 0,
          isDisabled: false,
          employeeType: effectiveEmployeeType,
          ...hrDetails,
          department: hrDetails.department ?? null,
          responsibleUserName,
          authMethod,
          authProviderId: authProviderId ?? null,
          authProviderName: authProviderId ?? null,
          hasTopManagerRole: effectiveRoleIds.includes(TOP_MANAGER_ROLE_ID),
          isAdminOnly: effectiveRoleIds.length === 1 && roleValue === ADMIN_ROLE_ID,
        };

        return reply.code(201).send(maskUserForRequest(request, createdUser));
      } catch (err) {
        if (err instanceof APIError && err.status === 'BAD_REQUEST') {
          return badRequest(reply, 'A user with this sign-in email already exists');
        }
        const uniqueMessage = getUserUniqueViolationMessage(err);
        if (uniqueMessage) return badRequest(reply, uniqueMessage);
        throw err;
      }
    },
  );

  // DELETE /:id - Delete user (admin can delete app/internal, external delete can delete external)
  fastify.delete(
    '/:id',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission(USER_MANAGEMENT_DELETE_PERMISSION, HR_EXTERNAL_DELETE_PERMISSION),
      ],
      schema: {
        tags: ['users'],
        summary: 'Delete user',
        description:
          'Requires delete permission for the target employee type. Callers without administration.user_management_all.view must manage the target through a shared work unit.',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };

      if (id === request.user?.id) {
        return badRequest(reply, 'Cannot delete your own account');
      }

      const user = await usersRepo.findCoreById(id);
      if (!user) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.delete.not_found',
          entityType: 'user',
          entityId: id,
        });
      }

      if (!hasPermission(request, DELETE_PERM_BY_EMPLOYEE_TYPE[user.employeeType])) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.delete.denied',
          entityType: 'user',
          entityId: id,
          details: { secondaryLabel: `employee_type_${user.employeeType}` },
        });
      }

      if (
        !hasPermission(request, 'administration.user_management_all.view') &&
        !(await usersRepo.canManageUser(id, request.user?.id ?? ''))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.delete.denied',
          entityType: 'user',
          entityId: id,
          details: { secondaryLabel: 'cannot_manage_user' },
        });
      }

      const deleted = await usersRepo.deleteById(id);

      if (!deleted) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.delete.not_found',
          entityType: 'user',
          entityId: id,
        });
      }

      await logAudit({
        request,
        action: 'user.deleted',
        entityType: 'user',
        entityId: id,
        details: {
          targetLabel: user.name,
          secondaryLabel: user.username,
        },
      });
      return reply.code(204).send();
    },
  );

  // PUT /:id - Update user (admin and manager)
  fastify.put(
    '/:id',
    {
      onRequest: [
        authenticateToken,
        // The hr.costs.* grants are included so a role granted *only* a
        // cost-edit permission (personal `hr.costs.update` for self-edit, or
        // all-scope `hr.costs_all.update` for cross-user edit) can reach
        // this route to update costPerHour. The handler below enforces
        // self-vs-all + cost-only when those are the caller's only relevant
        // grants.
        requireAnyPermission(
          'administration.user_management.update',
          'hr.internal.update',
          'hr.external.update',
          'hr.costs.update',
          'hr.costs_all.update',
        ),
      ],
      schema: {
        tags: ['users'],
        summary: 'Update user',
        headers: mutationHeaders,
        description:
          'Send roleIds and primaryRoleId together instead of role to save the complete role set atomically with account details. Role changes in this payload require an interactive session and both administration.user_management.update and administration.user_management.assign. Other updates follow their field-specific permissions and scope rules. Idempotency-Key applies only to HR fields and hourly rates. Supply expectedHr for changed fields and expectedHourlyCostPeriods for rate changes. Conflicts return 409. Identity and account operations are outside this contract.',
        params: idParamSchema,
        body: userUpdateBodySchema,
        response: {
          200: userSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const body = request.body as Record<string, unknown>;
      const hourlyCostPeriods = body.hourlyCostPeriods;
      const { name, email, isDisabled, costPerHour, role } = body as {
        name?: string;
        email?: string;
        isDisabled?: boolean;
        costPerHour?: number;
        role?: string;
      };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const hasRoleSet = body.roleIds !== undefined || body.primaryRoleId !== undefined;
      const hasRoleChange = role !== undefined || hasRoleSet;
      if (hasRoleChange) {
        await requireSessionAuth(request, reply);
        if (reply.sent) return;
      }

      const fields: usersRepo.UserUpdateFields = {};
      const isSelf = idResult.value === request.user?.id;

      if (name !== undefined) {
        const nameResult = requireNonEmptyString(name, 'name');
        if (!nameResult.ok) return badRequest(reply, nameResult.message);
        fields.name = nameResult.value;
        if (typeof body.expectedName === 'string') fields.expectedName = body.expectedName;
      }

      let costPeriodsToApply: userHourlyCostPeriodsRepo.HourlyCostPeriodInput[] | undefined;
      if (costPerHour !== undefined && hourlyCostPeriods !== undefined) {
        return badRequest(reply, 'costPerHour and hourlyCostPeriods cannot be submitted together');
      }
      if (costPerHour !== undefined || hourlyCostPeriods !== undefined) {
        // Strict self/other split: self-edit needs hr.costs.update; cross-user
        // edit needs hr.costs_all.update.
        const canEditCost = isSelf
          ? hasPermission(request, 'hr.costs.update')
          : hasPermission(request, 'hr.costs_all.update');
        if (canEditCost) {
          if (hourlyCostPeriods !== undefined) {
            const periodsResult = parseHourlyCostPeriods(hourlyCostPeriods);
            if (!periodsResult.ok) return badRequest(reply, periodsResult.message);
            costPeriodsToApply = periodsResult.value;
          } else {
            // Compatibility contract: a legacy scalar write intentionally replaces the
            // effective-dated calendar with one global baseline period. Calendar-aware
            // clients must send hourlyCostPeriods instead (and never both fields).
            const costPerHourResult = optionalLocalizedNonNegativeNumber(
              costPerHour,
              'costPerHour',
            );
            if (!costPerHourResult.ok) return badRequest(reply, costPerHourResult.message);
            costPeriodsToApply = [
              { effectiveFrom: null, costPerHour: costPerHourResult.value ?? 0 },
            ];
          }
          fields.costPerHour = userHourlyCostPeriodsRepo.resolveCostForDate(
            costPeriodsToApply,
            todayLocalDateOnly(),
          );
        } else if (hourlyCostPeriods !== undefined) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Insufficient permissions',
            action: 'user.hourly_cost_periods.update.denied',
            entityType: 'user',
            entityId: idResult.value,
          });
        }
      }

      let validatedEmail: string | null | undefined;
      if (email !== undefined) {
        const emailResult = optionalEmail(email, 'email');
        if (!emailResult.ok) return badRequest(reply, emailResult.message);
        validatedEmail = emailResult.value;
      }

      const hrDetailsResult = parseHrDetails(body);
      if (!hrDetailsResult.ok) return badRequest(reply, hrDetailsResult.message);
      const hrDetails = hrDetailsResult.fields;
      const hasHrDetails = hasHrDetailPatch(hrDetails);

      const targetUser = await usersRepo.findCoreById(idResult.value);
      if (!targetUser) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.update.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }

      const targetEmployeeType = targetUser.employeeType;
      if (hasRoleSet && targetEmployeeType !== 'app_user')
        return badRequest(reply, 'Only app users can be assigned roles');
      const currentRole = targetUser.role;
      const currentName = targetUser.name;
      const currentUsername = targetUser.username;

      // Identity fields (display name, first/last name, email) are owned by the directory for
      // externally-managed users and are overwritten on each sync — reject attempts to set them
      // here so the API enforces the same read-only contract the UI shows (identityReadOnly).
      const managesExternalIdentity =
        name !== undefined ||
        email !== undefined ||
        hrDetails.firstName !== undefined ||
        hrDetails.lastName !== undefined;
      const hasAccountFields = isDisabled !== undefined || hasRoleChange;
      const keyedHrEdit =
        Boolean(request.headers['idempotency-key']) &&
        !hasAccountFields &&
        !managesExternalIdentity;
      // A completed edit must replay even if later edits made the original patch invalid.
      if (!keyedHrEdit) {
        const dateRangeError = getHrDateRangeError(hrDetails, targetUser);
        if (dateRangeError) return badRequest(reply, dateRangeError);
      }
      if (targetUser.authMethod !== 'local' && managesExternalIdentity) {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Name, surname, and email are managed by the external authentication provider',
          action: 'user.update.conflict',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: `auth_method_${targetUser.authMethod}` },
        });
      }

      // Cost-only edit bypass: a role granted just a cost-edit permission
      // (personal `hr.costs.update` for self-edit, or all-scope
      // `hr.costs_all.update` for cross-user edit) can update costPerHour even
      // without the broader per-employee-type update grant — but only when
      // costPerHour is the sole field being touched. Other fields fall through
      // to the standard permission check below. Mirrors the strict self/other
      // split in the costPerHour-applying branch above.
      const hasCostPayload = costPerHour !== undefined || hourlyCostPeriods !== undefined;
      const onlyEditingCost =
        hasCostPayload &&
        name === undefined &&
        email === undefined &&
        isDisabled === undefined &&
        !hasRoleChange &&
        !hasHrDetails;
      const hasCostEditGrant = isSelf
        ? hasPermission(request, 'hr.costs.update')
        : hasPermission(request, 'hr.costs_all.update');
      const isCostOnlyEdit = onlyEditingCost && hasCostEditGrant;
      const hasStandardUpdatePermission = hasPermission(
        request,
        UPDATE_PERM_BY_EMPLOYEE_TYPE[targetEmployeeType],
      );
      const hasHrUpdatePermission = canUpdateHrDetailsFor(request, targetEmployeeType);
      const hasIdentityFields = name !== undefined || email !== undefined;
      const hasIdentityUpdatePermission = hasStandardUpdatePermission || hasHrUpdatePermission;

      if (!isCostOnlyEdit && hasAccountFields && !hasStandardUpdatePermission) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: `employee_type_${targetEmployeeType}` },
        });
      }

      if (!isCostOnlyEdit && hasIdentityFields && !hasIdentityUpdatePermission) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: `employee_type_${targetEmployeeType}` },
        });
      }

      if (!isCostOnlyEdit && hasHrDetails && !hasHrUpdatePermission) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: `employee_type_${targetEmployeeType}` },
        });
      }

      if (hasHrDetails) {
        const responsibleUserError =
          !keyedHrEdit &&
          (await getResponsibleUserValidationError(
            hrDetails,
            idResult.value,
            targetUser.responsibleUserId,
          ));
        if (responsibleUserError) return badRequest(reply, responsibleUserError);
        Object.assign(fields, hrDetails);
      }

      // Cost-only edits also skip the manager-scoping check: the all-scope
      // `hr.costs_all.update` grant is explicitly cross-user by design, so
      // gating it through canManageUser would make the permission half-useful
      // (works for internal/external employees, fails for app_users).
      const appUserHrProfileEdit =
        targetEmployeeType === 'app_user' &&
        !hasAccountFields &&
        (hasIdentityFields || hasHrDetails) &&
        hasHrUpdatePermission;
      if (
        !isCostOnlyEdit &&
        targetEmployeeType === 'app_user' &&
        !appUserHrProfileEdit &&
        !hasPermission(request, 'administration.user_management_all.view') &&
        idResult.value !== request.user?.id &&
        !(await usersRepo.canManageUser(idResult.value, request.user?.id ?? ''))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'cannot_manage_user' },
        });
      }

      // Only ordinary HR profile and calendar edits opt into this contract.
      if (
        body.expectedHr !== undefined ||
        body.expectedHourlyCostPeriods !== undefined ||
        keyedHrEdit
      ) {
        if (!assertAuthenticated(request, reply)) return;
        const key = request.headers['idempotency-key'];
        if (
          typeof key !== 'string' ||
          hasAccountFields ||
          managesExternalIdentity ||
          (!hasHrDetails && !hasCostPayload)
        )
          return badRequest(reply, 'Expected a keyed HR profile or cost edit');
        const target = idResult.value;
        if (
          (hasHrDetails && !canViewHrDetailsFor(request, targetEmployeeType)) ||
          (hasCostPayload && (!costPeriodsToApply || !canViewCostFor(request, target)))
        )
          return reply.code(403).send({ error: 'Insufficient permissions' });
        const prior = parseHrDetails((body.expectedHr ?? {}) as Record<string, unknown>);
        if (!prior.ok) return badRequest(reply, prior.message);
        const keys = HR_DETAIL_FIELDS.filter((field) => hrDetails[field] !== undefined);
        if (
          HR_DETAIL_FIELDS.some(
            (field) => (hrDetails[field] === undefined) !== (prior.fields[field] === undefined),
          )
        )
          return badRequest(
            reply,
            'expectedHr must contain the original values for each edited field',
          );
        if (hasCostPayload !== (body.expectedHourlyCostPeriods !== undefined))
          return badRequest(reply, 'Supply expectedHourlyCostPeriods for cost edits only');
        const previous = hasCostPayload
          ? parseHourlyCostPeriods(body.expectedHourlyCostPeriods)
          : undefined;
        if (previous && !previous.ok) return badRequest(reply, previous.message);
        const original = previous?.value;
        const stale = () =>
          Object.assign(
            new Error('Employee details changed. Reopen the employee and review your changes.'),
            { statusCode: 409 },
          );
        const read = async (tx: import('../db/drizzle.ts').DbExecutor) => {
          if (!(await usersRepo.lockById(target, tx)))
            throw Object.assign(new Error('User not found'), { statusCode: 404 });
          const row = await usersRepo.findById(target, tx);
          if (!row || row.employeeType !== targetEmployeeType) throw stale();
          return row;
        };
        type Result = { row: usersRepo.UserListRow; publish?: () => Promise<void> };
        const result = await runMutation<Result>({
          userId: request.user.id,
          key,
          action: 'hr.employee.edit',
          input: {
            target,
            targetEmployeeType,
            details: { ...hrDetails },
            expected: { ...prior.fields },
            periods: costPeriodsToApply ?? null,
            original: original ?? null,
          },
          execute: async (tx) => {
            const current = await read(tx);
            if (
              keys.some((field) => (current[field] ?? null) !== prior.fields[field]) ||
              getHrDateRangeError(hrDetails, current)
            )
              throw stale();
            if (
              original &&
              JSON.stringify(original) !==
                JSON.stringify(await userHourlyCostPeriodsRepo.listInputsForUser(target, tx))
            )
              throw stale();
            const managerError = await getResponsibleUserValidationError(
              hrDetails,
              target,
              current.responsibleUserId,
              tx,
            );
            if (managerError) throw Object.assign(new Error(managerError), { statusCode: 400 });
            if (!(await usersRepo.updateUserDynamic(target, fields, tx))) throw stale();
            if (costPeriodsToApply) {
              await userHourlyCostPeriodsRepo.replaceForUser(target, costPeriodsToApply, tx);
              await userHourlyCostPeriodsRepo.recalculateTimeEntries(target, tx);
            }
            const row = await usersRepo.findById(target, tx);
            if (!row) throw stale();
            const publish = await stageAudit(tx, {
              request,
              action: 'user.updated',
              entityType: 'user',
              entityId: target,
              details: {
                targetLabel: row.name,
                changedFields: [...keys, ...(costPeriodsToApply ? ['hourlyCostPeriods'] : [])],
              },
            });
            return { value: { row, publish }, resourceId: target };
          },
          replay: async (tx) => ({ row: await read(tx) }),
        }).catch((error: unknown) => {
          const message = getUserUniqueViolationMessage(error);
          if (message) throw Object.assign(new Error(message), { statusCode: 400 });
          throw error;
        });
        if (!result.replayed) await result.value.publish?.();
        return maskUserForRequest(request, result.value.row);
      }
      let roleSet: { roleIds: string[]; primaryRoleId: string } | undefined;
      if (hasRoleChange) {
        if (idResult.value === request.user?.id) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Cannot change your own role',
            action: 'user.update.denied',
            entityType: 'user',
            entityId: idResult.value,
            details: { secondaryLabel: 'self_role_change_forbidden' },
          });
        }
        if (
          !hasPermission(request, 'administration.user_management.update') ||
          !hasPermission(request, 'administration.user_management.assign')
        )
          return reply.code(403).send({ error: 'User role assignment permission required' });
        if (hasRoleSet) {
          if (role !== undefined) return badRequest(reply, 'Use either role or a role set');
          const assignment = parseRoleAssignment(body.roleIds, body.primaryRoleId);
          if (!assignment.ok) return badRequest(reply, assignment.message);
          const error = await validateRoleIds(assignment.roleIds);
          if (error) return badRequest(reply, error);
          roleSet = assignment;
        } else {
          const roleResult = requireNonEmptyString(role, 'role');
          if (!roleResult.ok) return badRequest(reply, roleResult.message);
          if (!(await rolesRepo.findById(roleResult.value)))
            return badRequest(reply, 'Invalid role');
          fields.role = roleResult.value;
        }
      }

      if (idResult.value === request.user?.id && isDisabled === true) {
        return badRequest(reply, 'Cannot disable your own account');
      }

      if (isDisabled !== undefined) fields.isDisabled = isDisabled;

      const hasFieldUpdates = Object.keys(fields).length > 0;

      if (!hasFieldUpdates && !roleSet && email === undefined) {
        return badRequest(reply, 'No fields to update');
      }

      const needsSettingsUpsert = fields.name !== undefined || validatedEmail !== undefined;
      const settingsEmailPatch = email !== undefined ? (validatedEmail ?? '') : null;

      // Read back the saved profile before committing so a failed read rolls back all writes.
      let fullUser: usersRepo.UserListRow | null;
      try {
        fullUser = await withDbTransaction(async (tx) => {
          if (
            (costPeriodsToApply || (roleSet && !hasFieldUpdates)) &&
            !(await usersRepo.lockById(idResult.value, tx))
          ) {
            return null;
          }
          if (hasFieldUpdates) {
            const row = await usersRepo.updateUserDynamic(idResult.value, fields, tx);
            if (!row && fields.expectedName !== undefined) {
              throw Object.assign(
                new Error('The user name changed. Reload the page and review your changes.'),
                { statusCode: 409 },
              );
            }
            if (!row) return null;
            if (isDisabled === true) await usersRepo.revokeUserCredentials(idResult.value, tx);
          }
          if (roleSet) {
            await usersRepo.replaceUserRolesAndSetPrimary(
              idResult.value,
              roleSet.roleIds,
              roleSet.primaryRoleId,
              tx,
            );
          } else if (fields.role !== undefined) {
            await usersRepo.replaceUserRoles(idResult.value, [fields.role], tx);
          }
          if (hasRoleChange) {
            await userAssignmentsRepo.syncTopManagerAssignmentsForUser(idResult.value, tx);
          }
          if (needsSettingsUpsert) {
            await settingsRepo.upsertForUser(
              idResult.value,
              {
                fullName: fields.name ?? null,
                email: settingsEmailPatch,
                language: null,
              },
              tx,
            );
          }
          if (costPeriodsToApply) {
            await userHourlyCostPeriodsRepo.replaceForUser(idResult.value, costPeriodsToApply, tx);
            await userHourlyCostPeriodsRepo.recalculateTimeEntries(idResult.value, tx);
          }
          const updated = await usersRepo.findById(idResult.value, tx);
          if (!updated) throw Object.assign(new Error('User not found'), { statusCode: 404 });
          return updated;
        });
      } catch (err) {
        const uniqueMessage = getUserUniqueViolationMessage(err);
        if (uniqueMessage) return badRequest(reply, uniqueMessage);
        throw err;
      }

      if (!fullUser) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.update.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }

      const changedFields = getAuditChangedFields({
        name: fields.name,
        email: email !== undefined ? (validatedEmail ?? '') : undefined,
        isDisabled: fields.isDisabled,
        // Mirror the write-side gate: `fields.costPerHour` is set only when the
        // caller had permission to apply it (self + personal/all scope, or other
        // user + all scope). Anything else was silently dropped above, so it must
        // not appear in the audit diff either.
        costPerHour: fields.costPerHour,
        hourlyCostPeriods: costPeriodsToApply ? costPeriodsToApply.length : undefined,
        role: roleSet?.primaryRoleId ?? fields.role,
        firstName: fields.firstName,
        lastName: fields.lastName,
        phone: fields.phone,
        jobTitle: fields.jobTitle,
        department: fields.department,
        responsibleUserId: fields.responsibleUserId,
        employeeCode: fields.employeeCode,
        hireDate: fields.hireDate,
        terminationDate: fields.terminationDate,
        contractType: fields.contractType,
        employmentStatus: fields.employmentStatus,
        workLocation: fields.workLocation,
        emergencyContactName: fields.emergencyContactName,
        emergencyContactPhone: fields.emergencyContactPhone,
        address: fields.address,
        notes: fields.notes,
      });

      let action = 'user.updated';
      if (changedFields?.length === 1) {
        if (changedFields[0] === 'isDisabled') {
          action = isDisabled ? 'user.disabled' : 'user.enabled';
        } else if (changedFields[0] === 'role') {
          action = 'user.role_changed';
        }
      }

      await logAudit({
        request,
        action,
        entityType: 'user',
        entityId: idResult.value,
        details: {
          targetLabel: fullUser.name || currentName,
          secondaryLabel: fullUser.username || currentUsername,
          changedFields,
          fromValue: hasRoleChange ? currentRole : undefined,
          toValue: hasRoleChange ? fullUser.role : undefined,
        },
      });

      return maskUserForRequest(request, fullUser);
    },
  );

  // GET /:id/roles - Get assigned roles for a user
  fastify.get(
    '/:id/roles',
    {
      onRequest: [authenticateToken, requirePermission('administration.user_management.update')],
      schema: {
        tags: ['users'],
        summary: 'Get user roles',
        description:
          'Requires user-management update permission. Callers without administration.user_management_all.view may inspect only users they manage through a shared work unit.',
        params: idParamSchema,
        response: {
          200: userRolesSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const user = await usersRepo.findCoreById(idResult.value);
      if (!user) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.roles_view.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }
      if (
        !hasPermission(request, 'administration.user_management_all.view') &&
        !(await usersRepo.canManageUser(idResult.value, request.user?.id ?? ''))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.roles_view.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'cannot_manage_user' },
        });
      }

      const assignedRoleIds = await usersRepo.getUserRoleIds(idResult.value);

      const primaryRoleId = user.role;
      const roleIds = Array.from(
        new Set(assignedRoleIds.concat(primaryRoleId ? [primaryRoleId] : [])),
      );

      return { roleIds, primaryRoleId };
    },
  );

  // PUT /:id/roles - Replace assigned roles + set primary role
  fastify.put(
    '/:id/roles',
    {
      preHandler: requireAction('administration.user_management.assign'),
      onRequest: [
        authenticateToken,
        requireSessionAuth,
        requirePermission('administration.user_management.update'),
      ],
      schema: {
        tags: ['users'],
        summary: 'Update user roles',
        description:
          'Requires an interactive session and both administration.user_management.update and administration.user_management.assign. Callers without administration.user_management_all.view may update only users they manage through a shared work unit.',
        params: idParamSchema,
        body: userRolesSchema,
        response: {
          200: userRolesSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (idResult.value === request.user?.id) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Cannot change your own role',
          action: 'user.roles_update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'self_role_change_forbidden' },
        });
      }

      const { roleIds, primaryRoleId } = request.body as {
        roleIds?: unknown;
        primaryRoleId?: unknown;
      };

      const assignment = parseRoleAssignment(roleIds, primaryRoleId);
      if (!assignment.ok) return badRequest(reply, assignment.message);

      const user = await usersRepo.findCoreById(idResult.value);
      if (!user) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.roles_update.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }
      if (
        !hasPermission(request, 'administration.user_management_all.view') &&
        !(await usersRepo.canManageUser(idResult.value, request.user?.id ?? ''))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.roles_update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'cannot_manage_user' },
        });
      }

      const error = await validateRoleIds(assignment.roleIds);
      if (error) return badRequest(reply, error);

      await withDbTransaction(async (tx) => {
        await usersRepo.replaceUserRolesAndSetPrimary(
          idResult.value,
          assignment.roleIds,
          assignment.primaryRoleId,
          tx,
        );
        // Sync runs inside the transaction so the role updates and the resulting
        // top-manager auto-assignments commit (or roll back) together.
        await userAssignmentsRepo.syncTopManagerAssignmentsForUser(idResult.value, tx);
      });

      await logAudit({
        request,
        action: 'user.roles_updated',
        entityType: 'user',
        entityId: idResult.value,
        details: {
          targetLabel: user.name,
          secondaryLabel: user.username,
          counts: getAuditCounts({ roles: assignment.roleIds.length }),
          toValue: assignment.primaryRoleId,
        },
      });
      return { roleIds: assignment.roleIds, primaryRoleId: assignment.primaryRoleId };
    },
  );

  // GET /:id/assignments - Get user assignments
  fastify.get(
    '/:id/assignments',
    {
      onRequest: [authenticateToken],
      schema: {
        tags: ['users'],
        summary: 'Get user assignments',
        description:
          'Read your own assignments or those of managed users with HR assignment or Tracker permission. Task times require separate Tracker access.',
        params: idParamSchema,
        querystring: {
          type: 'object',
          properties: {
            includeClientSources: {
              type: 'boolean',
              description: 'Include project-derived client IDs for HR assignment editors.',
            },
            includeTaskDetails: {
              type: 'boolean',
              description:
                'Include task assignment source and time summaries where Tracker access permits.',
            },
          },
        },
        response: {
          200: assignmentsSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!(await canViewTargetUserAssignments(request, idResult.value))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.assignments_view.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'cannot_view_assignments' },
        });
      }

      const { includeTaskDetails, includeClientSources } = request.query as {
        includeTaskDetails?: boolean;
        includeClientSources?: boolean;
      };
      const includeTime = includeTaskDetails
        ? await canReadTrackerEntriesForUser(
            { id: request.user?.id ?? '', permissions: request.user?.permissions ?? [] },
            idResult.value,
          )
        : undefined;
      return await usersRepo.getAssignments(idResult.value, undefined, {
        includeTime,
        includeClientSources:
          includeClientSources && hasPermission(request, 'hr.employee_assignments.update'),
      });
    },
  );

  fastify.get(
    '/:id/tracker-catalogs',
    {
      onRequest: [authenticateToken],
      schema: {
        tags: ['users'],
        summary: 'Get tracker catalogs for user',
        description:
          'Requires assignment read access for this user or timesheets.tracker_all.view.',
        params: idParamSchema,
        response: {
          200: trackerCatalogsSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const canViewCatalogs =
        hasPermission(request, 'timesheets.tracker_all.view') ||
        (await canViewTargetUserAssignments(request, idResult.value));
      if (!canViewCatalogs) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.tracker_catalogs_view.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'cannot_view_assignments' },
        });
      }

      const [assignedClients, assignedProjects, projectTasks] = await Promise.all([
        clientsRepo.list({ canViewAllClients: false, userId: idResult.value }),
        projectsRepo.listForUser(idResult.value),
        tasksRepo.listForUser(idResult.value),
      ]);
      const assignedProjectIds = new Set(assignedProjects.map((project) => project.id));
      const taskParentProjectIds = uniqueMissingIds(
        projectTasks.map((task) => task.projectId),
        assignedProjectIds,
      );
      const taskParentProjects = await projectsRepo.listByIds(taskParentProjectIds);
      const projects = mergeById(assignedProjects, taskParentProjects.values());

      const assignedClientIds = new Set(assignedClients.map((client) => client.id));
      const parentClientIds = uniqueMissingIds(
        projects.map((project) => project.clientId),
        assignedClientIds,
      );
      const parentClients = await clientsRepo.listByIds(parentClientIds);
      const clients = mergeById(assignedClients, parentClients.values());

      return {
        clients: clients.map((client) => ({
          id: client.id,
          name: client.name,
          isDisabled: client.isDisabled,
        })),
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
          clientId: project.clientId,
          description: project.description,
          isDisabled: project.isDisabled,
          billingType: project.billingType,
          billingFrequency: project.billingFrequency,
        })),
        projectTasks: projectTasks.map((task) => ({
          id: task.id,
          name: task.name,
          projectId: task.projectId,
          description: task.description,
          isDisabled: task.isDisabled,
        })),
      };
    },
  );

  // POST /:id/assignments - Update user assignments
  fastify.post(
    '/:id/assignments',
    {
      onRequest: [authenticateToken, requirePermission('hr.employee_assignments.update')],
      schema: {
        tags: ['users'],
        summary: 'Update user assignments',
        description:
          'Requires hr.employee_assignments.update and target user scope. Project and task groups also require projects.assignments.projects and projects.assignments.tasks respectively. User administration does not grant catalog scope.',
        params: idParamSchema,
        body: assignmentsUpdateBodySchema,
        response: {
          200: messageResponseSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { clientIds, projectIds, taskIds, expectedAssignments } =
        request.body as AssignmentGroups & {
          expectedAssignments?: AssignmentGroups;
        };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!canManageAllUsers(request) && idResult.value !== request.user?.id) {
        if (!(await usersRepo.canManageUser(idResult.value, request.user?.id ?? ''))) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Insufficient permissions',
            action: 'user.assignments_update.denied',
            entityType: 'user',
            entityId: idResult.value,
            details: { secondaryLabel: 'cannot_manage_user' },
          });
        }
      }

      // The HR editor can submit any combination of the three groups. A supplied
      // empty array is a destructive replacement and needs the same grant as adding members.
      if (
        (projectIds !== undefined && !hasPermission(request, 'projects.assignments.projects')) ||
        (taskIds !== undefined && !hasPermission(request, 'projects.assignments.tasks'))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Assignment action required',
          action: 'user.assignments_update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'assignment_action_missing' },
        });
      }

      const clientIdsResult = optionalArrayOfStrings(clientIds, 'clientIds');
      if (!clientIdsResult.ok) return badRequest(reply, clientIdsResult.message);
      const resolvedClientIds = clientIdsResult.value;

      const projectIdsResult = optionalArrayOfStrings(projectIds, 'projectIds');
      if (!projectIdsResult.ok) return badRequest(reply, projectIdsResult.message);
      const resolvedProjectIds = projectIdsResult.value;

      const taskIdsResult = optionalArrayOfStrings(taskIds, 'taskIds');
      if (!taskIdsResult.ok) return badRequest(reply, taskIdsResult.message);
      const resolvedTaskIds = taskIdsResult.value;

      const submitted = {
        clientIds: resolvedClientIds ?? undefined,
        projectIds: resolvedProjectIds ?? undefined,
        taskIds: resolvedTaskIds ?? undefined,
      };
      if (
        expectedAssignments &&
        assignmentGroupKeys.some((key) => submitted[key] && !expectedAssignments[key])
      ) {
        return badRequest(reply, 'expectedAssignments must include each edited group');
      }

      const scopedGroups = assignmentGroupKeys.filter(
        (key) => submitted[key] && !hasPermission(request, assignmentScopes[key].all),
      );

      const targetUser = await usersRepo.findCoreById(idResult.value);
      if (!targetUser) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'User not found',
          action: 'user.assignments_update.not_found',
          entityType: 'user',
          entityId: idResult.value,
        });
      }

      const result = await withDbTransaction(async (tx) => {
        if (!(await usersRepo.lockById(idResult.value, tx))) return 'missing';
        if (await userAssignmentsRepo.userHasTopManagerRole(idResult.value, tx))
          return 'topManager';

        if (expectedAssignments || scopedGroups.length) {
          const current = await usersRepo.getAssignments(idResult.value, tx);
          // A replacement removes omitted IDs too. Check both sets under the target lock.
          for (const key of scopedGroups) {
            const ids = submitted[key];
            if (!ids?.length || !request.user?.id) return 'denied';
            const affected = [...current[key], ...ids];
            const allowed = await userAssignmentsRepo[assignmentScopes[key].filter](
              request.user.id,
              affected,
              tx,
            );
            if (affected.some((id) => !allowed.has(id))) return 'denied';
          }
          for (const key of assignmentGroupKeys) {
            const expected = expectedAssignments?.[key];
            if (expected && !sameAssignmentIds(current[key], expected)) return 'stale';
          }
        }

        const preserveExisting = expectedAssignments != null;
        if (submitted.clientIds) {
          await userAssignmentsRepo.replaceUserClients(
            idResult.value,
            submitted.clientIds,
            userAssignmentsRepo.MANUAL_ASSIGNMENT_SOURCE,
            tx,
            preserveExisting,
          );
        }

        if (submitted.projectIds) {
          await userAssignmentsRepo.replaceUserProjects(
            idResult.value,
            submitted.projectIds,
            userAssignmentsRepo.MANUAL_ASSIGNMENT_SOURCE,
            tx,
            preserveExisting,
          );
        }

        if (submitted.taskIds) {
          await userAssignmentsRepo.replaceUserTasks(
            idResult.value,
            submitted.taskIds,
            userAssignmentsRepo.MANUAL_ASSIGNMENT_SOURCE,
            tx,
            preserveExisting,
          );
        }

        if (submitted.projectIds || submitted.clientIds) {
          await userAssignmentsRepo.clearProjectCascadeAssignments(idResult.value, tx);
        }

        await userAssignmentsRepo.applyProjectCascadeToClients(idResult.value, tx);
        return 'saved';
      });

      if (result === 'denied') {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'user.assignments_update.denied',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'assignments_out_of_scope' },
        });
      }

      if (result === 'topManager') {
        return replyError(request, reply, {
          statusCode: 409,
          message:
            'Top Manager assignments are managed automatically and cannot be edited manually',
          action: 'user.assignments_update.conflict',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'top_manager_immutable_assignments' },
        });
      }

      if (result === 'missing') return reply.code(404).send({ error: 'User not found' });
      if (result === 'stale') {
        return replyError(request, reply, {
          statusCode: 409,
          errorCode: 'stale_assignments',
          message: 'Assignments changed since they were loaded',
          action: 'user.assignments_update.conflict',
          entityType: 'user',
          entityId: idResult.value,
          details: { secondaryLabel: 'stale_assignments' },
        });
      }

      await logAudit({
        request,
        action: 'user.assignments_updated',
        entityType: 'user',
        entityId: idResult.value,
        details: {
          targetLabel: targetUser.name,
          secondaryLabel: targetUser.username,
          counts: getAuditCounts({
            clients: clientIds ? (resolvedClientIds?.length ?? 0) : undefined,
            projects: projectIds ? (resolvedProjectIds?.length ?? 0) : undefined,
            tasks: taskIds ? (resolvedTaskIds?.length ?? 0) : undefined,
          }),
        },
      });
      return { message: 'Assignments updated' };
    },
  );
}
