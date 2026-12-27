import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type DbExecutor, db, executeRows, runAtomically } from '../db/drizzle.ts';
import {
  type AssignmentSource,
  PROJECT_CASCADE_ASSIGNMENT_SOURCE,
} from '../db/schema/_userAssignmentTable.ts';
import type {
  UserAuthMethod,
  UserContractType,
  UserEmploymentStatus,
  UserWorkLocation,
} from '../db/schema/users.ts';
import { users } from '../db/schema/users.ts';
import { computeAvatarInitials } from '../utils/initials.ts';
import { parseDbNumber, parseNullableDbNumber } from '../utils/parse.ts';
import { ADMIN_ROLE_ID, TOP_MANAGER_ROLE_ID } from '../utils/permissions.ts';
import { revokeSessionsForUser } from './authRepo.ts';

export type EmployeeType = 'app_user' | 'internal' | 'external';
export type AuthMethod = UserAuthMethod;

export type ContractType = UserContractType;
export type EmploymentStatus = UserEmploymentStatus;
export type WorkLocation = UserWorkLocation;

/**
 * Atomically claims the user's first interactive login.
 *
 * The conditional UPDATE makes concurrent successful login requests safe: exactly one caller
 * receives a row and may create first-login onboarding content.
 */
export const claimFirstLogin = async (userId: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec
    .update(users)
    .set({ firstLoginAt: sql`CURRENT_TIMESTAMP` })
    .where(and(eq(users.id, userId), isNull(users.firstLoginAt)))
    .returning({ id: users.id });
  return rows.length > 0;
};

export type UserHrFields = {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  responsibleUserId?: string | null;
  employeeCode?: string | null;
  hireDate?: string | null;
  terminationDate?: string | null;
  contractType?: ContractType | null;
  employmentStatus?: EmploymentStatus | null;
  workLocation?: WorkLocation | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  address?: string | null;
  notes?: string | null;
};

export type AuthUser = {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarInitials: string;
  authMethod: AuthMethod;
  authProviderId: string | null;
  authIssuer: string | null;
  isDisabled: boolean;
  tokenVersion: number;
};

export const findAuthUserById = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<AuthUser | null> => {
  const rows = await exec
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
      avatarInitials: users.avatarInitials,
      authMethod: users.authMethod,
      authProviderId: users.authProviderId,
      authIssuer: users.authIssuer,
      isDisabled: users.isDisabled,
      tokenVersion: users.tokenVersion,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!rows[0]) return null;
  return {
    id: rows[0].id,
    name: rows[0].name,
    username: rows[0].username,
    role: rows[0].role,
    avatarInitials: rows[0].avatarInitials,
    authMethod: rows[0].authMethod ?? 'local',
    authProviderId: rows[0].authProviderId,
    authIssuer: rows[0].authIssuer,
    isDisabled: rows[0].isDisabled ?? false,
    tokenVersion: rows[0].tokenVersion,
  };
};

export const bumpMachineTokenVersion = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec
    .update(users)
    .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
    .where(eq(users.id, userId));
};

export const revokeUserCredentials = async (userId: string, exec: DbExecutor): Promise<void> => {
  await bumpMachineTokenVersion(userId, exec);
  await revokeSessionsForUser(userId, exec);
};

export const currentTokenVersionSubquery = (userId: string) =>
  sql<number>`(SELECT ${users.tokenVersion} FROM ${users} WHERE ${users.id} = ${userId})`;

export const findCostPerHour = async (userId: string, exec: DbExecutor = db): Promise<number> => {
  const rows = await exec
    .select({ costPerHour: users.costPerHour })
    .from(users)
    .where(eq(users.id, userId));
  return parseDbNumber(rows[0]?.costPerHour, 0);
};

// Serialize with HR's FOR UPDATE while allowing FK checks (FOR KEY SHARE)
// from a new task that already references the same project.
export const lockAssignmentUsers = async (ids: string[], tx: DbExecutor) => {
  if (ids.length)
    await tx
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, ids))
      .orderBy(users.id)
      .for('no key update');
};

export const lockById = async (
  userId: string,
  exec: DbExecutor = db,
  strength: 'update' | 'no key update' = 'update',
): Promise<boolean> => {
  const rows = await exec
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for(strength);
  return rows.length > 0;
};

export const updateNameByUsername = async (
  username: string,
  name: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec.update(users).set({ name }).where(eq(users.username, username));
};

export type NewUser = {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarInitials: string;
  firstName?: string | null;
  lastName?: string | null;
  authMethod?: AuthMethod;
  authProviderId?: string | null;
  authSubject?: string | null;
  authIssuer?: string | null;
};

export const createUser = async (user: NewUser, exec: DbExecutor = db): Promise<void> => {
  await exec.insert(users).values({
    id: user.id,
    name: user.name,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    username: user.username,
    role: user.role,
    avatarInitials: user.avatarInitials,
    authMethod: user.authMethod ?? 'local',
    authProviderId: user.authProviderId ?? null,
    authSubject: user.authSubject ?? null,
    authIssuer: user.authIssuer ?? null,
  });
};

// ===========================================================================
// User-management endpoints (full CRUD, role replacement, assignments)
// ===========================================================================

export type UserListRow = {
  id: string;
  name: string;
  username: string;
  email: string;
  role: string;
  avatarInitials: string;
  costPerHour: number;
  isDisabled: boolean;
  employeeType: EmployeeType;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  responsibleUserId?: string | null;
  responsibleUserName?: string | null;
  employeeCode?: string | null;
  hireDate?: string | null;
  terminationDate?: string | null;
  contractType?: ContractType | null;
  employmentStatus?: EmploymentStatus | null;
  workLocation?: WorkLocation | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  address?: string | null;
  notes?: string | null;
  hasTopManagerRole: boolean;
  isAdminOnly: boolean;
  authMethod: AuthMethod;
  authProviderId: string | null;
  authProviderName: string | null;
};

export type UserCore = {
  id: string;
  name: string;
  username: string;
  role: string;
  employeeType: EmployeeType;
  hireDate: string | null;
  terminationDate: string | null;
  responsibleUserId: string | null;
  authMethod: AuthMethod;
  authProviderId: string | null;
};

export type UpdatedUserRow = {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarInitials: string;
  costPerHour: number;
  isDisabled: boolean;
  employeeType: EmployeeType;
} & UserHrFields;

export type UserUpdateFields = {
  name?: string;
  expectedName?: string;
  isDisabled?: boolean;
  costPerHour?: number | null;
  role?: string;
} & UserHrFields;

export type UserAssignments = {
  cascadeClientIds?: string[];
  clientIds: string[];
  projectIds: string[];
  taskIds: string[];
  taskDetails?: {
    taskId: string;
    assignmentSource: AssignmentSource;
    time: { loggedHours: number; entryCount: number; lastEntryDate: string } | null;
  }[];
};

type TaskAssignmentRow = {
  taskId: string;
  assignmentSource: AssignmentSource;
  loggedHours?: string | null;
  entryCount?: number;
  lastEntryDate?: string | null;
};

export type ManagerScopeOptions = {
  canViewManagedUsers: boolean;
  canViewInternal: boolean;
  canViewExternal: boolean;
};

export type NewFullUser = {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarInitials: string;
  costPerHour: number;
  isDisabled: boolean;
  employeeType: EmployeeType;
  authMethod?: AuthMethod;
  authProviderId?: string | null;
  authSubject?: string | null;
  authIssuer?: string | null;
} & UserHrFields;

type UserListRowDb = {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: string;
  avatarInitials: string | null;
  costPerHour: string | number | null;
  isDisabled: boolean | null;
  employeeType: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  jobTitle: string | null;
  department: string | null;
  responsibleUserId: string | null;
  responsibleUserName: string | null;
  employeeCode: string | null;
  hireDate: string | null;
  terminationDate: string | null;
  contractType: string | null;
  employmentStatus: string | null;
  workLocation: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  address: string | null;
  notes: string | null;
  hasTopManagerRole: boolean | null;
  isAdminOnly: boolean | null;
  authMethod: string | null;
  authProviderId: string | null;
  authProviderName: string | null;
};

const mapUserListRow = (row: UserListRowDb): UserListRow => ({
  id: row.id,
  name: row.name,
  username: row.username,
  email: row.email ?? '',
  role: row.role,
  avatarInitials: row.avatarInitials ?? '',
  costPerHour: parseDbNumber(row.costPerHour, 0),
  isDisabled: !!row.isDisabled,
  employeeType: (row.employeeType as EmployeeType | null) ?? 'app_user',
  firstName: row.firstName ?? undefined,
  lastName: row.lastName ?? undefined,
  phone: row.phone ?? undefined,
  jobTitle: row.jobTitle ?? undefined,
  department: row.department ?? undefined,
  responsibleUserId: row.responsibleUserId ?? undefined,
  responsibleUserName: row.responsibleUserName ?? undefined,
  employeeCode: row.employeeCode ?? undefined,
  hireDate: row.hireDate ?? null,
  terminationDate: row.terminationDate ?? null,
  contractType: (row.contractType as ContractType | null) ?? null,
  employmentStatus: (row.employmentStatus as EmploymentStatus | null) ?? null,
  workLocation: (row.workLocation as WorkLocation | null) ?? null,
  emergencyContactName: row.emergencyContactName ?? undefined,
  emergencyContactPhone: row.emergencyContactPhone ?? undefined,
  address: row.address ?? undefined,
  notes: row.notes ?? undefined,
  hasTopManagerRole: !!row.hasTopManagerRole,
  isAdminOnly: !!row.isAdminOnly,
  authMethod: (row.authMethod as AuthMethod | null) ?? 'local',
  authProviderId: row.authProviderId ?? null,
  authProviderName: row.authProviderName ?? null,
});

type UpdatedUserRowDb = {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarInitials: string | null;
  costPerHour: string | number | null;
  isDisabled: boolean | null;
  employeeType: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  jobTitle: string | null;
  department: string | null;
  responsibleUserId: string | null;
  employeeCode: string | null;
  hireDate: string | null;
  terminationDate: string | null;
  contractType: string | null;
  employmentStatus: string | null;
  workLocation: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  address: string | null;
  notes: string | null;
};

const mapUpdatedUserRow = (row: UpdatedUserRowDb): UpdatedUserRow => ({
  id: row.id,
  name: row.name,
  username: row.username,
  role: row.role,
  avatarInitials: row.avatarInitials ?? '',
  costPerHour: parseDbNumber(row.costPerHour, 0),
  isDisabled: !!row.isDisabled,
  employeeType: (row.employeeType as EmployeeType | null) ?? 'app_user',
  firstName: row.firstName ?? null,
  lastName: row.lastName ?? null,
  phone: row.phone ?? null,
  jobTitle: row.jobTitle ?? null,
  department: row.department ?? null,
  responsibleUserId: row.responsibleUserId ?? null,
  employeeCode: row.employeeCode ?? null,
  hireDate: row.hireDate ?? null,
  terminationDate: row.terminationDate ?? null,
  contractType: (row.contractType as ContractType | null) ?? null,
  employmentStatus: (row.employmentStatus as EmploymentStatus | null) ?? null,
  workLocation: (row.workLocation as WorkLocation | null) ?? null,
  emergencyContactName: row.emergencyContactName ?? null,
  emergencyContactPhone: row.emergencyContactPhone ?? null,
  address: row.address ?? null,
  notes: row.notes ?? null,
});

const setHrFields = (set: Record<string, unknown>, fields: UserHrFields): void => {
  if (fields.firstName !== undefined) set.firstName = fields.firstName;
  if (fields.lastName !== undefined) set.lastName = fields.lastName;
  if (fields.phone !== undefined) set.phone = fields.phone;
  if (fields.jobTitle !== undefined) set.jobTitle = fields.jobTitle;
  if (fields.department !== undefined) set.department = fields.department;
  if (fields.responsibleUserId !== undefined) set.responsibleUserId = fields.responsibleUserId;
  if (fields.employeeCode !== undefined) set.employeeCode = fields.employeeCode;
  if (fields.hireDate !== undefined) set.hireDate = fields.hireDate;
  if (fields.terminationDate !== undefined) set.terminationDate = fields.terminationDate;
  if (fields.contractType !== undefined) set.contractType = fields.contractType;
  if (fields.employmentStatus !== undefined) set.employmentStatus = fields.employmentStatus;
  if (fields.workLocation !== undefined) set.workLocation = fields.workLocation;
  if (fields.emergencyContactName !== undefined) {
    set.emergencyContactName = fields.emergencyContactName;
  }
  if (fields.emergencyContactPhone !== undefined) {
    set.emergencyContactPhone = fields.emergencyContactPhone;
  }
  if (fields.address !== undefined) set.address = fields.address;
  if (fields.notes !== undefined) set.notes = fields.notes;
};

const USER_HR_SELECT_COLUMNS = sql`
            u.first_name AS "firstName",
            u.last_name AS "lastName",
            u.phone,
            u.job_title AS "jobTitle",
            COALESCE(
              (
                SELECT string_agg(w_department.name, ', ' ORDER BY w_department.name)
                FROM user_work_units uw_department
                JOIN work_units w_department ON w_department.id = uw_department.work_unit_id
                WHERE uw_department.user_id = u.id
                  AND COALESCE(w_department.is_disabled, false) = false
              ),
              u.department
            ) AS department,
            u.responsible_user_id AS "responsibleUserId",
            responsible_user.name AS "responsibleUserName",
            u.employee_code AS "employeeCode",
            u.hire_date AS "hireDate",
            u.termination_date AS "terminationDate",
            u.contract_type AS "contractType",
            u.employment_status AS "employmentStatus",
            u.work_location AS "workLocation",
            u.emergency_contact_name AS "emergencyContactName",
            u.emergency_contact_phone AS "emergencyContactPhone",
            u.address,
            u.notes,
`;

const USER_LIST_FLAG_COLUMNS = sql`
  EXISTS (
    SELECT 1
    FROM user_roles ur
    WHERE ur.user_id = u.id AND ur.role_id = ${TOP_MANAGER_ROLE_ID}
  ) AS "hasTopManagerRole",
  (
    u.role = ${ADMIN_ROLE_ID}
    AND NOT EXISTS (
      SELECT 1
      FROM user_roles ur_admin_only
      WHERE ur_admin_only.user_id = u.id AND ur_admin_only.role_id <> ${ADMIN_ROLE_ID}
    )
  ) AS "isAdminOnly"
`;

export const listAllForAdmin = async (exec: DbExecutor = db): Promise<UserListRow[]> => {
  const rows = await executeRows<UserListRowDb>(
    exec,
    sql`SELECT u.id,
            u.name,
            u.username,
            COALESCE(s.email, '') AS email,
            u.role,
            u.avatar_initials AS "avatarInitials",
            u.cost_per_hour AS "costPerHour",
            u.is_disabled AS "isDisabled",
            u.employee_type AS "employeeType",
            ${USER_HR_SELECT_COLUMNS}
            u.auth_method AS "authMethod",
            u.auth_provider_id AS "authProviderId",
            u.auth_provider_id AS "authProviderName",
            ${USER_LIST_FLAG_COLUMNS}
       FROM users u
       LEFT JOIN settings s ON s.user_id = u.id
       LEFT JOIN users responsible_user ON responsible_user.id = u.responsible_user_id
       ORDER BY u.name`,
  );
  return rows.map(mapUserListRow);
};

// Reuse the same joins and visibility predicate for minimal, scoped user projections.
export const managerVisibilitySql = (viewerId: string, options: ManagerScopeOptions) => {
  const conditions = [sql`u.id = ${viewerId}`];
  if (options.canViewManagedUsers) conditions.push(sql`wum.user_id = ${viewerId}`);
  if (options.canViewInternal) {
    conditions.push(sql`u.employee_type IN ('app_user', 'internal')`);
  }
  if (options.canViewExternal) conditions.push(sql`u.employee_type = 'external'`);

  const whereClause = sql.join(conditions, sql` OR `);

  // Gate the shared-work-unit relaxation on canViewManagedUsers so callers with only
  // hr.internal/hr.external view (and no managed-users permission) don't see top managers
  // leaked through their incidental work_unit_managers rows.
  const topManagerFilter = options.canViewManagedUsers
    ? sql`(
           NOT EXISTS (
             SELECT 1 FROM user_roles ur_tm
             WHERE ur_tm.user_id = u.id AND ur_tm.role_id = ${TOP_MANAGER_ROLE_ID}
           )
           OR wum.user_id = ${viewerId}
         )`
    : sql`NOT EXISTS (
           SELECT 1 FROM user_roles ur_tm
           WHERE ur_tm.user_id = u.id AND ur_tm.role_id = ${TOP_MANAGER_ROLE_ID}
         )`;

  return sql`LEFT JOIN user_work_units uw ON u.id = uw.user_id
       LEFT JOIN work_unit_managers wum ON uw.work_unit_id = wum.work_unit_id
       WHERE (${whereClause})
         AND (u.id = ${viewerId} OR ${topManagerFilter})`;
};

export const listScopedForManager = async (
  viewerId: string,
  options: ManagerScopeOptions,
  exec: DbExecutor = db,
): Promise<UserListRow[]> => {
  const rows = await executeRows<UserListRowDb>(
    exec,
    sql`SELECT DISTINCT u.id,
                     u.name,
                     u.username,
                     COALESCE(s.email, '') AS email,
                     u.role,
                     u.avatar_initials AS "avatarInitials",
                     u.cost_per_hour AS "costPerHour",
                     u.is_disabled AS "isDisabled",
                     u.employee_type AS "employeeType",
                     ${USER_HR_SELECT_COLUMNS}
                     u.auth_method AS "authMethod",
                     u.auth_provider_id AS "authProviderId",
                     u.auth_provider_id AS "authProviderName",
                     ${USER_LIST_FLAG_COLUMNS}
       FROM users u
       LEFT JOIN settings s ON s.user_id = u.id
       LEFT JOIN users responsible_user ON responsible_user.id = u.responsible_user_id
       ${managerVisibilitySql(viewerId, options)}
       ORDER BY u.name`,
  );
  return rows.map(mapUserListRow);
};

export const findById = async (id: string, exec: DbExecutor = db): Promise<UserListRow | null> => {
  const rows = await executeRows<UserListRowDb>(
    exec,
    sql`SELECT u.id,
            u.name,
            u.username,
            COALESCE(s.email, '') AS email,
            u.role,
            u.avatar_initials AS "avatarInitials",
            u.cost_per_hour AS "costPerHour",
            u.is_disabled AS "isDisabled",
            u.employee_type AS "employeeType",
            ${USER_HR_SELECT_COLUMNS}
            u.auth_method AS "authMethod",
            u.auth_provider_id AS "authProviderId",
            u.auth_provider_id AS "authProviderName",
            ${USER_LIST_FLAG_COLUMNS}
       FROM users u
       LEFT JOIN settings s ON s.user_id = u.id
       LEFT JOIN users responsible_user ON responsible_user.id = u.responsible_user_id
      WHERE u.id = ${id}`,
  );
  return rows[0] ? mapUserListRow(rows[0]) : null;
};

export const findCoreById = async (id: string, exec: DbExecutor = db): Promise<UserCore | null> => {
  const rows = await exec
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
      employeeType: users.employeeType,
      hireDate: users.hireDate,
      terminationDate: users.terminationDate,
      responsibleUserId: users.responsibleUserId,
      authMethod: users.authMethod,
      authProviderId: users.authProviderId,
    })
    .from(users)
    .where(eq(users.id, id));
  if (!rows[0]) return null;
  return {
    id: rows[0].id,
    name: rows[0].name,
    username: rows[0].username,
    role: rows[0].role,
    employeeType: (rows[0].employeeType as EmployeeType | null) ?? 'app_user',
    hireDate: rows[0].hireDate ?? null,
    terminationDate: rows[0].terminationDate ?? null,
    responsibleUserId: rows[0].responsibleUserId ?? null,
    authMethod: rows[0].authMethod ?? 'local',
    authProviderId: rows[0].authProviderId ?? null,
  };
};

export type ResponsibleUserOption = {
  id: string;
  name: string;
  username: string;
  avatarInitials: string;
};

export type DirectoryUser = {
  id: string;
  name: string;
  username: string;
  avatarInitials: string;
};

// Minimal, feature-scoped user list for the saved-view share picker. Surfaced at
// GET /api/views/directory so any authenticated user can pick share recipients without
// loosening the permission-gated /api/users list. Excludes disabled accounts and returns
// only the fields the picker renders (no PII beyond name/username/initials).
export const listDirectory = async (exec: DbExecutor = db): Promise<DirectoryUser[]> => {
  const rows = await exec
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      avatarInitials: users.avatarInitials,
    })
    .from(users)
    .where(sql`COALESCE(${users.isDisabled}, false) = false`)
    .orderBy(users.name);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    avatarInitials: row.avatarInitials ?? '',
  }));
};

export const listResponsibleOptions = async (
  exec: DbExecutor = db,
): Promise<ResponsibleUserOption[]> => {
  const rows = await exec
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      avatarInitials: users.avatarInitials,
    })
    .from(users)
    .where(
      sql`COALESCE(${users.isDisabled}, false) = false AND COALESCE(${users.employeeType}, 'app_user') = 'app_user'`,
    )
    .orderBy(users.name, users.username);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    avatarInitials: row.avatarInitials ?? '',
  }));
};

export const isActiveAppUser = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec
    .select({ id: users.id })
    .from(users)
    .where(
      sql`${users.id} = ${id} AND COALESCE(${users.isDisabled}, false) = false AND COALESCE(${users.employeeType}, 'app_user') = 'app_user'`,
    )
    .limit(1);
  return rows.length > 0;
};

export const listTopManagerIds = async (exec: DbExecutor = db): Promise<string[]> => {
  const rows = await executeRows<{ id: string }>(
    exec,
    sql`SELECT DISTINCT u.id
          FROM users u
          LEFT JOIN user_roles ur ON ur.user_id = u.id
         WHERE COALESCE(u.is_disabled, false) = false
           AND (u.role = ${TOP_MANAGER_ROLE_ID} OR ur.role_id = ${TOP_MANAGER_ROLE_ID})
         ORDER BY u.id`,
  );
  return rows.map((row) => row.id);
};

export const findUserIdByUsername = async (username: string, exec: DbExecutor = db) => {
  const [user] = await exec
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = lower(${username.trim()})`)
    .limit(1);
  return user ?? null;
};

export const existsByUsername = async (
  username: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  return rows.length > 0;
};

export const insertUser = async (user: NewFullUser, exec: DbExecutor = db): Promise<void> => {
  await exec.insert(users).values({
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    avatarInitials: user.avatarInitials,
    costPerHour: String(user.costPerHour),
    isDisabled: user.isDisabled,
    employeeType: user.employeeType,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    phone: user.phone ?? null,
    jobTitle: user.jobTitle ?? null,
    department: user.department ?? null,
    responsibleUserId: user.responsibleUserId ?? null,
    employeeCode: user.employeeCode ?? null,
    hireDate: user.hireDate ?? null,
    terminationDate: user.terminationDate ?? null,
    contractType: user.contractType ?? null,
    employmentStatus: user.employmentStatus ?? null,
    workLocation: user.workLocation ?? null,
    emergencyContactName: user.emergencyContactName ?? null,
    emergencyContactPhone: user.emergencyContactPhone ?? null,
    address: user.address ?? null,
    notes: user.notes ?? null,
    authMethod: user.authMethod ?? 'local',
    authProviderId: user.authProviderId ?? null,
    authSubject: user.authSubject ?? null,
    authIssuer: user.authIssuer ?? null,
  });
};

export const deleteById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec.delete(users).where(eq(users.id, id)).returning({ id: users.id });
  return rows.length > 0;
};

export const updateUserDynamic = async (
  id: string,
  fields: UserUpdateFields,
  exec: DbExecutor = db,
): Promise<UpdatedUserRow | null> => {
  const set: Record<string, unknown> = {};
  if (fields.name !== undefined) {
    set.name = fields.name;
    set.avatarInitials = computeAvatarInitials(fields.name);
  }
  if (fields.isDisabled !== undefined) set.isDisabled = fields.isDisabled;
  if (fields.costPerHour !== undefined) {
    set.costPerHour = fields.costPerHour === null ? null : String(fields.costPerHour);
  }
  if (fields.role !== undefined) set.role = fields.role;
  setHrFields(set, fields);

  if (Object.keys(set).length === 0) return null;

  const match =
    fields.expectedName === undefined
      ? eq(users.id, id)
      : and(eq(users.id, id), eq(users.name, fields.expectedName));
  const rows = await exec.update(users).set(set).where(match).returning({
    id: users.id,
    name: users.name,
    username: users.username,
    role: users.role,
    avatarInitials: users.avatarInitials,
    costPerHour: users.costPerHour,
    isDisabled: users.isDisabled,
    employeeType: users.employeeType,
    firstName: users.firstName,
    lastName: users.lastName,
    phone: users.phone,
    jobTitle: users.jobTitle,
    department: users.department,
    responsibleUserId: users.responsibleUserId,
    employeeCode: users.employeeCode,
    hireDate: users.hireDate,
    terminationDate: users.terminationDate,
    contractType: users.contractType,
    employmentStatus: users.employmentStatus,
    workLocation: users.workLocation,
    emergencyContactName: users.emergencyContactName,
    emergencyContactPhone: users.emergencyContactPhone,
    address: users.address,
    notes: users.notes,
  });
  return rows[0] ? mapUpdatedUserRow(rows[0]) : null;
};

export const addUserRole = async (
  userId: string,
  roleId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await executeRows(
    exec,
    sql`INSERT INTO user_roles (user_id, role_id) VALUES (${userId}, ${roleId}) ON CONFLICT DO NOTHING`,
  );
};

export const replaceUserRoles = async (
  userId: string,
  roleIds: string[],
  exec: DbExecutor = db,
): Promise<void> => {
  // A partial failure (INSERT throws after the DELETE commits) would otherwise wipe
  // the user's secondary roles.
  await runAtomically(exec, async (tx) => {
    await executeRows(tx, sql`DELETE FROM user_roles WHERE user_id = ${userId}`);
    if (roleIds.length > 0) {
      const valueRows = roleIds.map((roleId) => sql`(${userId}, ${roleId})`);
      await executeRows(
        tx,
        sql`INSERT INTO user_roles (user_id, role_id) VALUES ${sql.join(valueRows, sql`, `)} ON CONFLICT DO NOTHING`,
      );
    }
  });
};

export const setPrimaryRole = async (
  userId: string,
  roleId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec.update(users).set({ role: roleId }).where(eq(users.id, userId));
};

export const replaceUserRolesAndSetPrimary = async (
  userId: string,
  roleIds: string[],
  primaryRoleId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await executeRows(
    exec,
    sql`WITH incoming_roles AS (
          SELECT unnest(${sql.param(roleIds)}::text[]) AS role_id
        ),
        deleted_roles AS (
          DELETE FROM user_roles ur
          WHERE ur.user_id = ${userId}
            AND NOT EXISTS (
              SELECT 1 FROM incoming_roles incoming WHERE incoming.role_id = ur.role_id
            )
          RETURNING 1
        ),
        inserted_roles AS (
          INSERT INTO user_roles (user_id, role_id)
          SELECT ${userId}, role_id
          FROM incoming_roles
          ON CONFLICT DO NOTHING
          RETURNING 1
        ),
        updated_user AS (
          UPDATE users
          SET role = ${primaryRoleId}
          WHERE id = ${userId}
          RETURNING 1
        )
        SELECT 1`,
  );
};

export const getUserRoleIds = async (userId: string, exec: DbExecutor = db): Promise<string[]> => {
  const rows = await executeRows<{ roleId: string }>(
    exec,
    sql`SELECT role_id AS "roleId" FROM user_roles WHERE user_id = ${userId}`,
  );
  return rows.map((r) => r.roleId);
};

export const canManageUser = async (
  targetUserId: string,
  managerUserId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await executeRows<{ '?column?': number }>(
    exec,
    sql`SELECT 1
         FROM user_work_units uw
         JOIN work_unit_managers wum ON uw.work_unit_id = wum.work_unit_id
        WHERE uw.user_id = ${targetUserId} AND wum.user_id = ${managerUserId}
        LIMIT 1`,
  );
  return rows.length > 0;
};

export const getAssignments = async (
  userId: string,
  exec: DbExecutor = db,
  options?: { includeTime?: boolean; includeClientSources?: boolean },
): Promise<UserAssignments> => {
  const loadClients = () =>
    executeRows<{ clientId: string; assignmentSource: AssignmentSource }>(
      exec,
      sql`SELECT client_id AS "clientId", assignment_source AS "assignmentSource" FROM user_clients WHERE user_id = ${userId}`,
    );
  const loadProjects = () =>
    executeRows<{ projectId: string }>(
      exec,
      sql`SELECT project_id AS "projectId" FROM user_projects WHERE user_id = ${userId}`,
    );
  // A name match cannot establish that an unlinked entry belongs to this task.
  const loadTasks = () =>
    executeRows<TaskAssignmentRow>(
      exec,
      options?.includeTime
        ? sql`SELECT ut.task_id AS "taskId", ut.assignment_source AS "assignmentSource",
                     SUM(te.duration) AS "loggedHours", COUNT(te.id)::int AS "entryCount",
                     TO_CHAR(MAX(te.date), 'YYYY-MM-DD') AS "lastEntryDate"
                FROM user_tasks ut
                LEFT JOIN time_entries te
                  ON te.user_id = ut.user_id AND te.task_id = ut.task_id
                 AND te.is_placeholder IS NOT TRUE
               WHERE ut.user_id = ${userId}
               GROUP BY ut.task_id, ut.assignment_source`
        : sql`SELECT task_id AS "taskId", assignment_source AS "assignmentSource"
                FROM user_tasks WHERE user_id = ${userId}`,
    );
  // A supplied transaction shares a single PostgreSQL connection.
  const [clientsRows, projectsRows, tasksRows] =
    exec === db
      ? await Promise.all([loadClients(), loadProjects(), loadTasks()])
      : [await loadClients(), await loadProjects(), await loadTasks()];
  return {
    clientIds: clientsRows.map((r) => r.clientId),
    projectIds: projectsRows.map((r) => r.projectId),
    taskIds: tasksRows.map((r) => r.taskId),
    ...(options?.includeClientSources && {
      cascadeClientIds: clientsRows
        .filter((row) => row.assignmentSource === PROJECT_CASCADE_ASSIGNMENT_SOURCE)
        .map((row) => row.clientId),
    }),
    ...(options?.includeTime !== undefined && {
      taskDetails: tasksRows.map(
        ({ taskId, assignmentSource, loggedHours, entryCount, lastEntryDate }) => {
          const hours = parseNullableDbNumber(loggedHours);
          return {
            taskId,
            assignmentSource,
            time:
              hours != null && entryCount != null && lastEntryDate != null
                ? { loggedHours: hours, entryCount, lastEntryDate }
                : null,
          };
        },
      ),
    }),
  };
};
