import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { roles } from './roles.ts';

export type UserAuthMethod = 'local' | 'oidc' | 'saml';
export type UserContractType =
  | 'permanent'
  | 'fixed_term'
  | 'contractor'
  | 'internship'
  | 'consultant'
  | 'other';
export type UserEmploymentStatus = 'active' | 'onboarding' | 'on_leave' | 'terminated';
export type UserWorkLocation = 'office' | 'remote' | 'hybrid' | 'customer_site' | 'other';

export const users = pgTable(
  'users',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    // `name` is the required display string. First and last names are optional.
    firstName: varchar('first_name', { length: 255 }),
    lastName: varchar('last_name', { length: 255 }),
    username: varchar('username', { length: 100 }).notNull().unique(),
    role: varchar('role', { length: 50 })
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    avatarInitials: varchar('avatar_initials', { length: 5 }).notNull(),
    costPerHour: numeric('cost_per_hour', { precision: 10, scale: 2 }).default('0'),
    isDisabled: boolean('is_disabled').default(false),
    createdAt: timestamp('created_at').default(sql`CURRENT_TIMESTAMP`),
    // Null until the first interactive app session is actually issued. Existing accounts are
    // backfilled by the introducing migration so onboarding tips are not sent retroactively.
    firstLoginAt: timestamp('first_login_at'),
    employeeType: varchar('employee_type', { length: 20 })
      .$type<'app_user' | 'internal' | 'external'>()
      .default('app_user'),
    phone: varchar('phone', { length: 50 }),
    jobTitle: varchar('job_title', { length: 150 }),
    department: varchar('department', { length: 150 }),
    employeeCode: varchar('employee_code', { length: 50 }),
    hireDate: date('hire_date', { mode: 'string' }),
    terminationDate: date('termination_date', { mode: 'string' }),
    contractType: varchar('contract_type', { length: 30 }).$type<UserContractType>(),
    employmentStatus: varchar('employment_status', { length: 30 }).$type<UserEmploymentStatus>(),
    workLocation: varchar('work_location', { length: 30 }).$type<UserWorkLocation>(),
    emergencyContactName: varchar('emergency_contact_name', { length: 255 }),
    emergencyContactPhone: varchar('emergency_contact_phone', { length: 50 }),
    address: text('address'),
    notes: text('notes'),
    responsibleUserId: varchar('responsible_user_id', { length: 50 }).references(
      (): AnyPgColumn => users.id,
      {
        onDelete: 'set null',
      },
    ),
    authMethod: varchar('auth_method', { length: 20 })
      .$type<UserAuthMethod>()
      .notNull()
      .default('local'),
    authProviderId: varchar('auth_provider_id', { length: 64 }),
    authSubject: text('auth_subject'),
    authIssuer: text('auth_issuer'),
    tokenVersion: integer('token_version').notNull().default(1),
  },
  (table) => [
    check(
      'users_employee_type_check',
      sql`${table.employeeType} IN ('app_user', 'internal', 'external')`,
    ),
    check('users_auth_method_check', sql`${table.authMethod} IN ('local', 'oidc', 'saml')`),
    check(
      'users_contract_type_check',
      sql`${table.contractType} IS NULL OR ${table.contractType} IN ('permanent', 'fixed_term', 'contractor', 'internship', 'consultant', 'other')`,
    ),
    check(
      'users_employment_status_check',
      sql`${table.employmentStatus} IS NULL OR ${table.employmentStatus} IN ('active', 'onboarding', 'on_leave', 'terminated')`,
    ),
    check(
      'users_work_location_check',
      sql`${table.workLocation} IS NULL OR ${table.workLocation} IN ('office', 'remote', 'hybrid', 'customer_site', 'other')`,
    ),
    check(
      'users_hr_date_range_check',
      sql`${table.hireDate} IS NULL OR ${table.terminationDate} IS NULL OR ${table.hireDate} <= ${table.terminationDate}`,
    ),
    check(
      'users_responsible_not_self_check',
      sql`${table.responsibleUserId} IS NULL OR ${table.responsibleUserId} <> ${table.id}`,
    ),
    uniqueIndex('idx_users_username_lower_unique').on(sql`lower(${table.username})`),
    uniqueIndex('idx_users_employee_code_unique').on(table.employeeCode),
    index('idx_users_responsible_user_id').on(table.responsibleUserId),
    uniqueIndex('idx_users_sso_identity').on(
      table.authProviderId,
      table.authIssuer,
      table.authSubject,
    ),
    check(
      'users_sso_binding_check',
      sql`(
      ${table.authMethod} = 'local' AND ${table.authProviderId} IS NULL AND ${table.authSubject} IS NULL AND ${table.authIssuer} IS NULL
    ) OR (
      ${table.authMethod} IN ('oidc', 'saml') AND ${table.authProviderId} IS NOT NULL AND ${table.authSubject} IS NOT NULL AND ${table.authIssuer} IS NOT NULL
    )`,
    ),
  ],
);
