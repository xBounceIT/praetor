import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import {
  authenticateToken,
  requireAnyPermission,
  requirePermission,
  requireScopedPermission,
} from '../middleware/auth.ts';
import { dailyDurationOwnerDateKey, type TimeEntry } from '../repositories/entriesRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders } from '../services/mutation.ts';
import { evaluateOvertime } from '../services/overtimeNotifications.ts';
import {
  prepareRecurringStop,
  stopRecurring,
  bulkDeleteTimeEntries,
  createTimeEntry,
  deleteTimeEntry,
  generateRecurringEntries,
  listTimeEntries,
  MAX_DURATION_HOURS,
  MAX_NOTES_LENGTH,
  type SanitizedTimeEntry,
  sanitizeTimeEntryCosts,
  TimeEntryServiceError,
  updateTimeEntry,
} from '../services/timeEntries.ts';
import { canReadCosts } from '../utils/actionCatalog.ts';
import { logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';

import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const entrySchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    date: { type: 'string', format: 'date' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    projectId: { type: 'string' },
    projectName: { type: 'string' },
    task: { type: 'string' },
    taskId: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
    duration: { type: 'number' },
    hourlyCost: { type: 'number' },
    cost: { type: 'number' },
    isPlaceholder: { type: 'boolean' },
    location: { type: 'string' },
    createdAt: { type: 'number' },
    version: { type: 'integer', minimum: 1 },
  },
  // `cost` and `hourlyCost` stay out of `required` because they are stripped at response
  // time when the caller lacks `reports.cost.view`. Everything else is always present.
  required: [
    'id',
    'userId',
    'date',
    'clientId',
    'clientName',
    'projectId',
    'projectName',
    'task',
    'duration',
    'isPlaceholder',
    'location',
    'createdAt',
    'version',
  ],
} as const;

const entryCreateBodySchema = {
  type: 'object',
  properties: {
    date: { type: 'string', format: 'date' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    projectId: { type: 'string' },
    projectName: { type: 'string' },
    task: { type: 'string' },
    taskId: {
      type: ['string', 'null'],
      description: 'Exact task ID within the project. Omit for legacy name matching.',
    },
    notes: { type: ['string', 'null'], maxLength: MAX_NOTES_LENGTH },
    duration: { type: 'number', maximum: MAX_DURATION_HOURS },
    isPlaceholder: { type: 'boolean' },
    userId: { type: 'string' },
    location: { type: 'string' },
  },
  required: ['date', 'clientId', 'clientName', 'projectId', 'projectName', 'task'],
} as const;

const entryUpdateBodySchema = {
  type: 'object',
  // Display names (clientName, projectName) are derived server-side from the IDs and
  // intentionally not part of the update wire format — see `updateTimeEntry`.
  properties: {
    date: { type: 'string', format: 'date' },
    clientId: { type: 'string' },
    projectId: { type: 'string' },
    task: { type: 'string' },
    taskId: {
      type: ['string', 'null'],
      description: 'Exact task ID within the project. Omit for legacy name matching.',
    },
    duration: { type: 'number', maximum: MAX_DURATION_HOURS },
    notes: { type: ['string', 'null'], maxLength: MAX_NOTES_LENGTH },
    isPlaceholder: { type: 'boolean' },
    location: { type: 'string' },
    version: { type: 'integer', minimum: 1 },
  },
  required: ['version'],
} as const;

const entriesListQuerySchema = {
  type: 'object',
  properties: {
    userId: { type: 'string', description: 'Restrict to entries logged by this user.' },
    projectId: {
      type: 'string',
      description:
        'Restrict to entries logged against this project. Combined with any user/manager scoping the actor is already subject to.',
    },
    limit: { type: 'integer', minimum: 1, maximum: 500 },
    cursor: { type: 'string' },
    fromDate: { type: 'string', format: 'date' },
    toDate: { type: 'string', format: 'date' },
    purpose: {
      type: 'string',
      enum: ['ril', 'project'],
      description:
        'Project dashboards apply task visibility in addition to tracker ownership. Scoped readers only receive entries linked by ID to an assigned task.',
    },
  },
} as const;

const entriesListResponseSchema = {
  type: 'object',
  properties: {
    entries: { type: 'array', items: entrySchema },
    nextCursor: { type: ['string', 'null'] },
  },
  required: ['entries', 'nextCursor'],
} as const;

const recurringGenerateBodySchema = {
  type: 'object',
  properties: {
    fromDate: { type: 'string', format: 'date' },
    toDate: { type: 'string', format: 'date' },
    userId: { type: 'string' },
  },
  required: ['fromDate', 'toDate'],
} as const;

const recurringGenerateResponseSchema = {
  type: 'object',
  properties: {
    generated: { type: 'array', items: entrySchema },
    generatedCount: { type: 'integer' },
    replayed: { type: 'boolean' },
    skippedExistingCount: { type: 'integer' },
    range: {
      type: 'object',
      properties: {
        fromDate: { type: 'string', format: 'date' },
        toDate: { type: 'string', format: 'date' },
      },
      required: ['fromDate', 'toDate'],
    },
  },
  required: ['generated', 'generatedCount', 'skippedExistingCount', 'range'],
} as const;

const timeZoneSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 100,
  description:
    'IANA time zone for today (defaults to server local time). Use the same zone for preview and confirmation.',
} as const;

const entriesBulkDeleteQuerySchema = {
  type: 'object',
  properties: {
    projectId: { type: 'string' },
    task: { type: 'string' },
    taskId: {
      type: 'string',
      description: 'Exact task ID within the project. Omit for legacy name matching.',
    },
    timeZone: timeZoneSchema,
    futureOnly: { type: 'boolean' },
    placeholderOnly: { type: 'boolean' },
  },
  required: ['projectId', 'task'],
} as const;

const entryMutationKey = (request: FastifyRequest) => {
  const key = request.headers['idempotency-key'];
  return typeof key === 'string' ? key : undefined;
};

const actorFromRequest = (request: FastifyRequest) => ({
  id: request.user?.id ?? '',
  permissions: request.user?.permissions ?? [],
});

const sanitizeListResult = (
  result: { entries: TimeEntry[]; nextCursor: string | null },
  includeCost: boolean,
): { entries: SanitizedTimeEntry[]; nextCursor: string | null } => ({
  entries: result.entries.map((entry) => sanitizeTimeEntryCosts(entry, includeCost)),
  nextCursor: result.nextCursor,
});

const sanitizeRilListResult = (result: {
  entries: TimeEntry[];
  nextCursor: string | null;
  dailyDurationByOwnerDate?: ReadonlyMap<string, number>;
}): { entries: SanitizedTimeEntry[]; nextCursor: string | null } => ({
  entries: (() => {
    const totalsByOwnerDate =
      result.dailyDurationByOwnerDate ??
      result.entries.reduce((totals, entry) => {
        const key = dailyDurationOwnerDateKey(entry.userId, entry.date);
        totals.set(key, (totals.get(key) ?? 0) + entry.duration);
        return totals;
      }, new Map<string, number>());
    return result.entries.map((entry) => {
      const sanitized = sanitizeTimeEntryCosts(entry, false);
      const dayTotal =
        totalsByOwnerDate.get(dailyDurationOwnerDateKey(entry.userId, entry.date)) ?? 0;
      const exposesOvertimeTotal = evaluateOvertime(entry.date, dayTotal).isOvertime;
      return {
        ...sanitized,
        task: '',
        taskId: null,
        notes: null,
        duration: exposesOvertimeTotal ? entry.duration : 0,
      };
    });
  })(),
  nextCursor: result.nextCursor,
});

const handleTimeEntryServiceError = (err: unknown, reply: FastifyReply) => {
  if (err instanceof TimeEntryServiceError) {
    return reply.code(err.statusCode).send({ error: err.message });
  }
  throw err;
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - List time entries
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.ril.view',
        ),
      ],
      schema: {
        tags: ['entries'],
        summary: 'List time entries',
        querystring: entriesListQuerySchema,
        response: {
          200: entriesListResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { userId, projectId, limit, cursor, fromDate, toDate, purpose } = request.query as {
        userId?: string;
        projectId?: string;
        limit?: number;
        cursor?: string;
        fromDate?: string;
        toDate?: string;
        purpose?: 'ril' | 'project';
      };
      try {
        const result = await listTimeEntries(actorFromRequest(request), {
          userId,
          projectId,
          limit,
          cursor,
          fromDate,
          toDate,
          purpose,
        });
        if (purpose === 'ril') return sanitizeRilListResult(result);
        return sanitizeListResult(result, canReadCosts(request.user?.permissions));
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // POST / - Create time entry
  fastify.post(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireScopedPermission('timesheets.tracker', 'create'),
      ],
      schema: {
        headers: mutationHeaders,
        tags: ['entries'],
        summary: 'Create time entry',
        description:
          'Creates one time entry. Multiple entries for the same user, date, project, and ' +
          'task are allowed. Returns 403 when the selected project is in a status that ' +
          'blocks time entries, or when the entry date is after the project end date and the role lacks ' +
          'timesheets.expired_projects.create.',
        body: entryCreateBodySchema,
        response: {
          201: entrySchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      try {
        const created = await createTimeEntry(
          actorFromRequest(request),
          request.body ?? {},
          entryMutationKey(request),
        );
        return reply
          .code(201)
          .send(sanitizeTimeEntryCosts(created, canReadCosts(request.user?.permissions)));
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // PUT /:id - Update time entry
  fastify.put(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('timesheets.tracker', 'update')],
      schema: {
        headers: mutationHeaders,
        tags: ['entries'],
        summary: 'Update time entry',
        description:
          'Updates one time entry. Returns 409 for a stale version or conflicting key reuse.',
        params: idParamSchema,
        body: entryUpdateBodySchema,
        response: {
          200: entrySchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { id } = request.params as { id: string };
      try {
        const updated = await updateTimeEntry(
          actorFromRequest(request),
          id,
          request.body ?? {},
          entryMutationKey(request),
        );
        return sanitizeTimeEntryCosts(updated, canReadCosts(request.user?.permissions));
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // DELETE /:id - Delete time entry
  fastify.delete(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('timesheets.tracker', 'delete')],
      schema: {
        headers: mutationHeaders,
        tags: ['entries'],
        summary: 'Delete time entry',
        description:
          'Supply the original version to reject stale deletes. Legacy calls without a version delete the current row.',
        querystring: { type: 'object', properties: { version: { type: 'integer', minimum: 1 } } },
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { id } = request.params as { id: string };
      try {
        // Service still returns `{ message }` because the MCP tool surface relays it back to
        // the client; the REST route discards it and returns 204-no-body per REST norms.
        await deleteTimeEntry(actorFromRequest(request), id, {
          version: (request.query as { version?: number }).version,
          idempotencyKey: entryMutationKey(request),
        });
        return reply.code(204).send();
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // POST /recurring/generate - Materialize recurring templates into time entries
  fastify.post(
    '/recurring/generate',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requirePermission('timesheets.recurring.create'),
      ],
      schema: {
        tags: ['entries'],
        headers: mutationHeaders,
        summary: 'Generate time entries from recurring templates',
        description:
          'Walks the active recurring task templates assigned to the target user (or the ' +
          'authenticated user if `userId` is omitted) and inserts a placeholder time entry ' +
          'for every matching day in `[fromDate, toDate]` that does not already have an ' +
          'entry for the same (date, project, task) tuple. Projects in statuses that block ' +
          'time entries are always skipped; dates after a project end date are skipped unless the role has ' +
          'timesheets.expired_projects.create. Idempotent.',
        body: recurringGenerateBodySchema,
        response: {
          200: recurringGenerateResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      try {
        return await generateRecurringEntries(
          actorFromRequest(request),
          request.body ?? {},
          undefined,
          entryMutationKey(request),
        );
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // Keep the destructive option off the ordinary generation endpoint.
  fastify.post(
    '/recurring/refresh',
    {
      preHandler: requireAction('timesheets.tracker.bulk_delete'),
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireScopedPermission('projects.tasks', 'update'),
        requirePermission('timesheets.recurring.create'),
        requireAnyPermission(
          'timesheets.tracker.delete',
          'timesheets.tracker_all.delete',
          'timesheets.recurring.delete',
        ),
      ],
      schema: {
        tags: ['entries'],
        headers: mutationHeaders,
        summary: 'Refresh placeholders after editing a recurring task',
        description:
          'Atomically removes matching placeholders within the caller’s deletion scope and generates the caller’s replacements for the requested window. Requires task update, recurring generation and bulk placeholder deletion permissions.',
        body: {
          type: 'object',
          properties: {
            taskId: { type: 'string', minLength: 1 },
            fromDate: recurringGenerateBodySchema.properties.fromDate,
            toDate: recurringGenerateBodySchema.properties.toDate,
          },
          required: ['taskId', 'fromDate', 'toDate'],
        },
        response: { 200: recurringGenerateResponseSchema, ...standardRateLimitedErrorResponses },
      },
    },
    async (request, reply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { taskId, fromDate, toDate } = request.body as {
        taskId: string;
        fromDate: string;
        toDate: string;
      };
      try {
        return await generateRecurringEntries(
          actorFromRequest(request),
          { fromDate, toDate },
          taskId,
          entryMutationKey(request),
        );
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  const stopAccess = () => ({
    preHandler: requireAction('timesheets.tracker.bulk_delete'),
    onRequest: [
      fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
      authenticateToken,
      requireScopedPermission('projects.tasks', 'update'),
      requireAnyPermission(
        'timesheets.tracker.delete',
        'timesheets.tracker_all.delete',
        'timesheets.recurring.delete',
      ),
    ],
  });
  const revision = { type: 'string', pattern: '^[a-f0-9]{64}$' };
  fastify.get(
    '/recurring/stop/:id',
    {
      ...stopAccess(),
      schema: {
        tags: ['entries'],
        summary: 'Prepare a scoped recurrence stop confirmation',
        params: idParamSchema,
        querystring: {
          type: 'object',
          properties: {
            timeZone: timeZoneSchema,
            entryId: { type: 'string', minLength: 1 },
            version: { type: 'integer', minimum: 1 },
          },
        },
        response: {
          200: { type: 'object', properties: { revision }, required: ['revision'] },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request, reply) => {
      if (!assertAuthenticated(request, reply)) return;
      reply.header('Cache-Control', 'no-store');
      try {
        return await prepareRecurringStop(
          actorFromRequest(request),
          (request.params as { id: string }).id,
          request.query as Parameters<typeof prepareRecurringStop>[2],
        );
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );
  fastify.post(
    '/recurring/stop',
    {
      ...stopAccess(),
      schema: {
        tags: ['entries'],
        summary: 'Stop a schedule and remove the confirmed scoped entries atomically',
        description:
          'stop removes only unedited placeholders from today onward. delete_future removes all scoped entries from today onward. delete_all includes past entries.',
        headers: { ...mutationHeaders, required: ['idempotency-key'] },
        body: {
          type: 'object',
          properties: {
            taskId: { type: 'string', minLength: 1 },
            revision,
            timeZone: timeZoneSchema,
            action: { type: 'string', enum: ['stop', 'delete_future', 'delete_all'] },
          },
          required: ['taskId', 'revision', 'action'],
        },
        response: { 204: { type: 'null' }, ...standardRateLimitedErrorResponses },
      },
    },
    async (request, reply) => {
      if (!assertAuthenticated(request, reply)) return;
      const input = request.body as Parameters<typeof stopRecurring>[1];
      try {
        const result = await stopRecurring(
          actorFromRequest(request),
          input,
          entryMutationKey(request),
        );
        if (!result.replayed)
          await logAudit({
            request,
            action: 'task.updated',
            entityType: 'task',
            entityId: input.taskId,
            details: { targetLabel: result.value ?? input.taskId },
          });
        return reply.code(204).send();
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );

  // DELETE / - Bulk delete entries (for recurring cleanup)
  fastify.delete(
    '/',
    {
      preHandler: requireAction('timesheets.tracker.bulk_delete'),
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'timesheets.tracker.delete',
          'timesheets.tracker_all.delete',
          'timesheets.recurring.delete',
        ),
      ],
      schema: {
        tags: ['entries'],
        headers: mutationHeaders,
        summary: 'Bulk delete time entries',
        description:
          'Deletes entries in `projectId` by `taskId` across renames, or by `task` when no ID is supplied. Callers with only ' +
          '`timesheets.recurring.delete` are limited to placeholder entries, even if ' +
          '`placeholderOnly=false` is supplied; tracker delete permissions can delete all ' +
          'matching entries allowed by their scope.',
        querystring: entriesBulkDeleteQuerySchema,
        response: {
          204: { type: 'null' },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { projectId, task, taskId, futureOnly, placeholderOnly, timeZone } = request.query as {
        projectId: string;
        task: string;
        taskId?: string;
        timeZone?: string;
        futureOnly?: unknown;
        placeholderOnly?: unknown;
      };
      try {
        await bulkDeleteTimeEntries(
          actorFromRequest(request),
          {
            projectId,
            task,
            taskId,
            timeZone,
            futureOnly,
            placeholderOnly,
          },
          entryMutationKey(request),
        );
        return reply.code(204).send();
      } catch (err) {
        return handleTimeEntryServiceError(err, reply);
      }
    },
  );
}
