import { getTableColumns, and, eq, inArray, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { type DbExecutor, db, executeRows } from '../db/drizzle.ts';
import { tasks, userTasks } from '../db/schema/tasks.ts';
import { timeEntries } from '../db/schema/timeEntries.ts';
import {
  type BillingFrequency,
  computeDurationAmount,
  DEFAULT_BILLING_FREQUENCY,
  DEFAULT_BILLING_TYPE,
  normalizeBillingFrequency,
  type StoredBillingType,
} from '../utils/billing.ts';
import { normalizeNullableDateOnly } from '../utils/date.ts';
import { getForeignKeyViolation } from '../utils/db-errors.ts';
import { ForeignKeyError } from '../utils/http-errors.ts';
import { numericForDb, parseDbNumber } from '../utils/parse.ts';
import {
  MANUAL_ASSIGNMENT_SOURCE,
  TOP_MANAGER_AUTO_ASSIGNMENT_SOURCE,
} from './userAssignmentsRepo.ts';
import { managedUserIdsSubquerySql } from './workUnitsRepo.ts';

export type Task = {
  version?: string;
  deleteVersion?: string;
  id: string;
  name: string;
  projectId: string;
  description: string | null;
  isRecurring: boolean;
  recurrencePattern: string | null;
  recurrenceStart: string | undefined;
  recurrenceEnd: string | undefined;
  recurrenceDuration: number;
  expectedEffort: number;
  monthlyEffort: number | undefined;
  duration: number;
  revenue: number | undefined;
  totalRevenue: number;
  notes: string | undefined;
  isDisabled: boolean;
  createdAt: number;
  billingType: StoredBillingType;
  billingFrequency: BillingFrequency;
};

const roundToTwo = (value: number): number => Math.round(value * 100) / 100;

const mapRow = (
  row: typeof tasks.$inferSelect & { version?: string; deleteVersion?: string },
): Task => {
  const monthlyEffort = parseDbNumber(row.monthlyEffort, undefined);
  const duration = parseDbNumber(row.duration, 1);
  const revenue = parseDbNumber(row.revenue, undefined);

  return {
    id: row.id,
    version: row.version,
    deleteVersion: row.deleteVersion,
    name: row.name,
    projectId: row.projectId,
    description: row.description,
    isRecurring: row.isRecurring ?? false,
    recurrencePattern: row.recurrencePattern,
    recurrenceStart:
      normalizeNullableDateOnly(row.recurrenceStart, 'task.recurrenceStart') ?? undefined,
    recurrenceEnd: normalizeNullableDateOnly(row.recurrenceEnd, 'task.recurrenceEnd') ?? undefined,
    recurrenceDuration: parseDbNumber(row.recurrenceDuration, 0),
    expectedEffort: roundToTwo((monthlyEffort ?? 0) * duration),
    monthlyEffort,
    duration,
    revenue,
    totalRevenue: computeDurationAmount(duration, revenue ?? 0),
    notes: row.notes ?? undefined,
    isDisabled: row.isDisabled ?? false,
    createdAt: row.createdAt?.getTime() ?? 0,
    billingType: row.billingType ?? DEFAULT_BILLING_TYPE,
    billingFrequency: row.billingFrequency ?? DEFAULT_BILLING_FREQUENCY,
  };
};

// A task edit only depends on that tuple. Deletion additionally removes
// assignments and detaches time entries, which have a separate revision.
const version = sql<string>`md5(tasks.id || ':' || tasks.xmin::text || ':' || tasks.ctid::text)`;
const deleteVersion = sql<string>`md5(concat_ws('|',${version},
 (SELECT coalesce(md5(string_agg(a.xmin::text || ':' || a.ctid::text, ',' ORDER BY a.user_id)), '') FROM user_tasks a WHERE a.task_id=tasks.id),
 (SELECT coalesce(md5(string_agg(e.xmin::text || ':' || e.ctid::text, ',' ORDER BY e.id)), '') FROM time_entries e WHERE e.task_id=tasks.id)
))`;
const taskFields = { ...getTableColumns(tasks), version, deleteVersion };
export const findById = async (id: string, tx: DbExecutor, lock = false) => {
  const query = tx.select(taskFields).from(tasks).where(eq(tasks.id, id));
  const [row] = await (lock ? query.for('update') : query);
  return row ? mapRow(row) : null;
};
export const lockDeleteVersion = async (id: string, tx: DbExecutor) => {
  await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).for('update');
  await executeRows(
    tx,
    sql`SELECT count(*) FROM (SELECT 1 FROM time_entries WHERE task_id=${id} ORDER BY id FOR UPDATE) locked`,
  );
  await executeRows(
    tx,
    sql`SELECT count(*) FROM (SELECT 1 FROM user_tasks WHERE task_id=${id} ORDER BY user_id FOR UPDATE) locked`,
  );
  return (await findById(id, tx))?.deleteVersion;
};

export const listAll = async (exec: DbExecutor = db): Promise<Task[]> => {
  const rows = await exec.select(taskFields).from(tasks).orderBy(tasks.name);
  return rows.map(mapRow);
};

const taskSelectFields = {
  id: tasks.id,
  name: tasks.name,
  projectId: tasks.projectId,
  description: tasks.description,
  isRecurring: tasks.isRecurring,
  recurrencePattern: tasks.recurrencePattern,
  recurrenceStart: tasks.recurrenceStart,
  recurrenceEnd: tasks.recurrenceEnd,
  recurrenceDuration: tasks.recurrenceDuration,
  expectedEffort: tasks.expectedEffort,
  monthlyEffort: tasks.monthlyEffort,
  duration: tasks.duration,
  revenue: tasks.revenue,
  notes: tasks.notes,
  isDisabled: tasks.isDisabled,
  createdAt: tasks.createdAt,
  billingType: tasks.billingType,
  billingFrequency: tasks.billingFrequency,
  version,
  deleteVersion,
} as const;

export const findRecurringById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<Task | null> => {
  const [row] = await exec
    .select(taskSelectFields)
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.isRecurring, true), eq(tasks.isDisabled, false)));
  return row ? mapRow(row) : null;
};

export const listRecurringForUser = async (
  userId: string,
  exec: DbExecutor = db,
): Promise<Task[]> => {
  const rows = await exec
    .select(taskSelectFields)
    .from(tasks)
    .innerJoin(userTasks, eq(userTasks.taskId, tasks.id))
    .where(
      and(eq(userTasks.userId, userId), eq(tasks.isRecurring, true), eq(tasks.isDisabled, false)),
    )
    .orderBy(tasks.name);
  return rows.map(mapRow);
};

export const listForUser = async (userId: string, exec: DbExecutor = db): Promise<Task[]> => {
  const rows = await exec
    .select(taskSelectFields)
    .from(tasks)
    .innerJoin(userTasks, eq(userTasks.taskId, tasks.id))
    .where(eq(userTasks.userId, userId))
    .orderBy(tasks.name);
  return rows.map(mapRow);
};

export type NewTask = {
  id: string;
  name: string;
  projectId: string;
  description: string | null;
  isRecurring: boolean;
  recurrencePattern: string | null;
  recurrenceStart: string | null;
  recurrenceDuration: number;
  monthlyEffort: number;
  duration: number;
  revenue: number;
  notes: string | null;
  isDisabled: boolean;
  billingType: StoredBillingType;
  billingFrequency: BillingFrequency;
};

export const create = async (task: NewTask, exec: DbExecutor = db): Promise<Task> => {
  try {
    const rows = await exec
      .insert(tasks)
      .values({
        id: task.id,
        name: task.name,
        projectId: task.projectId,
        description: task.description,
        isRecurring: task.isRecurring,
        recurrencePattern: task.recurrencePattern,
        recurrenceStart: task.recurrenceStart,
        recurrenceDuration: numericForDb(task.recurrenceDuration),
        expectedEffort: numericForDb(roundToTwo(task.monthlyEffort * task.duration)),
        monthlyEffort: numericForDb(task.monthlyEffort),
        duration: numericForDb(task.duration),
        revenue: numericForDb(task.revenue),
        notes: task.notes,
        isDisabled: task.isDisabled,
        billingType: task.billingType,
        billingFrequency: normalizeBillingFrequency(task.billingFrequency),
      })
      .returning(taskFields);
    return mapRow(rows[0]);
  } catch (err) {
    if (getForeignKeyViolation(err)) throw new ForeignKeyError('Project');
    throw err;
  }
};

export type TaskUpdate = {
  name?: string | null;
  description?: string | null;
  isRecurring?: boolean | null;
  recurrencePattern?: string | null;
  recurrenceStart?: string | null;
  recurrenceEnd?: string | null;
  recurrenceDuration?: number | null;
  isDisabled?: boolean;
  monthlyEffort?: number | null;
  duration?: number | null;
  revenue?: number | null;
  notes?: string | null;
  billingType?: StoredBillingType | null;
  billingFrequency?: BillingFrequency | null;
};

export const update = async (
  id: string,
  patch: TaskUpdate,
  exec: DbExecutor = db,
): Promise<Task | null> => {
  // Explicit null clears the column; undefined (key absent) leaves it unchanged. Don't
  // collapse to `value != null` - that loses the clear-to-null semantic.
  const set: Record<string, unknown> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.isRecurring !== undefined) set.isRecurring = patch.isRecurring;
  if (patch.recurrencePattern !== undefined) set.recurrencePattern = patch.recurrencePattern;
  if (patch.recurrenceStart !== undefined) set.recurrenceStart = patch.recurrenceStart;
  if (patch.recurrenceEnd !== undefined) set.recurrenceEnd = patch.recurrenceEnd;
  if (patch.recurrenceDuration !== undefined)
    set.recurrenceDuration = numericForDb(patch.recurrenceDuration);
  if (patch.isDisabled !== undefined) set.isDisabled = patch.isDisabled;
  if (patch.monthlyEffort !== undefined) set.monthlyEffort = numericForDb(patch.monthlyEffort);
  if (patch.duration !== undefined) set.duration = numericForDb(patch.duration);
  if (patch.revenue !== undefined) set.revenue = numericForDb(patch.revenue);
  if (patch.notes !== undefined) set.notes = patch.notes;
  // billing_type and billing_frequency are independent columns now, so each is set on its
  // own - no cross-field normalization or row lock needed.
  if (patch.billingType !== undefined) {
    set.billingType = patch.billingType ?? DEFAULT_BILLING_TYPE;
  }
  if (patch.billingFrequency !== undefined) {
    set.billingFrequency = normalizeBillingFrequency(patch.billingFrequency);
  }

  if (Object.keys(set).length === 0) {
    // No fields to update. Routes rely on this branch to return the current row when called
    // with an empty patch - `db.update(tasks).set({})` would emit invalid SQL.
    const rows = await exec.select(taskFields).from(tasks).where(eq(tasks.id, id));
    return rows[0] ? mapRow(rows[0]) : null;
  }

  const rows = await exec.update(tasks).set(set).where(eq(tasks.id, id)).returning(taskFields);
  return rows[0] ? mapRow(rows[0]) : null;
};

export const deleteById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ name: string; projectId: string } | null> => {
  const rows = await exec
    .delete(tasks)
    .where(eq(tasks.id, id))
    .returning({ name: tasks.name, projectId: tasks.projectId });
  if (!rows[0]) return null;
  return { name: rows[0].name, projectId: rows[0].projectId };
};

export const findAssignedUserIds = async (
  taskId: string,
  excludeAutomatic = false,
  exec: DbExecutor = db,
): Promise<string[]> => {
  const rows = await exec
    .select({ userId: userTasks.userId })
    .from(userTasks)
    .where(
      and(
        eq(userTasks.taskId, taskId),
        excludeAutomatic
          ? ne(userTasks.assignmentSource, TOP_MANAGER_AUTO_ASSIGNMENT_SOURCE)
          : undefined,
      ),
    );
  return rows.map((r) => r.userId);
};

export const findNameAndProjectId = async (
  taskId: string,
  exec: DbExecutor = db,
  lock = false,
): Promise<{ name: string; projectId: string } | null> => {
  const query = exec
    .select({ name: tasks.name, projectId: tasks.projectId })
    .from(tasks)
    .where(eq(tasks.id, taskId));
  const rows = await (lock ? query.for('update') : query);
  return rows[0] ?? null;
};

// Deletes only manually-assigned rows; top-manager auto-assignments (assignment_source =
// 'top_manager_auto') are preserved so a top manager can't be stripped of access by editing
// the activity's member list. Mirrors projectsRepo.clearNonTopManagerAssignments.
export const clearNonTopManagerAssignments = async (
  taskId: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await executeRows(
    exec,
    sql`DELETE FROM user_tasks
        WHERE task_id = ${taskId} AND assignment_source != ${TOP_MANAGER_AUTO_ASSIGNMENT_SOURCE}`,
  );
};

export const addManualAssignments = async (
  taskId: string,
  userIds: string[],
  exec: DbExecutor = db,
): Promise<number> => {
  if (userIds.length === 0) return 0;
  const inserted = await executeRows<{ user_id: string }>(
    exec,
    sql`INSERT INTO user_tasks (user_id, task_id, assignment_source)
        SELECT unnest(${sql.param(userIds)}::text[]), ${taskId}, ${MANUAL_ASSIGNMENT_SOURCE}
        ON CONFLICT DO NOTHING
        RETURNING user_id`,
  );
  return inserted.length;
};

// Aliased table references shared by the time-entries → tasks join and its callers.
// Both the JOIN expression and the surrounding query MUST use these same aliases ("te"/"t")
// - once a table is aliased, Postgres rejects column refs that name the unaliased table.
//
// Caller is expected to write the FROM/JOIN keywords + table-with-alias as raw SQL
// (`FROM time_entries te`); Drizzle's `${aliasedTable}` in raw templates renders only the
// alias (`"te"`), not `"time_entries" "te"`, so it can't be used directly in FROM. Column
// references via `timeEntriesTe.X` / `tasksT.X` correctly compile to `"te"."x"` / `"t"."x"`
// - that's the part the aliases buy us.
//
// `timeEntriesTe` is module-private - the JOIN chunk and `sumHoursByProjects` are the only
// callers and they all live in this file. `tasksT` is exported because external consumers
// (e.g. `reportsHoursRepo.getTasksSection`) need to reference `t` columns in their own
// surrounding SELECT/JOIN/WHERE clauses (e.g. `JOIN user_tasks ut ON ut.task_id = ${tasksT.id}`).
const timeEntriesTe = alias(timeEntries, 'te');
export const tasksT = alias(tasks, 't');

// Joins time_entries -> tasks via task_id when present, falling back to (project_id, name) for
// rows where task_id is null (legacy entries, or entries created before the matching task
// existed). Use as part of a larger query: the caller's FROM clause must declare the `te` and
// `t` aliases (typically `FROM time_entries te` plus this JOIN).
//
// LATERAL join with `LIMIT 1` ensures exactly one task row per time entry. The previous
// `JOIN tasks t ON (FK) OR (name fallback)` multiplied rows whenever a project contained
// duplicate task names: every legacy entry with `task_id IS NULL` matched all duplicates,
// inflating SUMs/COUNTs in downstream aggregations.
//
// Resolution rule (matches `findIdByProjectAndName`): prefer the FK match when present,
// otherwise pick the lowest task id among `(project_id, name)` siblings - the
// `ORDER BY (id = task_id) DESC NULLS LAST, id ASC` clause sorts the FK match first
// (boolean true > false), then by id for the fallback case.
export const timeEntriesTasksJoin = sql`JOIN LATERAL (
      SELECT t_inner.*
        FROM tasks t_inner
       WHERE t_inner.id = ${timeEntriesTe.taskId}
          OR (${timeEntriesTe.taskId} IS NULL
              AND t_inner.project_id = ${timeEntriesTe.projectId}
              AND t_inner.name = ${timeEntriesTe.task})
       ORDER BY (t_inner.id = ${timeEntriesTe.taskId}) DESC NULLS LAST, t_inner.id ASC
       LIMIT 1
    ) t ON TRUE`;

// Best-effort lookup of a task by (project, name). Duplicate task names within a project resolve
// to the lowest task id; callers store the result so subsequent aggregations remain deterministic
// per entry. Returns null when no matching task exists.
export const findIdByProjectAndName = async (
  projectId: string,
  name: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.name, name)))
    .orderBy(tasks.id)
    .limit(1);
  return rows[0]?.id ?? null;
};

export type TaskHoursScope = {
  /** When set, only tasks assigned to this user are visible. */
  taskAssigneeId?: string;
  /** Time-entry ownership is independent from task visibility. */
  timeEntries:
    | { kind: 'all' }
    | { kind: 'manager'; managerId: string }
    | { kind: 'owner'; userId: string };
};

export const sumHoursByProjects = async (
  projectIds: string[],
  scope: TaskHoursScope,
  exec: DbExecutor = db,
): Promise<Array<{ projectId: string; taskId: string; total: number }>> => {
  if (projectIds.length === 0) return [];
  const taskJoin = scope.taskAssigneeId
    ? sql`${timeEntriesTasksJoin}
          JOIN user_tasks ut ON ut.task_id = ${tasksT.id}`
    : timeEntriesTasksJoin;
  const conditions = [inArray(timeEntriesTe.projectId, projectIds)];

  if (scope.taskAssigneeId) {
    conditions.push(sql`ut.user_id = ${scope.taskAssigneeId}`);
  }
  if (scope.timeEntries.kind === 'owner') {
    conditions.push(sql`${timeEntriesTe.userId} = ${scope.timeEntries.userId}`);
  } else if (scope.timeEntries.kind === 'manager') {
    const managerId = scope.timeEntries.managerId;
    conditions.push(
      sql`(${timeEntriesTe.userId} = ${managerId} OR ${timeEntriesTe.userId} IN (${managedUserIdsSubquerySql(managerId)}))`,
    );
  }

  const query = sql`SELECT ${timeEntriesTe.projectId} AS "projectId", ${tasksT.id} AS "taskId", COALESCE(SUM(${timeEntriesTe.duration}), 0)::float AS total
                      FROM time_entries te
                      ${taskJoin}
                     WHERE ${and(...conditions)}
                     GROUP BY ${timeEntriesTe.projectId}, ${tasksT.id}`;
  const rows = await executeRows<{ projectId: string; taskId: string; total: number }>(exec, query);
  return rows.map((r) => ({ projectId: r.projectId, taskId: r.taskId, total: Number(r.total) }));
};
