import { createHash } from 'node:crypto';
import { type DbExecutor, withDbTransaction } from '../db/drizzle.ts';
import * as clientsRepo from '../repositories/clientsRepo.ts';
import type { TimeEntry } from '../repositories/entriesRepo.ts';
import * as entriesRepo from '../repositories/entriesRepo.ts';
import * as generalSettingsRepo from '../repositories/generalSettingsRepo.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userAssignmentsRepo from '../repositories/userAssignmentsRepo.ts';
import * as userHourlyCostPeriodsRepo from '../repositories/userHourlyCostPeriodsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import * as workUnitsRepo from '../repositories/workUnitsRepo.ts';
import {
  isoDateInTimeZone,
  formatLocalDateOnly,
  parseLocalDateOnly,
  todayLocalDateOnly,
} from '../utils/date.ts';
import { isItalianHoliday } from '../utils/holidays.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { hasScopedActionPermission } from '../utils/permissions.ts';
import {
  isProjectExpiredForTimeEntries,
  isProjectStatusBlockingTimeEntries,
  type ProjectStatus,
} from '../utils/projectStatus.ts';
import {
  optionalLocalizedNonNegativeNumber,
  optionalNonEmptyString,
  parseBooleanField,
  parseDateString,
  parseLocalizedNonNegativeNumber,
  parseQueryBoolean,
  requireNonEmptyString,
} from '../utils/validation.ts';
import { runMutation } from './mutation.ts';
import { notifyTrackerOvertimeForDate } from './overtimeNotifications.ts';

// Cap matches the UI maxLength on the notes inputs (EntryEditDialog,
// WeeklyEntryForm). Bounded server-side so the API rejects oversize
// payloads even when the schema validator is bypassed (e.g., direct
// service calls from MCP tool handlers).
export const MAX_NOTES_LENGTH = 2000;

// A single tracker entry covers one calendar day, so 24h is the largest
// plausible duration. Anything above is either a typo or hostile input
// that would cascade into cost/billing aggregates.
export const MAX_DURATION_HOURS = 24;

export type AuthenticatedActor = {
  id: string;
  permissions: string[];
};

// Mirrors the DB check constraint on time_entries.location. Also reused by
// `PUT /api/general-settings` to validate the `defaultLocation` field.
export const VALID_LOCATIONS = ['remote', 'office', 'customer_premise', 'transfer'] as const;
type ValidLocation = (typeof VALID_LOCATIONS)[number];

const parseOptionalLocation = (
  value: unknown,
  fail: (status: number, message: string) => never,
): ValidLocation | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (!(VALID_LOCATIONS as readonly string[]).includes(value)) {
    fail(400, `Invalid location: ${value}`);
  }
  return value as ValidLocation;
};

export class TimeEntryServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'TimeEntryServiceError';
  }
}

export type ListTimeEntriesResult = {
  entries: TimeEntry[];
  nextCursor: string | null;
  dailyDurationByOwnerDate?: Map<string, number>;
};

export type SanitizedTimeEntry = TimeEntry | Omit<TimeEntry, 'cost' | 'hourlyCost'>;

export const sanitizeTimeEntryCosts = (
  entry: TimeEntry,
  includeCost: boolean,
): SanitizedTimeEntry => {
  if (includeCost) return entry;
  const { cost: _cost, hourlyCost: _hourlyCost, ...visibleEntry } = entry;
  return visibleEntry;
};

const hasPermission = (actor: AuthenticatedActor, permission: string) =>
  actor.permissions.includes(permission);

const hasTrackerPermission = (
  actor: AuthenticatedActor,
  action: 'view' | 'create' | 'update' | 'delete',
) => hasScopedActionPermission(actor.permissions, 'timesheets.tracker', action);

const canWriteExpiredProjectEntries = (actor: AuthenticatedActor) =>
  hasPermission(actor, 'timesheets.expired_projects.create');

type ProjectEntryAvailability = {
  endDate: string | null | undefined;
  status: ProjectStatus | null | undefined;
};

const enforceProjectStatusAllowsTimeEntryChanges = (project: ProjectEntryAvailability) => {
  if (isProjectStatusBlockingTimeEntries(project.status)) {
    fail(403, 'Project status does not allow time entries');
  }
};

const enforceProjectCanAcceptTimeEntries = (
  actor: AuthenticatedActor,
  project: ProjectEntryAvailability,
  entryDate: string,
) => {
  enforceProjectStatusAllowsTimeEntryChanges(project);
  if (!canWriteExpiredProjectEntries(actor) && isProjectExpiredForTimeEntries(project, entryDate)) {
    fail(403, 'Project is expired');
  }
};

const canReadTrackerEntries = (actor: AuthenticatedActor) => hasTrackerPermission(actor, 'view');

const canReadTimeEntryOwner = async (actor: AuthenticatedActor, userId: string, tx?: DbExecutor) =>
  userId === actor.id ||
  hasPermission(actor, 'timesheets.tracker_all.view') ||
  (await workUnitsRepo.isUserManagedBy(actor.id, userId, tx));

export const canReadTrackerEntriesForUser = async (actor: AuthenticatedActor, userId: string) =>
  canReadTrackerEntries(actor) && (await canReadTimeEntryOwner(actor, userId));

const isFullCalendarMonthRange = (fromDate: string | null, toDate: string | null): boolean => {
  if (!fromDate || !toDate) return false;
  const monthKey = fromDate.slice(0, 7);
  if (toDate.slice(0, 7) !== monthKey) return false;
  const year = Number(fromDate.slice(0, 4));
  const month = Number(fromDate.slice(5, 7));
  const daysInMonth = new Date(year, month, 0).getDate();
  return (
    fromDate === `${monthKey}-01` &&
    toDate === `${monthKey}-${String(daysInMonth).padStart(2, '0')}`
  );
};

const fail = (statusCode: number, message: string): never => {
  throw new TimeEntryServiceError(statusCode, message);
};

const badRequest = (message: string): never => fail(400, message);

const requireValid = <T>(result: { ok: true; value: T } | { ok: false; message: string }): T => {
  if (result.ok) return result.value;
  return badRequest(result.message);
};

const enforceDurationMax = (value: number): void => {
  if (value > MAX_DURATION_HOURS) {
    badRequest(`duration must be ${MAX_DURATION_HOURS} hours or fewer`);
  }
};

const parseOptionalNotes = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    return badRequest('notes must be a string');
  }
  if (value.length > MAX_NOTES_LENGTH) {
    return badRequest(`notes must be ${MAX_NOTES_LENGTH} characters or fewer`);
  }
  return value === '' ? null : value;
};

const parseExpectedVersion = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    badRequest('version must be a positive integer');
  }
  return value as number;
};

const SERIALIZATION_FAILURE_SQLSTATE = '40001';
const MAX_SERIALIZABLE_WRITE_ATTEMPTS = 3;

const getDbErrorCode = (err: unknown, depth = 0): string | undefined => {
  if (depth > 3) return undefined;
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string') return code;
  return getDbErrorCode((err as { cause?: unknown }).cause, depth + 1);
};

const retryWrite = async <T>(callback: () => Promise<T>): Promise<T> => {
  const runAttempt = async (attempt: number): Promise<T> => {
    try {
      return await callback();
    } catch (err) {
      if (
        ![SERIALIZATION_FAILURE_SQLSTATE, '40P01'].includes(getDbErrorCode(err) ?? '') ||
        attempt >= MAX_SERIALIZABLE_WRITE_ATTEMPTS
      ) {
        throw err;
      }
      return runAttempt(attempt + 1);
    }
  };

  return runAttempt(1);
};

export const listTimeEntries = async (
  actor: AuthenticatedActor,
  input: {
    userId?: unknown;
    limit?: unknown;
    cursor?: unknown;
    projectId?: unknown;
    fromDate?: unknown;
    toDate?: unknown;
    purpose?: unknown;
  },
): Promise<ListTimeEntriesResult> => {
  const purpose = input.purpose === 'ril' ? 'ril' : 'tracker';
  const hasTrackerRead = canReadTrackerEntries(actor);
  const hasRilRead = hasPermission(actor, 'timesheets.ril.view');
  if (!hasTrackerRead && !(purpose === 'ril' && hasRilRead)) {
    fail(403, 'Insufficient permissions');
  }

  const userId = typeof input.userId === 'string' ? input.userId : undefined;
  const projectId = typeof input.projectId === 'string' ? input.projectId : undefined;
  const limit =
    input.limit === undefined || typeof input.limit === 'number'
      ? input.limit
      : Number.parseInt(String(input.limit), 10);
  const cursor = typeof input.cursor === 'string' ? input.cursor : undefined;
  const fromDate =
    input.fromDate === undefined ? null : requireValid(parseDateString(input.fromDate, 'fromDate'));
  const toDate =
    input.toDate === undefined ? null : requireValid(parseDateString(input.toDate, 'toDate'));
  if (fromDate && toDate && fromDate > toDate) {
    badRequest('fromDate must be on or before toDate');
  }
  if (purpose === 'ril' && !isFullCalendarMonthRange(fromDate, toDate)) {
    badRequest('RIL entry requests require a full calendar month');
  }

  const canViewAll = hasPermission(actor, 'timesheets.tracker_all.view');
  if (userId && !(await canReadTimeEntryOwner(actor, userId))) {
    fail(403, 'Not authorized to view entries for this user');
  }

  const decodedCursor = cursor ? entriesRepo.decodeCursor(cursor) : undefined;
  if (cursor && !decodedCursor) badRequest('cursor is invalid');

  const options = {
    limit,
    cursor: decodedCursor ?? undefined,
    taskAssigneeId:
      input.purpose === 'project' && !hasPermission(actor, 'projects.tasks_all.view')
        ? actor.id
        : undefined,
    projectId,
    fromDate: fromDate ?? undefined,
    toDate: toDate ?? undefined,
  };
  const dailyTotalOptions = {
    projectId,
    fromDate: fromDate ?? undefined,
    toDate: toDate ?? undefined,
  };
  const result = userId
    ? await entriesRepo.listForUser(userId, options)
    : canViewAll
      ? await entriesRepo.listAll(options)
      : await entriesRepo.listForManagerView(actor.id, options);
  const dailyDurationByOwnerDate =
    purpose === 'ril'
      ? userId
        ? await entriesRepo.sumDurationsByOwnerDateForUser(userId, dailyTotalOptions)
        : canViewAll
          ? await entriesRepo.sumDurationsByOwnerDateAll(dailyTotalOptions)
          : await entriesRepo.sumDurationsByOwnerDateForManagerView(actor.id, dailyTotalOptions)
      : undefined;

  return {
    entries: result.entries,
    nextCursor: result.nextCursor ? entriesRepo.encodeCursor(result.nextCursor) : null,
    dailyDurationByOwnerDate,
  };
};

// Older clients and orphaned snapshots can carry only a name. Never silently
// substitute a sibling when an explicit catalog selection is stale or invalid.
const resolveEntryTaskId = async (
  projectId: string,
  task: string,
  value: unknown,
  tx: DbExecutor,
) => {
  if (value == null) return tasksRepo.findIdByProjectAndName(projectId, task, tx);
  const id = requireValid(requireNonEmptyString(value, 'taskId'));
  const selected = await tasksRepo.findNameAndProjectId(id, tx);
  if (selected?.projectId !== projectId || selected.name !== task)
    badRequest('Task does not match the selected project and name');
  return id;
};

const checkOwner = async (
  actor: AuthenticatedActor,
  ownerId: string,
  action: 'create' | 'update' | 'delete',
  tx: DbExecutor,
) => {
  if (ownerId === actor.id || hasPermission(actor, `timesheets.tracker_all.${action}`)) return;
  if (!(await workUnitsRepo.isUserManagedBy(actor.id, ownerId, tx))) {
    fail(
      403,
      action === 'create'
        ? 'Not authorized to create entries for this user'
        : `Not authorized to ${action} this entry`,
    );
  }
};

const checkCatalogAccess = async (
  actor: AuthenticatedActor,
  action: 'create' | 'update',
  ownerId: string,
  clientId: string,
  projectId: string,
  taskId: string | null,
  tx: DbExecutor,
) => {
  if (hasPermission(actor, `timesheets.tracker_all.${action}`)) return;
  const allowed = await Promise.all([
    userAssignmentsRepo.isClientAssignedToUser(ownerId, clientId, tx),
    userAssignmentsRepo.isProjectAssignedToUser(ownerId, projectId, tx),
    taskId ? userAssignmentsRepo.isTaskAssignedToUser(ownerId, taskId, tx) : true,
  ]);
  if (!allowed.every(Boolean))
    fail(
      403,
      action === 'create'
        ? 'Not authorized to create entries for this client, project, or task'
        : 'Not authorized to assign this entry to that client, project, or task',
    );
};

const replayEntry = async (
  actor: AuthenticatedActor,
  action: 'create' | 'update',
  tx: DbExecutor,
  id: string | null,
) => {
  const row = id && (await entriesRepo.findById(id, tx));
  if (!row) return fail(404, 'Entry not found');
  await checkOwner(actor, row.userId, action, tx);
  if (!canReadTrackerEntries(actor) || !(await canReadTimeEntryOwner(actor, row.userId, tx)))
    fail(403, 'Insufficient permissions');
  await checkCatalogAccess(actor, action, row.userId, row.clientId, row.projectId, row.taskId, tx);
  return row;
};

export const createTimeEntry = async (
  actor: AuthenticatedActor,
  input: {
    date?: unknown;
    clientId?: unknown;
    clientName?: unknown;
    projectId?: unknown;
    projectName?: unknown;
    task?: unknown;
    taskId?: unknown;
    notes?: unknown;
    duration?: unknown;
    isPlaceholder?: unknown;
    userId?: unknown;
    location?: unknown;
  },
  key?: string,
): Promise<TimeEntry> => {
  if (!hasTrackerPermission(actor, 'create')) fail(403, 'Insufficient permissions');

  const date = requireValid(parseDateString(input.date, 'date'));

  const clientId = requireValid(requireNonEmptyString(input.clientId, 'clientId'));
  const clientName = requireValid(requireNonEmptyString(input.clientName, 'clientName'));
  const projectId = requireValid(requireNonEmptyString(input.projectId, 'projectId'));
  const projectName = requireValid(requireNonEmptyString(input.projectName, 'projectName'));
  const task = requireValid(requireNonEmptyString(input.task, 'task'));
  const duration = requireValid(optionalLocalizedNonNegativeNumber(input.duration, 'duration'));
  if (duration !== null) enforceDurationMax(duration);

  let targetUserId = actor.id;
  if (input.userId) {
    targetUserId = requireValid(requireNonEmptyString(input.userId, 'userId'));
  }
  const taskId =
    input.taskId == null ? null : requireValid(requireNonEmptyString(input.taskId, 'taskId'));
  const location = parseOptionalLocation(input.location, fail) ?? 'remote';
  const parsedIsPlaceholder = requireValid(parseBooleanField(input, 'isPlaceholder'));
  const notes = parseOptionalNotes(input.notes);
  const resolvedDuration = duration ?? 0;

  const values = {
    date,
    clientId,
    clientName,
    projectId,
    projectName,
    task,
    taskId,
    notes,
    duration: resolvedDuration,
    isPlaceholder: parsedIsPlaceholder ?? false,
    location,
    userId: targetUserId,
  };
  const result = await runMutation({
    userId: actor.id,
    key,
    action: 'entries.create',
    input: values,
    replay: (tx, id) => replayEntry(actor, 'create', tx, id),
    execute: async (tx) => {
      // Serialize per owner while allowing notification FK checks from other owners.
      await usersRepo.lockById(targetUserId, tx, 'no key update');
      await checkOwner(actor, targetUserId, 'create', tx);
      await entriesRepo.lockCatalog(tx, projectId, undefined, taskId);
      const [resolvedTaskId, projectHeader] = await Promise.all([
        resolveEntryTaskId(projectId, task, taskId, tx),
        projectsRepo.findClientIdAndEndDate(projectId, tx),
      ]);
      if (projectHeader === null) return badRequest('Project not found');
      if (projectHeader.clientId !== clientId) {
        badRequest('Project does not belong to the selected client');
      }
      enforceProjectCanAcceptTimeEntries(actor, projectHeader, date);

      await checkCatalogAccess(
        actor,
        'create',
        targetUserId,
        clientId,
        projectId,
        resolvedTaskId,
        tx,
      );
      const hourlyCost = await userHourlyCostPeriodsRepo.findCostForDate(targetUserId, date, tx);
      const created = await entriesRepo.create(
        {
          ...values,
          id: generatePrefixedId('te'),
          taskId: resolvedTaskId,
          hourlyCost,
        },
        tx,
      );
      await notifyTrackerOvertimeForDate(created.userId, created.date, actor.id, tx);
      return { value: created, resourceId: created.id };
    },
  });
  return result.value;
};

export const updateTimeEntry = async (
  actor: AuthenticatedActor,
  id: unknown,
  input: {
    date?: unknown;
    clientId?: unknown;
    projectId?: unknown;
    task?: unknown;
    taskId?: unknown;
    duration?: unknown;
    notes?: unknown;
    isPlaceholder?: unknown;
    location?: unknown;
    version?: unknown;
  },
  key?: string,
): Promise<TimeEntry> => {
  if (!hasTrackerPermission(actor, 'update')) fail(403, 'Insufficient permissions');
  const entryId = requireValid(requireNonEmptyString(id, 'id'));
  const version = parseExpectedVersion(input.version);

  let parsedDuration: number | undefined;
  if (input.duration !== undefined) {
    parsedDuration = requireValid(parseLocalizedNonNegativeNumber(input.duration, 'duration'));
    enforceDurationMax(parsedDuration);
  }

  let validatedNotes: string | null | undefined;
  if (input.notes !== undefined) {
    validatedNotes = parseOptionalNotes(input.notes);
  }

  const date =
    input.date !== undefined ? requireValid(parseDateString(input.date, 'date')) : undefined;
  const clientId =
    input.clientId !== undefined
      ? requireValid(requireNonEmptyString(input.clientId, 'clientId'))
      : undefined;
  const projectId =
    input.projectId !== undefined
      ? requireValid(requireNonEmptyString(input.projectId, 'projectId'))
      : undefined;
  const task =
    input.task !== undefined ? requireValid(requireNonEmptyString(input.task, 'task')) : undefined;

  // (clientId, projectId, task) is a tuple — partial patches risk silently orphaning taskId
  // or 403-ing on assignment checks against a stale field. Require all three together.
  const catalogFieldsSet = [clientId, projectId, task].filter((v) => v !== undefined).length;
  if ((catalogFieldsSet !== 0 || input.taskId != null) && catalogFieldsSet !== 3) {
    badRequest('clientId, projectId, and task must be updated together');
  }
  const catalogChanging = catalogFieldsSet === 3;

  const parsedIsPlaceholder = requireValid(parseBooleanField(input, 'isPlaceholder'));
  const location = parseOptionalLocation(input.location, fail);
  const taskId =
    input.taskId == null ? null : requireValid(requireNonEmptyString(input.taskId, 'taskId'));
  const result = await runMutation({
    userId: actor.id,
    key,
    action: 'entries.update',
    input: {
      entryId,
      version,
      date: date ?? null,
      clientId: clientId ?? null,
      projectId: projectId ?? null,
      task: task ?? null,
      taskId,
      duration: parsedDuration ?? null,
      ...(validatedNotes !== undefined ? { notes: validatedNotes } : {}),
      isPlaceholder: parsedIsPlaceholder ?? null,
      location: location ?? null,
    },
    replay: (tx, id) => replayEntry(actor, 'update', tx, id),
    execute: async (tx) => {
      const context = await entriesRepo.findContext(entryId, tx);
      if (!context) return fail(404, 'Entry not found');
      await usersRepo.lockById(context.userId, tx, 'no key update');
      await checkOwner(actor, context.userId, 'update', tx);
      await entriesRepo.lockCatalog(tx, context.projectId, projectId, taskId);
      const availability = await projectsRepo.findTimeEntryAvailabilityById(context.projectId, tx);
      if (availability) enforceProjectStatusAllowsTimeEntryChanges(availability);

      const dateChanging = date !== undefined && date !== context.date;
      let resolvedTaskId: string | null | undefined;
      // Names are derived server-side from the IDs to keep the denormalized display fields
      // consistent with the FK targets — any clientName/projectName the caller sent is ignored.
      let resolvedClientName: string | undefined;
      let resolvedProjectName: string | undefined;
      if (catalogChanging) {
        // Non-null because catalogFieldsSet === 3 above.
        const effectiveClientId = clientId as string;
        const effectiveProjectId = projectId as string;
        const effectiveTask = task as string;

        const [projectHeader, taskFkLookup, clientNameLookup] = await Promise.all([
          projectsRepo.findClientIdAndName(effectiveProjectId, tx),
          resolveEntryTaskId(effectiveProjectId, effectiveTask, taskId, tx),
          clientsRepo.findName(effectiveClientId, tx),
        ]);
        if (projectHeader === null) return fail(400, 'Project not found');
        if (clientNameLookup === null) return fail(400, 'Client not found');
        if (projectHeader.clientId !== effectiveClientId) {
          badRequest('Project does not belong to the selected client');
        }

        const catalogChangedFromContext =
          effectiveClientId !== context.clientId ||
          effectiveProjectId !== context.projectId ||
          effectiveTask !== context.task ||
          (input.taskId != null && taskFkLookup !== context.taskId);
        if (catalogChangedFromContext || dateChanging) {
          enforceProjectCanAcceptTimeEntries(actor, projectHeader, date ?? context.date);
        }

        resolvedTaskId = taskFkLookup ?? null;
        resolvedProjectName = projectHeader.name;
        resolvedClientName = clientNameLookup;

        await checkCatalogAccess(
          actor,
          'update',
          context.userId,
          effectiveClientId,
          effectiveProjectId,
          resolvedTaskId,
          tx,
        );
      } else if (context.taskId === null) {
        if (
          availability &&
          !isProjectStatusBlockingTimeEntries(availability.status) &&
          (canWriteExpiredProjectEntries(actor) ||
            !isProjectExpiredForTimeEntries(availability, context.date))
        ) {
          const backfill = await tasksRepo.findIdByProjectAndName(
            context.projectId,
            context.task,
            tx,
          );
          if (backfill) resolvedTaskId = backfill;
        }
      }

      if (dateChanging && !catalogChanging) {
        if (availability) enforceProjectCanAcceptTimeEntries(actor, availability, date);
      }

      const hourlyCost = dateChanging
        ? await userHourlyCostPeriodsRepo.findCostForDate(context.userId, date, tx)
        : undefined;
      const update = {
        version,
        date,
        clientId,
        clientName: resolvedClientName,
        projectId,
        projectName: resolvedProjectName,
        task,
        duration: parsedDuration,
        hourlyCost,
        notes: validatedNotes,
        isPlaceholder: parsedIsPlaceholder,
        location,
        taskId: resolvedTaskId,
      };

      const updated = await entriesRepo.update(entryId, update, tx);
      if (updated === null) {
        // Repo returns null for both "row deleted" and "version mismatch" — disambiguate
        // so a concurrent delete surfaces as 404 instead of being masked as 409 (#625).
        const stillExists = (await entriesRepo.findOwner(entryId, tx)) !== null;
        return stillExists
          ? fail(409, 'Entry has changed since it was loaded; reload and retry')
          : fail(404, 'Entry not found');
      }
      await notifyTrackerOvertimeForDate(updated.userId, updated.date, actor.id, tx);

      return { value: updated, resourceId: updated.id };
    },
  });
  return result.value;
};

export const deleteTimeEntry = async (
  actor: AuthenticatedActor,
  id: unknown,
  options: { version?: number; idempotencyKey?: string } = {},
) => {
  if (!hasTrackerPermission(actor, 'delete')) fail(403, 'Insufficient permissions');
  const entryId = requireValid(requireNonEmptyString(id, 'id'));
  const version = options.version === undefined ? undefined : parseExpectedVersion(options.version);
  const value = { message: 'Entry deleted' };
  const result = await runMutation({
    userId: actor.id,
    key: options.idempotencyKey,
    action: 'entries.delete',
    input: { entryId, version: version ?? null },
    execute: async (tx) => {
      const ownerId = await entriesRepo.findOwner(entryId, tx);
      if (!ownerId) return fail(404, 'Entry not found');
      await usersRepo.lockById(ownerId, tx);
      await checkOwner(actor, ownerId, 'delete', tx);
      if (!(await entriesRepo.deleteById(entryId, tx, version))) {
        if (!(await entriesRepo.findOwner(entryId, tx))) return fail(404, 'Entry not found');
        return fail(409, 'Entry has changed since it was loaded; reload and retry');
      }
      return { value, resourceId: ownerId };
    },
    replay: async (tx, ownerId) => {
      if (!ownerId) return fail(404, 'Entry not found');
      await checkOwner(actor, ownerId, 'delete', tx);
      return value;
    },
  });
  return result.value;
};

// Recurring time-entry generation. Supported patterns:
//   - 'daily'                : every weekday in the window
//   - 'weekly'               : same weekday as `recurrence_start`
//   - 'monthly'              : same day-of-month as `recurrence_start`, clamped to month end
//   - 'monthly:<nth>:<dow>'  : Nth (first/second/third/fourth/last) weekday of the month;
//                              `dow` is 0=Sun..6=Sat (matches JS `Date.getDay()`)
//
// Sundays, configured Saturdays, Italian holidays, and days outside the template's
// `[recurrence_start, recurrence_end]` window are skipped. Existing entries (date +
// projectId + task name) are skipped, so re-running is idempotent.

const recurrenceMatches = (day: Date, pattern: string, start: Date): boolean => {
  if (pattern === 'daily') return true;
  if (pattern === 'weekly') return day.getDay() === start.getDay();
  if (pattern === 'monthly') {
    const lastDayOfMonth = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
    return day.getDate() === Math.min(start.getDate(), lastDayOfMonth);
  }
  if (pattern.startsWith('monthly:')) {
    const parts = pattern.split(':');
    if (parts.length !== 3) return false;
    const occurrence = parts[1];
    const targetDow = Number.parseInt(parts[2], 10);
    if (!Number.isInteger(targetDow) || day.getDay() !== targetDow) return false;
    const dom = day.getDate();
    switch (occurrence) {
      case 'first':
        return dom <= 7;
      case 'second':
        return dom > 7 && dom <= 14;
      case 'third':
        return dom > 14 && dom <= 21;
      case 'fourth':
        return dom > 21 && dom <= 28;
      case 'last': {
        const nextWeek = new Date(day);
        nextWeek.setDate(day.getDate() + 7);
        return nextWeek.getMonth() !== day.getMonth();
      }
      default:
        return false;
    }
  }
  return false;
};

export type GenerateRecurringInput = {
  fromDate?: unknown;
  toDate?: unknown;
  userId?: unknown;
};

export type GenerateRecurringResult = {
  generated: TimeEntry[];
  replayed?: boolean;
  generatedCount: number;
  skippedExistingCount: number;
  range: { fromDate: string; toDate: string };
};

const MAX_RECURRING_DAYS = 366;

export const generateRecurringEntries = async (
  actor: AuthenticatedActor,
  input: GenerateRecurringInput,
  refreshTaskId?: string,
  key?: string,
): Promise<GenerateRecurringResult> => {
  if (!hasPermission(actor, 'timesheets.recurring.create')) {
    fail(403, 'Insufficient permissions');
  }

  const fromDate = requireValid(parseDateString(input.fromDate, 'fromDate'));
  const toDate = requireValid(parseDateString(input.toDate, 'toDate'));
  if (fromDate > toDate) badRequest('fromDate must be on or before toDate');

  const fromLocal = parseLocalDateOnly(fromDate);
  const toLocal = parseLocalDateOnly(toDate);
  const windowDays =
    Math.round((toLocal.getTime() - fromLocal.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (windowDays > MAX_RECURRING_DAYS) {
    badRequest(`Date range too large (max ${MAX_RECURRING_DAYS} days)`);
  }

  const providedUserId = requireValid(optionalNonEmptyString(input.userId, 'userId'));
  let targetUserId = actor.id;
  if (providedUserId) {
    targetUserId = providedUserId;
    if (targetUserId !== actor.id && !hasPermission(actor, 'timesheets.tracker_all.create')) {
      const allowed = await workUnitsRepo.isUserManagedBy(actor.id, targetUserId);
      if (!allowed) fail(403, 'Not authorized to generate entries for this user');
    }
  }

  const empty: GenerateRecurringResult = {
    generated: [],
    generatedCount: 0,
    skippedExistingCount: 0,
    range: { fromDate, toDate },
  };
  const authorizeTemplates = async (tx: DbExecutor) => {
    // The owner lock serializes concurrent trips through the absence check.
    await usersRepo.lockById(targetUserId, tx, 'no key update');
    const locked = await entriesRepo.lockRecurring(tx, targetUserId, refreshTaskId);
    const [assignedTemplates, settings] = await Promise.all([
      tasksRepo.listRecurringForUser(targetUserId, tx),
      generalSettingsRepo.get(tx),
    ]);
    // Ignore a newly assigned rule that was not in the locked set until the next generation.
    const recurringTasks = assignedTemplates.filter(
      (task) => locked.has(task.id) && (refreshTaskId === undefined || task.id === refreshTaskId),
    );
    // Editing all tasks permits scoped cleanup, never personal generation without assignment.
    const unassignedTemplate =
      refreshTaskId !== undefined &&
      locked.has(refreshTaskId) &&
      recurringTasks.length === 0 &&
      hasPermission(actor, 'projects.tasks_all.update')
        ? await tasksRepo.findRecurringById(refreshTaskId, tx)
        : null;
    if (recurringTasks.length === 0 && !unassignedTemplate) {
      if (refreshTaskId !== undefined) fail(403, 'Recurring task is unavailable');
      return null;
    }

    const treatSaturdayAsHoliday = settings?.treatSaturdayAsHoliday ?? true;

    const uniqueProjectIds = Array.from(new Set(recurringTasks.map((t) => t.projectId)));
    const projectsByProjectId = await projectsRepo.listNamesByIds(uniqueProjectIds, tx);

    // `listRecurringForUser` already gates on `user_tasks`, but a stale `user_tasks` row can
    // outlive a revoked client/project assignment. Re-apply the same per-row checks
    // `createTimeEntry` runs so the recurring path can't escape an assignment downgrade.
    let allowedTasks = recurringTasks.filter((task) => {
      const project = projectsByProjectId.get(task.projectId);
      return project !== undefined && !isProjectStatusBlockingTimeEntries(project.status);
    });
    if (!hasPermission(actor, 'timesheets.tracker_all.create')) {
      const uniqueClientIds = Array.from(
        new Set(
          allowedTasks
            .map((t) => projectsByProjectId.get(t.projectId)?.clientId)
            .filter((id): id is string => id !== undefined),
        ),
      );
      const allowedProjectIds = Array.from(new Set(allowedTasks.map((t) => t.projectId)));
      const [assignedClients, assignedProjects, assignedTasks] = await Promise.all([
        userAssignmentsRepo.filterAssignedClientIds(targetUserId, uniqueClientIds, tx),
        userAssignmentsRepo.filterAssignedProjectIds(targetUserId, allowedProjectIds, tx),
        userAssignmentsRepo.filterAssignedTaskIds(
          targetUserId,
          allowedTasks.map((t) => t.id),
          tx,
        ),
      ]);
      allowedTasks = allowedTasks.filter((t) => {
        const clientId = projectsByProjectId.get(t.projectId)?.clientId;
        return (
          clientId !== undefined &&
          assignedClients.has(clientId) &&
          assignedProjects.has(t.projectId) &&
          assignedTasks.has(t.id)
        );
      });
    }
    if (allowedTasks.length === 0 && !unassignedTemplate) {
      if (refreshTaskId !== undefined) fail(403, 'Recurring task is unavailable');
      return null;
    }

    return {
      allowedTasks,
      unassignedTemplate,
      projectsByProjectId,
      settings,
      treatSaturdayAsHoliday,
    };
  };
  const materialize = async (tx: DbExecutor): Promise<GenerateRecurringResult> => {
    const context = await authorizeTemplates(tx);
    if (!context) return empty;
    const {
      allowedTasks,
      unassignedTemplate,
      projectsByProjectId,
      settings,
      treatSaturdayAsHoliday,
    } = context;
    const buildPendingEntry = (
      task: (typeof allowedTasks)[number],
      project: NonNullable<ReturnType<typeof projectsByProjectId.get>>,
      dateStr: string,
    ) => {
      const notes = task.notes?.trim() || task.description?.trim() || task.name;
      return {
        id: generatePrefixedId('te'),
        userId: targetUserId,
        date: dateStr,
        clientId: project.clientId,
        clientName: project.clientName,
        projectId: task.projectId,
        projectName: project.projectName,
        task: task.name,
        taskId: task.id,
        notes: notes.slice(0, MAX_NOTES_LENGTH),
        duration: task.recurrenceDuration ?? 0,
        isPlaceholder: true,
        location: settings?.defaultLocation ?? 'remote',
      };
    };
    type PendingEntryCandidate = ReturnType<typeof buildPendingEntry>;
    type PendingEntry = PendingEntryCandidate & { hourlyCost: number };

    type CandidateEntry = { key: string; entry: PendingEntryCandidate };
    const candidates: CandidateEntry[] = [];
    // Distinct templates can share the same name.
    const stagedKeys = new Set<string>();

    for (const task of allowedTasks) {
      if (!task.recurrencePattern) continue;
      const project = projectsByProjectId.get(task.projectId);
      if (!project) continue;

      const templateStart = task.recurrenceStart
        ? parseLocalDateOnly(task.recurrenceStart)
        : fromLocal;
      const templateEnd = task.recurrenceEnd ? parseLocalDateOnly(task.recurrenceEnd) : null;

      const iterStart = templateStart > fromLocal ? templateStart : fromLocal;
      const iterEnd = templateEnd && templateEnd < toLocal ? templateEnd : toLocal;
      if (iterStart > iterEnd) continue;

      for (
        const cursor = new Date(iterStart);
        cursor <= iterEnd;
        cursor.setDate(cursor.getDate() + 1)
      ) {
        const dow = cursor.getDay();
        if (dow === 0) continue;
        if (dow === 6 && treatSaturdayAsHoliday) continue;
        if (isItalianHoliday(cursor)) continue;
        if (!recurrenceMatches(cursor, task.recurrencePattern, templateStart)) continue;

        const dateStr = formatLocalDateOnly(cursor);
        if (
          !canWriteExpiredProjectEntries(actor) &&
          isProjectExpiredForTimeEntries(project, dateStr)
        ) {
          continue;
        }
        const key = JSON.stringify([dateStr, task.projectId, task.id]);
        if (stagedKeys.has(key)) continue;
        stagedKeys.add(key);
        candidates.push({ key, entry: buildPendingEntry(task, project, dateStr) });
      }
    }

    if (candidates.length === 0 && refreshTaskId === undefined) {
      return {
        generated: [],
        generatedCount: 0,
        skippedExistingCount: 0,
        range: { fromDate, toDate },
      };
    }

    if (refreshTaskId !== undefined) {
      const task = unassignedTemplate ?? allowedTasks[0];
      const sample = candidates[0]?.entry;
      await entriesRepo.bulkDelete(
        {
          projectId: task.projectId,
          task: task.name,
          taskId: task.id,
          restrictToManagerScopeOf: hasPermission(actor, 'timesheets.tracker_all.delete')
            ? undefined
            : actor.id,
          placeholderOnly: true,
          preserve: sample
            ? {
                userId: targetUserId,
                dates: candidates.map(({ entry }) => entry.date),
                duration: sample.duration,
                location: sample.location,
                notes: sample.notes,
              }
            : undefined,
        },
        tx,
      );
    }
    const [lockedCostPeriods, existingKeys] = await Promise.all([
      userHourlyCostPeriodsRepo.listInputsForUser(targetUserId, tx),
      entriesRepo.findExistingRecurringKeys(targetUserId, fromDate, toDate, tx),
    ]);
    const pending = candidates.reduce<PendingEntry[]>((entries, candidate) => {
      if (!existingKeys.has(candidate.key)) {
        entries.push({
          ...candidate.entry,
          hourlyCost: userHourlyCostPeriodsRepo.resolveCostForDate(
            lockedCostPeriods,
            candidate.entry.date,
          ),
        });
      }
      return entries;
    }, []);

    if (!pending.length) return { ...empty, skippedExistingCount: candidates.length };
    const inserted = await entriesRepo.createMany(pending, tx);
    const skippedExistingCount = candidates.length - pending.length;
    await Promise.all(
      Array.from(new Set(inserted.map((entry) => entry.date))).map((date) =>
        notifyTrackerOvertimeForDate(targetUserId, date, actor.id, tx),
      ),
    );
    return {
      generated: inserted,
      generatedCount: inserted.length,
      skippedExistingCount,
      range: { fromDate, toDate },
    };
  };
  const result = await retryWrite(() =>
    runMutation({
      userId: actor.id,
      key,
      action: refreshTaskId ? 'entries.refresh' : 'entries.generate',
      input: { targetUserId, fromDate, toDate, taskId: refreshTaskId ?? null },
      execute: async (tx) => ({ value: await materialize(tx) }),
      replay: async (tx) => {
        if (refreshTaskId) await authorizeTemplates(tx);
        return { ...empty, replayed: true };
      },
    }),
  );
  return result.value;
};

const recurrenceToday = (timeZone?: string) => {
  if (timeZone === undefined) return todayLocalDateOnly();
  try {
    const zone = new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
    return isoDateInTimeZone(new Date(), zone);
  } catch (error) {
    if (error instanceof RangeError) return badRequest('Invalid timeZone');
    throw error;
  }
};

export const bulkDeleteTimeEntries = async (
  actor: AuthenticatedActor,
  input: {
    projectId?: unknown;
    task?: unknown;
    taskId?: unknown;
    timeZone?: string;
    futureOnly?: unknown;
    placeholderOnly?: unknown;
  },
  key?: string,
): Promise<{ message: string }> => {
  const canDeleteTrackerEntries = hasTrackerPermission(actor, 'delete');
  const canDeleteRecurringEntries = hasPermission(actor, 'timesheets.recurring.delete');

  if (!canDeleteTrackerEntries && !canDeleteRecurringEntries) {
    fail(403, 'Insufficient permissions');
  }

  const projectId = requireValid(requireNonEmptyString(input.projectId, 'projectId'));
  const task = requireValid(requireNonEmptyString(input.task, 'task'));

  const futureOnlyValue = parseQueryBoolean(input.futureOnly) ?? false;
  const requestedPlaceholderOnly = parseQueryBoolean(input.placeholderOnly) ?? false;
  const placeholderOnlyValue = canDeleteTrackerEntries ? requestedPlaceholderOnly : true;
  const restrictToManagerScopeOf = hasPermission(actor, 'timesheets.tracker_all.delete')
    ? undefined
    : actor.id;

  const taskId =
    input.taskId === undefined
      ? undefined
      : requireValid(requireNonEmptyString(input.taskId, 'taskId'));
  if (key && !taskId) badRequest('taskId required for keyed cleanup');
  const result = await runMutation({
    userId: actor.id,
    key,
    action: 'entries.cleanup',
    input: {
      projectId,
      task,
      taskId: taskId ?? null,
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      futureOnlyValue,
      placeholderOnlyValue,
      restrictToManagerScopeOf: restrictToManagerScopeOf ?? null,
    },
    execute: async (tx) => {
      await entriesRepo.lockCatalog(tx, projectId, undefined, taskId ?? null);
      const deleted = await entriesRepo.bulkDelete(
        {
          projectId,
          task,
          taskId,
          restrictToManagerScopeOf,
          fromDate: futureOnlyValue ? recurrenceToday(input.timeZone) : undefined,
          placeholderOnly: placeholderOnlyValue,
        },
        tx,
      );
      return { value: { message: `Deleted ${deleted} entries` } };
    },
    replay: async () => ({ message: 'Cleanup already applied' }),
  });
  return result.value;
};

type StopRequest = {
  timeZone?: string;
  taskId: string;
  action: 'stop' | 'delete_future' | 'delete_all';
  revision: string;
};

const checkStopAccess = async (actor: AuthenticatedActor, taskId: string, tx: DbExecutor) => {
  if (
    !hasPermission(actor, 'projects.tasks_all.update') &&
    !(await userAssignmentsRepo.isTaskAssignedToUser(actor.id, taskId, tx))
  )
    fail(403, 'Task unavailable');
};

const readStopSnapshot = async (
  actor: AuthenticatedActor,
  taskId: string,
  tx: DbExecutor,
  timeZone?: string,
) => {
  await checkStopAccess(actor, taskId, tx);
  const global = hasPermission(actor, 'timesheets.tracker_all.delete');
  const snapshot = await entriesRepo.stopSnapshot(tx, taskId, actor.id, global);
  await checkStopAccess(actor, taskId, tx);
  if (!snapshot?.task.active) return fail(409, 'Schedule changed');
  const today = recurrenceToday(timeZone);
  const revision = createHash('sha256')
    .update(
      JSON.stringify([actor.id, taskId, global, today, snapshot, ...(timeZone ? [timeZone] : [])]),
    )
    .digest('hex');
  return { ...snapshot, revision, today };
};

export const prepareRecurringStop = async (
  actor: AuthenticatedActor,
  taskId: string,
  source: { entryId?: string; version?: number; timeZone?: string },
) =>
  retryWrite(() =>
    withDbTransaction(async (tx) => {
      const { revision, rows } = await readStopSnapshot(actor, taskId, tx, source.timeZone);
      if (
        (source.entryId !== undefined || source.version !== undefined) &&
        !rows.some((row) => row.id === source.entryId && row.version === source.version)
      )
        return fail(409, 'Selected entry changed');
      return { revision };
    }),
  );

export const stopRecurring = async (
  actor: AuthenticatedActor,
  input: StopRequest,
  key?: string,
) => {
  if (!key) return badRequest('Idempotency-Key required');
  if (input.action !== 'stop' && !hasTrackerPermission(actor, 'delete'))
    return fail(403, 'Insufficient permissions');
  const { taskId, action, revision } = input;
  return retryWrite(() =>
    runMutation<string | null>({
      userId: actor.id,
      action: 'entries.stop',
      key,
      input: { taskId, action, revision, ...(input.timeZone ? { timeZone: input.timeZone } : {}) },
      execute: async (tx) => {
        const current = await readStopSnapshot(actor, taskId, tx, input.timeZone);
        if (current.revision !== revision) return fail(409, 'Schedule or entries changed');
        const ids = current.rows
          .filter(
            (row) =>
              action === 'delete_all' ||
              (row.date >= current.today && (action === 'delete_future' || row.disposable)),
          )
          .map((row) => row.id);
        await tasksRepo.update(taskId, { isRecurring: false }, tx);
        if ((await entriesRepo.deleteSnapshotRows(tx, ids)) !== ids.length)
          return fail(409, 'Entries changed');
        return { value: current.task.name };
      },
      replay: async (tx) => {
        await checkStopAccess(actor, taskId, tx);
        return null;
      },
    }),
  );
};
