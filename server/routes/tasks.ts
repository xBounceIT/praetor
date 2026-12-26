import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { withDbTransaction } from '../db/drizzle.ts';
import { guardProjectFields, requireAction } from '../middleware/actionGuard.ts';
import {
  authenticateToken,
  requireAnyPermission,
  requirePermission,
  requireScopedPermission,
} from '../middleware/auth.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userAssignmentsRepo from '../repositories/userAssignmentsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import {
  messageResponseSchema,
  standardErrorResponses,
  standardRateLimitedErrorResponses,
} from '../schemas/common.ts';
import { findIneligibleTaskAssigneeIds } from '../services/taskAssignmentEligibility.ts';
import { MAX_DURATION_HOURS } from '../services/timeEntries.ts';
import { deriveToggleAction, getAuditChangedFields, logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import {
  BILLING_FREQUENCIES,
  DEFAULT_BILLING_TYPE,
  normalizeBillingFrequency,
  normalizeStoredBillingType,
  STORED_BILLING_TYPES,
} from '../utils/billing.ts';
import { todayLocalDateOnly } from '../utils/date.ts';
import { getForeignKeyViolation } from '../utils/db-errors.ts';
import { ForeignKeyError } from '../utils/http-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { requestHasPermission as hasPermission, makeAccessChecker } from '../utils/permissions.ts';
import { projectAmounts } from '../utils/projectEconomics.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  ensureArrayOfStrings,
  optionalDateString,
  optionalEnum,
  optionalLocalizedNonNegativeNumber,
  parseBooleanField,
  requireNonEmptyString,
} from '../utils/validation.ts';

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const taskSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    projectId: { type: 'string' },
    description: { type: ['string', 'null'] },
    isRecurring: { type: 'boolean' },
    recurrencePattern: { type: ['string', 'null'] },
    recurrenceStart: { type: ['string', 'null'] },
    recurrenceEnd: { type: ['string', 'null'] },
    recurrenceDuration: { type: 'number' },
    expectedEffort: { type: 'number' },
    monthlyEffort: { type: 'number' },
    duration: { type: 'number' },
    revenue: { type: 'number' },
    totalRevenue: { type: 'number' },
    notes: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    createdAt: { type: 'number' },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
  },
  required: ['id', 'name', 'projectId', 'isRecurring', 'recurrenceDuration', 'isDisabled'],
} as const;

const taskCreateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    projectId: { type: 'string' },
    description: { type: 'string' },
    isRecurring: { type: 'boolean' },
    recurrencePattern: { type: 'string' },
    recurrenceStart: { type: 'string' },
    recurrenceDuration: { type: 'number', maximum: MAX_DURATION_HOURS },
    monthlyEffort: { type: 'number' },
    duration: { type: 'number' },
    revenue: { type: 'number' },
    notes: { type: 'string' },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
  },
  required: ['name', 'projectId'],
} as const;

const taskUpdateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    isRecurring: { type: 'boolean' },
    recurrencePattern: { type: 'string' },
    recurrenceStart: { type: 'string' },
    recurrenceEnd: {
      type: ['string', 'null'],
      description: 'Send null to remove the end date. Omit to keep the current date.',
    },
    recurrenceDuration: { type: 'number', maximum: MAX_DURATION_HOURS },
    monthlyEffort: { type: 'number' },
    duration: { type: 'number' },
    revenue: { type: 'number' },
    notes: { type: 'string' },
    isDisabled: { type: 'boolean' },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
  },
} as const;

const updateTask = async (id: string, patch: tasksRepo.TaskUpdate) => {
  const invalidRange = (current: tasksRepo.TaskUpdate = {}) => {
    const { recurrenceStart = current.recurrenceStart, recurrenceEnd = current.recurrenceEnd } =
      patch;
    return recurrenceStart != null && recurrenceEnd != null && recurrenceStart > recurrenceEnd;
  };

  // Only a one-sided date edit depends on a stored bound. Lock it until the
  // update commits so simultaneous edits cannot both pass against stale dates.
  const { recurrenceStart: start, recurrenceEnd: end } = patch;
  if ((start && end === undefined) || (end && start === undefined)) {
    return withDbTransaction(async (tx) => {
      const current = await tasksRepo.lockRecurrenceDates(id, tx);
      if (!current) return null;
      if (invalidRange(current)) return 'invalid_dates';
      return tasksRepo.update(id, patch, tx);
    });
  }
  if (invalidRange()) return 'invalid_dates';
  return tasksRepo.update(id, patch);
};

const userIdsSchema = {
  type: 'object',
  properties: {
    userIds: { type: 'array', items: { type: 'string' } },
  },
  required: ['userIds'],
} as const;

const canAccessProject = makeAccessChecker(
  (userId, projectId) => userAssignmentsRepo.isProjectAssignedToUser(userId, projectId),
  'projects.manage_all.view',
);

const canAccessTask = makeAccessChecker(
  (userId, taskId) => userAssignmentsRepo.isTaskAssignedToUser(userId, taskId),
  'projects.tasks_all.view',
);

const canAccessTaskAssignments = async (request: FastifyRequest, taskId: string) =>
  hasPermission(request, 'projects.assignments.view') ||
  (await canAccessTask(request, taskId)) ||
  (await canAccessTask(request, taskId, 'projects.tasks_all.update'));

const resolveTaskHoursScope = (
  request: FastifyRequest,
  actorId: string,
): tasksRepo.TaskHoursScope => {
  const taskAssigneeId = hasPermission(request, 'projects.tasks_all.view') ? undefined : actorId;
  const timeEntries: tasksRepo.TaskHoursScope['timeEntries'] = hasPermission(
    request,
    'timesheets.tracker_all.view',
  )
    ? { kind: 'all' }
    : hasPermission(request, 'timesheets.tracker.view')
      ? { kind: 'manager', managerId: actorId }
      : { kind: 'owner', userId: actorId };

  return { taskAssigneeId, timeEntries };
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - List all tasks
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'projects.tasks.view',
          'projects.tasks_all.view',
          'projects.manage.view',
          'projects.manage_all.view',
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.recurring.view',
        ),
      ],
      schema: {
        tags: ['tasks'],
        summary: 'List tasks',
        description:
          'Revenue and totalRevenue are omitted without projects.economics.view, including for MCP callers.',
        response: {
          200: { type: 'array', items: taskSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const canViewAll = hasPermission(request, 'projects.tasks_all.view');
      const tasks = await (canViewAll
        ? tasksRepo.listAll()
        : tasksRepo.listForUser(request.user.id));
      return tasks.map((task) => projectAmounts(task, request.user?.permissions));
    },
  );

  // POST / - Create task
  fastify.post(
    '/',
    {
      preHandler: guardProjectFields,
      onRequest: [authenticateToken, requireScopedPermission('projects.tasks', 'create')],
      schema: {
        tags: ['tasks'],
        summary: 'Create task',
        description:
          'Requires projects.tasks.create and assignment to the parent project, or projects.tasks_all.create for creation in any project. Project-wide view permissions do not authorize task creation. Providing revenue also requires projects.economics.view and projects.economics.edit.',
        body: taskCreateBodySchema,
        response: {
          201: taskSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const body = (request.body ?? {}) as {
        name: string;
        projectId: string;
        description?: string;
        isRecurring?: boolean;
        recurrencePattern?: string;
        recurrenceStart?: string;
        recurrenceDuration?: number;
        monthlyEffort?: number;
        duration?: number;
        revenue?: number;
        notes?: string;
        billingType?: string;
        billingFrequency?: string;
      };
      const {
        name,
        projectId,
        description,
        recurrencePattern,
        recurrenceStart,
        recurrenceDuration,
        monthlyEffort,
        duration,
        revenue,
        notes,
        billingType,
        billingFrequency,
      } = body;
      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return badRequest(reply, nameResult.message);

      const projectIdResult = requireNonEmptyString(projectId, 'projectId');
      if (!projectIdResult.ok) return badRequest(reply, projectIdResult.message);
      if (!(await canAccessProject(request, projectIdResult.value, 'projects.tasks_all.create'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.create.denied',
          entityType: 'project',
          entityId: projectIdResult.value,
          details: { secondaryLabel: 'project_access_denied' },
        });
      }

      const recurrenceDurationResult = optionalLocalizedNonNegativeNumber(
        recurrenceDuration,
        'recurrenceDuration',
      );
      if (!recurrenceDurationResult.ok) return badRequest(reply, recurrenceDurationResult.message);
      if (
        recurrenceDurationResult.value !== null &&
        recurrenceDurationResult.value > MAX_DURATION_HOURS
      ) {
        return badRequest(reply, `recurrenceDuration must be ${MAX_DURATION_HOURS} hours or fewer`);
      }
      const monthlyEffortResult = optionalLocalizedNonNegativeNumber(
        monthlyEffort,
        'monthlyEffort',
      );
      if (!monthlyEffortResult.ok) return badRequest(reply, monthlyEffortResult.message);
      const taskDurationResult = optionalLocalizedNonNegativeNumber(duration, 'duration');
      if (!taskDurationResult.ok) return badRequest(reply, taskDurationResult.message);
      const revenueResult = optionalLocalizedNonNegativeNumber(revenue, 'revenue');
      if (!revenueResult.ok) return badRequest(reply, revenueResult.message);

      const billingTypeResult = optionalEnum(billingType, STORED_BILLING_TYPES, 'billingType');
      if (!billingTypeResult.ok) return badRequest(reply, billingTypeResult.message);
      const billingFrequencyResult = optionalEnum(
        billingFrequency,
        BILLING_FREQUENCIES,
        'billingFrequency',
      );
      if (!billingFrequencyResult.ok) return badRequest(reply, billingFrequencyResult.message);

      const projectBilling = billingTypeResult.value
        ? null
        : await projectsRepo.findBillingById(projectIdResult.value);
      const taskBillingType =
        billingTypeResult.value ??
        normalizeStoredBillingType(projectBilling?.billingType ?? DEFAULT_BILLING_TYPE);
      const taskBillingFrequency = normalizeBillingFrequency(
        billingFrequencyResult.value ?? projectBilling?.billingFrequency,
      );

      const isRecurringResult = parseBooleanField(body, 'isRecurring');
      if (!isRecurringResult.ok) return badRequest(reply, isRecurringResult.message);
      const isRecurringValue = isRecurringResult.value ?? false;
      let start: string | null = null;
      if (isRecurringValue) {
        const patternResult = requireNonEmptyString(recurrencePattern, 'recurrencePattern');
        if (!patternResult.ok) return badRequest(reply, patternResult.message);
        const recurrenceStartResult = optionalDateString(recurrenceStart, 'recurrenceStart');
        if (!recurrenceStartResult.ok) return badRequest(reply, recurrenceStartResult.message);
        start = recurrenceStartResult.value || todayLocalDateOnly();
      }

      const id = generatePrefixedId('t');

      // Read-only lookup against an existing project row; the FK constraint on the task
      // insert below is the real integrity check. Hoisted out of the txn so we don't hold
      // the txn's connection while waiting on a plain SELECT.
      const clientId = await projectsRepo.findClientId(projectIdResult.value);

      try {
        // Atomicity: task insert + auto-assignments must all succeed or all roll back.
        // Without the transaction, an assignment failure left the task committed but
        // unassigned (orphan) while the handler still returned 500.
        const created = await withDbTransaction(async (tx) => {
          const task = await tasksRepo.create(
            {
              id,
              name: nameResult.value,
              projectId: projectIdResult.value,
              description: description || null,
              isRecurring: isRecurringValue,
              recurrencePattern: recurrencePattern || null,
              recurrenceStart: start,
              recurrenceDuration: recurrenceDurationResult.value || 0,
              monthlyEffort: monthlyEffortResult.value ?? 0,
              duration: taskDurationResult.value ?? 1,
              revenue: revenueResult.value ?? 0,
              notes: notes || null,
              isDisabled: false,
              billingType: taskBillingType,
              billingFrequency: taskBillingFrequency,
            },
            tx,
          );

          const assignmentWrites = [
            userAssignmentsRepo.assignProjectToUser(
              request.user.id,
              projectIdResult.value,
              undefined,
              tx,
            ),
            userAssignmentsRepo.assignTaskToUser(request.user.id, id, undefined, tx),
            userAssignmentsRepo.assignProjectToTopManagers(projectIdResult.value, tx),
            userAssignmentsRepo.assignTaskToTopManagers(id, tx),
          ];
          if (clientId) {
            assignmentWrites.push(
              userAssignmentsRepo.assignClientToUser(request.user.id, clientId, undefined, tx),
              userAssignmentsRepo.assignClientToTopManagers(clientId, tx),
            );
          }
          await Promise.all(assignmentWrites);

          return task;
        });

        // Audit log is best-effort and intentionally outside the transaction: a logging
        // failure must not roll back the resource that was successfully created.
        await logAudit({
          request,
          action: 'task.created',
          entityType: 'task',
          entityId: id,
          details: {
            targetLabel: nameResult.value,
            secondaryLabel: projectIdResult.value,
          },
        });
        return reply.code(201).send(projectAmounts(created, request.user?.permissions));
      } catch (err) {
        if (err instanceof ForeignKeyError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'task.create.invalid',
            entityType: 'task',
            details: { secondaryLabel: 'fk_violation' },
          });
        }
        throw err;
      }
    },
  );

  // Literal path - Fastify's radix-tree router matches this before /:id parameterized routes
  fastify.get(
    '/hours/batch',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'projects.tasks.view',
          'projects.tasks_all.view',
          'projects.manage.view',
          'projects.manage_all.view',
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.recurring.view',
        ),
      ],
      schema: {
        tags: ['tasks'],
        summary: 'Get total logged hours per task for multiple projects',
        description:
          'Returns project maps keyed by stable task ID. Task visibility and time-entry ownership are scoped independently. Viewing totals across all entry owners requires timesheets.tracker_all.view.',
        querystring: {
          type: 'object',
          required: ['projectIds'],
          properties: { projectIds: { type: 'string' } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              additionalProperties: { type: 'number' },
            },
          },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { projectIds } = request.query as { projectIds: string };
      const idsResult = requireNonEmptyString(projectIds, 'projectIds');
      if (!idsResult.ok) return badRequest(reply, idsResult.message);

      const idArray = idsResult.value.split(',').flatMap((s) => {
        const trimmed = s.trim();
        return trimmed ? [trimmed] : [];
      });
      if (idArray.length === 0) return badRequest(reply, 'projectIds must contain at least one ID');
      if (idArray.length > 200) return badRequest(reply, 'projectIds cannot exceed 200 IDs');

      const rows = await tasksRepo.sumHoursByProjects(
        idArray,
        resolveTaskHoursScope(request, request.user.id),
      );

      const hours: Record<string, Record<string, number>> = {};
      for (const row of rows) {
        if (!hours[row.projectId]) hours[row.projectId] = {};
        hours[row.projectId][row.taskId] = row.total;
      }
      return reply.send(hours);
    },
  );

  // GET /hours - Get total hours logged per task for a project
  fastify.get(
    '/hours',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission(
          'projects.tasks.view',
          'projects.tasks_all.view',
          'projects.manage.view',
          'projects.manage_all.view',
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.recurring.view',
        ),
      ],
      schema: {
        tags: ['tasks'],
        summary: 'Get total logged hours per task for a project',
        description:
          'Returns totals keyed by stable task ID. Task visibility and time-entry ownership are scoped independently. Viewing totals across all entry owners requires timesheets.tracker_all.view.',
        querystring: {
          type: 'object',
          required: ['projectId'],
          properties: { projectId: { type: 'string' } },
        },
        response: {
          200: { type: 'object', additionalProperties: { type: 'number' } },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { projectId } = request.query as { projectId: string };
      const projectIdResult = requireNonEmptyString(projectId, 'projectId');
      if (!projectIdResult.ok) return badRequest(reply, projectIdResult.message);

      const rows = await tasksRepo.sumHoursByProjects(
        [projectIdResult.value],
        resolveTaskHoursScope(request, request.user.id),
      );

      const hours: Record<string, number> = {};
      for (const row of rows) hours[row.taskId] = row.total;
      return reply.send(hours);
    },
  );

  // PUT /:id - Update task
  fastify.put(
    '/:id',
    {
      preHandler: guardProjectFields,
      onRequest: [authenticateToken, requireScopedPermission('projects.tasks', 'update')],
      schema: {
        tags: ['tasks'],
        summary: 'Update task',
        description:
          'Providing revenue requires projects.economics.view and projects.economics.edit in addition to task update and scope checks.',
        params: idParamSchema,
        body: taskUpdateBodySchema,
        response: {
          200: taskSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as {
        name?: string;
        description?: string;
        isRecurring?: boolean;
        recurrencePattern?: string;
        recurrenceStart?: string;
        recurrenceEnd?: string | null;
        isDisabled?: boolean;
        recurrenceDuration?: number;
        monthlyEffort?: number;
        duration?: number;
        revenue?: number;
        notes?: string;
        billingType?: string;
        billingFrequency?: string;
      };
      const {
        name,
        description,
        recurrencePattern,
        recurrenceStart,
        recurrenceEnd,
        recurrenceDuration,
        monthlyEffort,
        duration,
        revenue,
        isDisabled,
        notes,
        billingType,
        billingFrequency,
      } = body;
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      if (!(await canAccessTask(request, idResult.value, 'projects.tasks_all.update'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.update.denied',
          entityType: 'task',
          entityId: idResult.value,
          details: { secondaryLabel: 'task_access_denied' },
        });
      }
      const recurrenceDurationResult = optionalLocalizedNonNegativeNumber(
        recurrenceDuration,
        'recurrenceDuration',
      );
      if (!recurrenceDurationResult.ok) return badRequest(reply, recurrenceDurationResult.message);
      if (
        recurrenceDurationResult.value !== null &&
        recurrenceDurationResult.value > MAX_DURATION_HOURS
      ) {
        return badRequest(reply, `recurrenceDuration must be ${MAX_DURATION_HOURS} hours or fewer`);
      }
      const monthlyEffortResult = optionalLocalizedNonNegativeNumber(
        monthlyEffort,
        'monthlyEffort',
      );
      if (!monthlyEffortResult.ok) return badRequest(reply, monthlyEffortResult.message);
      const taskDurationResult = optionalLocalizedNonNegativeNumber(duration, 'duration');
      if (!taskDurationResult.ok) return badRequest(reply, taskDurationResult.message);
      const revenueResult = optionalLocalizedNonNegativeNumber(revenue, 'revenue');
      if (!revenueResult.ok) return badRequest(reply, revenueResult.message);
      const billingTypeResult = optionalEnum(billingType, STORED_BILLING_TYPES, 'billingType');
      if (!billingTypeResult.ok) return badRequest(reply, billingTypeResult.message);
      const billingFrequencyResult = optionalEnum(
        billingFrequency,
        BILLING_FREQUENCIES,
        'billingFrequency',
      );
      if (!billingFrequencyResult.ok) return badRequest(reply, billingFrequencyResult.message);

      const startResult = optionalDateString(recurrenceStart, 'recurrenceStart');
      if (!startResult.ok) return badRequest(reply, startResult.message);
      const endResult = optionalDateString(recurrenceEnd, 'recurrenceEnd');
      if (!endResult.ok) return badRequest(reply, endResult.message);

      const isRecurringResult = parseBooleanField(body, 'isRecurring');
      if (!isRecurringResult.ok) return badRequest(reply, isRecurringResult.message);
      const isRecurringValue = isRecurringResult.value;

      const updated = await updateTask(idResult.value, {
        name: name || undefined,
        description: description || undefined,
        isRecurring: isRecurringValue,
        recurrencePattern: recurrencePattern || undefined,
        recurrenceStart: startResult.value ?? undefined,
        recurrenceEnd: recurrenceEnd === null ? null : (endResult.value ?? undefined),
        // optionalLocalizedNonNegativeNumber returns null when the body field is omitted; the
        // dynamic-SET in tasksRepo.update would interpret null as "set to NULL" and clobber the
        // existing recurrence_duration. Forward undefined instead so the column is left alone.
        recurrenceDuration: recurrenceDurationResult.value ?? undefined,
        isDisabled,
        monthlyEffort: monthlyEffortResult.value ?? undefined,
        duration: taskDurationResult.value ?? undefined,
        revenue: revenueResult.value ?? undefined,
        notes,
        billingType: billingTypeResult.value ?? undefined,
        billingFrequency: billingFrequencyResult.value ?? undefined,
      });

      if (updated === 'invalid_dates') {
        return badRequest(reply, 'recurrenceStart must be on or before recurrenceEnd');
      }
      if (!updated) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Task not found',
          action: 'task.update.not_found',
          entityType: 'task',
          entityId: idResult.value,
        });
      }

      const action = deriveToggleAction(
        getAuditChangedFields({
          name,
          description,
          isRecurring: isRecurringValue,
          recurrencePattern,
          recurrenceStart,
          recurrenceEnd,
          recurrenceDuration,
          monthlyEffort,
          duration,
          revenue,
          billingType,
          billingFrequency,
          isDisabled,
        }),
        'isDisabled',
        'task.updated',
        'task.disabled',
        'task.enabled',
        isDisabled,
      );

      await logAudit({
        request,
        action,
        entityType: 'task',
        entityId: idResult.value,
        details: {
          targetLabel: updated.name,
          secondaryLabel: updated.projectId,
        },
      });
      return projectAmounts(updated, request.user?.permissions);
    },
  );

  // DELETE /:id - Delete task
  fastify.delete(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('projects.tasks', 'delete')],
      schema: {
        tags: ['tasks'],
        summary: 'Delete task',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      if (!(await canAccessTask(request, idResult.value, 'projects.tasks_all.delete'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.delete.denied',
          entityType: 'task',
          entityId: idResult.value,
          details: { secondaryLabel: 'task_access_denied' },
        });
      }

      const deleted = await tasksRepo.deleteById(idResult.value);
      if (!deleted) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Task not found',
          action: 'task.delete.not_found',
          entityType: 'task',
          entityId: idResult.value,
        });
      }

      await logAudit({
        request,
        action: 'task.deleted',
        entityType: 'task',
        entityId: idResult.value,
        details: {
          targetLabel: deleted.name,
          secondaryLabel: deleted.projectId,
        },
      });
      return reply.code(204).send();
    },
  );

  // GET /:id/users - Get assigned users
  fastify.get(
    '/:id/users',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission(
          'projects.assignments.view',
          'projects.assignments.update',
          'projects.tasks.update',
          'projects.tasks_all.update',
        ),
      ],
      schema: {
        tags: ['tasks'],
        summary: 'Get task user assignments',
        params: idParamSchema,
        querystring: {
          type: 'object',
          properties: {
            excludeAutomatic: {
              type: 'boolean',
              description:
                'Exclude automatic top manager assignments from the manual assignment editor.',
            },
          },
        },
        response: {
          200: { type: 'array', items: { type: 'string' } },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      // `projects.assignments.view` is the "view all assignments" marker (issue #720). Without it,
      // access stays scoped to membership or an all-tasks capability (view or update).
      if (!(await canAccessTaskAssignments(request, idResult.value))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.assigned_users_view.denied',
          entityType: 'task',
          entityId: idResult.value,
          details: { secondaryLabel: 'task_access_denied' },
        });
      }
      const { excludeAutomatic = false } = request.query as { excludeAutomatic?: boolean };
      return tasksRepo.findAssignedUserIds(idResult.value, excludeAutomatic);
    },
  );

  fastify.put(
    '/:id/users/:userId',
    {
      preHandler: requireAction('projects.assignments.tasks'),
      onRequest: [authenticateToken, requirePermission('projects.assignments.update')],
      schema: {
        tags: ['tasks'],
        summary: 'Add one user to a task',
        description:
          'Applies the same task scope and user eligibility as bulk assignment. Repeating an eligible association leaves it and all other assignments unchanged.',
        params: {
          type: 'object',
          properties: { ...idParamSchema.properties, userId: { type: 'string' } },
          required: ['id', 'userId'],
        },
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as { id: string; userId: string };
      const taskId = requireNonEmptyString(params.id, 'id');
      if (!taskId.ok) return badRequest(reply, taskId.message);
      const userId = requireNonEmptyString(params.userId, 'userId');
      if (!userId.ok) return badRequest(reply, userId.message);
      const entity = { entityType: 'task', entityId: taskId.value };

      if (!(await canAccessTaskAssignments(request, taskId.value))) {
        return replyError(request, reply, {
          ...entity,
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.assign_users.denied',
          details: { secondaryLabel: 'task_access_denied' },
        });
      }

      const taskNotFound = () =>
        replyError(request, reply, {
          ...entity,
          statusCode: 404,
          message: 'Task not found',
          action: 'task.assign_users.not_found',
        });
      const task = await tasksRepo.findNameAndProjectId(taskId.value);
      if (!task) return taskNotFound();

      let inserted: number | null;
      try {
        inserted = await withDbTransaction(async (tx) => {
          // Use the same user lock as Users → Tasks so its expected snapshot sees concurrent additions.
          if (!(await usersRepo.lockById(userId.value, tx))) return null;
          const ineligible = await findIneligibleTaskAssigneeIds(request, [userId.value], tx);
          if (ineligible.length) return null;
          return tasksRepo.addManualAssignments(taskId.value, [userId.value], tx);
        });
      } catch (error) {
        if (getForeignKeyViolation(error)) return taskNotFound();
        throw error;
      }
      if (inserted === null) return badRequest(reply, 'User is not eligible for task assignment');
      if (inserted > 0) {
        await logAudit({
          request,
          ...entity,
          action: 'task.users_assigned',
          details: { targetLabel: task.name, counts: { users: inserted } },
        });
      }
      return reply.code(204).send();
    },
  );

  // POST /:id/users - Update assigned users
  fastify.post(
    '/:id/users',
    {
      preHandler: requireAction('projects.assignments.tasks'),
      onRequest: [authenticateToken, requirePermission('projects.assignments.update')],
      schema: {
        tags: ['tasks'],
        summary: 'Update task user assignments',
        description:
          'Requires projects.assignments.update. Task update permissions do not authorize assignment changes. Assignees must be active, eligible users visible to the caller.',
        params: idParamSchema,
        body: userIdsSchema,
        response: {
          200: messageResponseSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { userIds } = request.body as { userIds: string[] };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      // `projects.assignments.view` is the "manages all assignments" marker (issue #720). Without
      // it, editing stays scoped to membership or an all-tasks capability (view or update).
      if (!(await canAccessTaskAssignments(request, idResult.value))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'task.assign_users.denied',
          entityType: 'task',
          entityId: idResult.value,
          details: { secondaryLabel: 'task_access_denied' },
        });
      }

      const userIdsResult = ensureArrayOfStrings(userIds, 'userIds');
      if (!userIdsResult.ok) return badRequest(reply, userIdsResult.message);
      const validUserIds = userIdsResult.value;

      const taskMeta = await tasksRepo.findNameAndProjectId(idResult.value);
      if (!taskMeta) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Task not found',
          action: 'task.assign_users.not_found',
          entityType: 'task',
          entityId: idResult.value,
        });
      }

      const ineligibleUserIds = await withDbTransaction(async (tx) => {
        const invalidIds = await findIneligibleTaskAssigneeIds(request, validUserIds, tx);
        if (invalidIds.length > 0) return invalidIds;

        await tasksRepo.clearNonTopManagerAssignments(idResult.value, tx);
        await tasksRepo.addManualAssignments(idResult.value, validUserIds, tx);
        return [];
      });
      if (ineligibleUserIds.length > 0) {
        return badRequest(reply, 'userIds contains users who are not eligible for task assignment');
      }

      await logAudit({
        request,
        action: 'task.users_assigned',
        entityType: 'task',
        entityId: idResult.value,
        details: {
          targetLabel: taskMeta.name,
          counts: { users: validUserIds.length },
        },
      });
      return { message: 'Task assignments updated' };
    },
  );
}
