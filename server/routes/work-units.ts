import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type DbExecutor, withDbTransaction } from '../db/drizzle.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requireScopedPermission } from '../middleware/auth.ts';
import * as workUnitsRepo from '../repositories/workUnitsRepo.ts';
import { messageResponseSchema, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { deriveToggleAction, getAuditChangedFields, logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { NotFoundError } from '../utils/http-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { requestHasPermission as hasPermission, makeAccessChecker } from '../utils/permissions.ts';
import { replyError } from '../utils/replyError.ts';
import {
  sameAssignmentIds,
  badRequest,
  ensureArrayOfStrings,
  optionalNonEmptyString,
  requireNonEmptyArrayOfStrings,
  requireNonEmptyString,
} from '../utils/validation.ts';

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const managerSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
  },
  required: ['id', 'name'],
} as const;

const workUnitSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    managers: { type: 'array', items: managerSchema },
    members: { type: 'array', items: managerSchema },
    description: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    userCount: { type: 'number' },
  },
  required: ['id', 'name', 'managers', 'isDisabled', 'userCount'],
} as const;

const workUnitCreateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    managerIds: { type: 'array', items: { type: 'string' } },
    description: { type: 'string' },
  },
  required: ['name', 'managerIds'],
} as const;

const expectedIdsSchema = {
  type: 'array',
  items: { type: 'string' },
  description:
    'IDs originally loaded for this list. A changed set returns 409 stale_assignments before any writes.',
} as const;

const workUnitUpdateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    managerIds: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Only newly appointed managers are automatically added as members. Retained and removed managers keep their current membership.',
    },
    description: { type: 'string' },
    isDisabled: { type: 'boolean' },
    expectedManagerIds: expectedIdsSchema,
    expectedUserIds: expectedIdsSchema,
  },
} as const;

const workUnitUsersBodySchema = {
  type: 'object',
  properties: {
    expectedUserIds: expectedIdsSchema,
    userIds: { type: 'array', items: { type: 'string' } },
  },
  required: ['userIds'],
} as const;

type AssignmentSnapshot = { expectedManagerIds?: string[]; expectedUserIds?: string[] };

// Both writers lock the parent before reading the lists. Changing managers can also add members.
const lockForUpdate = async (request: FastifyRequest, id: string, tx: DbExecutor) => {
  if (!(await workUnitsRepo.lockById(id, tx))) return null;
  const { expectedManagerIds, expectedUserIds } = request.body as AssignmentSnapshot;
  const current = await workUnitsRepo.findById(id, tx);
  if (!current) return null;
  if (
    !hasPermission(request, 'hr.work_units_all.update') &&
    !current.managers.some((manager) => manager.id === request.user?.id)
  )
    return 'denied';
  if (
    (expectedManagerIds &&
      !sameAssignmentIds(
        current.managers.map((m) => m.id),
        expectedManagerIds,
      )) ||
    (expectedUserIds &&
      !sameAssignmentIds(
        current.members.map((m) => m.id),
        expectedUserIds,
      ))
  )
    return 'stale';
  return current;
};

const assignmentError = (
  request: FastifyRequest,
  reply: FastifyReply,
  id: string,
  reason: 'denied' | 'stale',
) =>
  replyError(request, reply, {
    statusCode: reason === 'stale' ? 409 : 403,
    errorCode: reason === 'stale' ? 'stale_assignments' : undefined,
    message: reason === 'stale' ? 'Assignments changed since they were loaded' : 'Access denied',
    action: reason === 'stale' ? 'work_unit.assignments.conflict' : 'work_unit.assignments.denied',
    entityType: 'work_unit',
    entityId: id,
  });

const canAccessWorkUnit = makeAccessChecker(
  (userId, unitId) => workUnitsRepo.isUserManagerOfUnit(userId, unitId),
  'hr.work_units_all.view',
);

const canAssignManagers = async (
  request: FastifyRequest,
  managerIds: string[],
  allScopePermission: string,
): Promise<boolean> => {
  if (hasPermission(request, allScopePermission)) return true;

  const actorId = request.user?.id;
  if (!actorId || !managerIds.includes(actorId)) return false;

  const allowedManagerIds = new Set([
    actorId,
    ...(await workUnitsRepo.listManagedUserIds(actorId)),
  ]);
  return managerIds.every((managerId) => allowedManagerIds.has(managerId));
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - List work units
  fastify.get(
    '/',
    {
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'view')],
      schema: {
        tags: ['work-units'],
        summary: 'List work units',
        response: {
          200: { type: 'array', items: workUnitSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      if (hasPermission(request, 'hr.work_units_all.view')) {
        return workUnitsRepo.listAll();
      }
      return workUnitsRepo.listManagedBy(request.user.id);
    },
  );

  // POST / - Create work unit
  fastify.post(
    '/',
    {
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'create')],
      schema: {
        tags: ['work-units'],
        summary: 'Create work unit',
        description:
          'Without hr.work_units_all.create, the caller must remain a manager and can assign only users already in their managed HR scope.',
        body: workUnitCreateBodySchema,
        response: {
          201: workUnitSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { name, managerIds, description } = request.body as {
        name?: string;
        managerIds?: string[];
        description?: string;
      };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return badRequest(reply, nameResult.message);

      const managerIdsResult = requireNonEmptyArrayOfStrings(managerIds, 'managerIds');
      if (!managerIdsResult.ok) return badRequest(reply, managerIdsResult.message);

      if (!(await canAssignManagers(request, managerIdsResult.value, 'hr.work_units_all.create'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Access denied',
          action: 'work_unit.create.denied',
          entityType: 'work_unit',
          details: { secondaryLabel: 'manager_scope_denied' },
        });
      }

      const id = generatePrefixedId('wu');
      const w = await withDbTransaction(async (tx) => {
        await workUnitsRepo.create(
          { id, name: nameResult.value, description: description ?? null },
          tx,
        );
        await workUnitsRepo.addManagers(id, managerIdsResult.value, tx);
        await workUnitsRepo.addUsersToUnit(id, managerIdsResult.value, tx);
        const created = await workUnitsRepo.findById(id, tx);
        // The row was inserted moments ago in this same transaction; null here would mean a
        // concurrent DELETE inside the tx, which doesn't happen on this path.
        if (!created) throw new Error(`work_units row ${id} missing after insert`);
        return created;
      });

      await logAudit({
        request,
        action: 'work_unit.created',
        entityType: 'work_unit',
        entityId: id,
        details: {
          targetLabel: w.name,
          counts: { users: w.userCount },
        },
      });
      return reply.code(201).send(w);
    },
  );

  // PUT /:id - Update work unit
  fastify.put(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'update')],
      schema: {
        tags: ['work-units'],
        summary: 'Update work unit',
        description:
          'Without hr.work_units_all.update, the caller must manage the target work unit and, when changing managers, must remain a manager and assign only users in their managed HR scope.',
        params: idParamSchema,
        body: workUnitUpdateBodySchema,
        response: {
          200: workUnitSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { name, managerIds, description, isDisabled } = request.body as {
        name?: string;
        managerIds?: string[];
        description?: string;
        isDisabled?: boolean;
      };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!(await canAccessWorkUnit(request, idResult.value, 'hr.work_units_all.update'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Access denied',
          action: 'work_unit.update.denied',
          entityType: 'work_unit',
          entityId: idResult.value,
          details: { secondaryLabel: 'not_unit_manager' },
        });
      }

      const nameResult = name !== undefined ? optionalNonEmptyString(name, 'name') : null;
      if (nameResult && !nameResult.ok) return badRequest(reply, nameResult.message);

      const managerIdsResult =
        managerIds !== undefined ? ensureArrayOfStrings(managerIds, 'managerIds') : null;
      if (managerIdsResult && !managerIdsResult.ok) {
        return badRequest(reply, managerIdsResult.message);
      }

      if (
        managerIdsResult?.ok &&
        !(await canAssignManagers(request, managerIdsResult.value, 'hr.work_units_all.update'))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Access denied',
          action: 'work_unit.update.denied',
          entityType: 'work_unit',
          entityId: idResult.value,
          details: { secondaryLabel: 'manager_scope_denied' },
        });
      }

      let w: workUnitsRepo.WorkUnit | null | 'stale' | 'denied';
      try {
        w = await withDbTransaction(async (tx) => {
          const current = await lockForUpdate(request, idResult.value, tx);
          if (typeof current === 'string') return current;
          if (!current) throw new NotFoundError('Work unit');

          await workUnitsRepo.updateFields(
            idResult.value,
            {
              name: nameResult?.value,
              description,
              isDisabled,
            },
            tx,
          );

          if (managerIdsResult?.ok) {
            const previousIds = current.managers.map((manager) => manager.id);
            if (!sameAssignmentIds(previousIds, managerIdsResult.value)) {
              const previous = new Set(previousIds);
              const added = managerIdsResult.value.filter((id) => !previous.has(id));
              await workUnitsRepo.clearManagers(idResult.value, tx);
              await Promise.all([
                workUnitsRepo.addManagers(idResult.value, managerIdsResult.value, tx),
                workUnitsRepo.addUsersToUnit(idResult.value, added, tx),
              ]);
            }
          }

          return workUnitsRepo.findById(idResult.value, tx);
        });
      } catch (err) {
        if (err instanceof NotFoundError) {
          return replyError(request, reply, {
            statusCode: 404,
            message: err.message,
            action: 'work_unit.update.not_found',
            entityType: 'work_unit',
            entityId: idResult.value,
          });
        }
        throw err;
      }

      if (typeof w === 'string') return assignmentError(request, reply, idResult.value, w);
      if (!w) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Work unit not found',
          action: 'work_unit.update.not_found',
          entityType: 'work_unit',
          entityId: idResult.value,
        });
      }

      const action = deriveToggleAction(
        getAuditChangedFields({ name, managerIds, description, isDisabled }),
        'isDisabled',
        'work_unit.updated',
        'work_unit.disabled',
        'work_unit.enabled',
        isDisabled,
      );

      await logAudit({
        request,
        action,
        entityType: 'work_unit',
        entityId: idResult.value,
        details: {
          targetLabel: w.name,
          counts: { users: w.userCount },
        },
      });
      return w;
    },
  );

  // DELETE /:id - Delete work unit
  fastify.delete(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'delete')],
      schema: {
        tags: ['work-units'],
        summary: 'Delete work unit',
        description:
          'Without hr.work_units_all.delete, the caller must manage the target work unit.',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!(await canAccessWorkUnit(request, idResult.value, 'hr.work_units_all.delete'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Access denied',
          action: 'work_unit.delete.denied',
          entityType: 'work_unit',
          entityId: idResult.value,
          details: { secondaryLabel: 'not_unit_manager' },
        });
      }

      const deleted = await workUnitsRepo.deleteById(idResult.value);
      if (!deleted) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Work unit not found',
          action: 'work_unit.delete.not_found',
          entityType: 'work_unit',
          entityId: idResult.value,
        });
      }

      await logAudit({
        request,
        action: 'work_unit.deleted',
        entityType: 'work_unit',
        entityId: idResult.value,
        details: {
          targetLabel: deleted.name,
        },
      });
      return reply.code(204).send();
    },
  );

  // GET /:id/users - Get users in work unit
  fastify.get(
    '/:id/users',
    {
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'view')],
      schema: {
        tags: ['work-units'],
        summary: 'Get users in work unit',
        params: idParamSchema,
        response: {
          200: { type: 'array', items: { type: 'string' } },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!hasPermission(request, 'hr.work_units_all.view')) {
        const isManager = await workUnitsRepo.isUserManagerOfUnit(request.user.id, idResult.value);
        if (!isManager) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Access denied',
            action: 'work_unit.view.denied',
            entityType: 'work_unit',
            entityId: idResult.value,
            details: { secondaryLabel: 'not_unit_manager' },
          });
        }
      }

      return workUnitsRepo.findUserIds(idResult.value);
    },
  );

  // POST /:id/users - Update users in work unit
  fastify.post(
    '/:id/users',
    {
      preHandler: requireAction('hr.work_units.assign'),
      onRequest: [authenticateToken, requireScopedPermission('hr.work_units', 'update')],
      schema: {
        tags: ['work-units'],
        summary: 'Update work unit users',
        description:
          'Without hr.work_units_all.update, the caller must manage the target work unit.',
        params: idParamSchema,
        body: workUnitUsersBodySchema,
        response: {
          200: messageResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { userIds } = request.body as { userIds?: string[] };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!(await canAccessWorkUnit(request, idResult.value, 'hr.work_units_all.update'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Access denied',
          action: 'work_unit.assign_users.denied',
          entityType: 'work_unit',
          entityId: idResult.value,
          details: { secondaryLabel: 'not_unit_manager' },
        });
      }

      const userIdsResult = ensureArrayOfStrings(userIds, 'userIds');
      if (!userIdsResult.ok) return badRequest(reply, userIdsResult.message);

      const unit = await withDbTransaction(async (tx) => {
        const current = await lockForUpdate(request, idResult.value, tx);
        if (!current || typeof current === 'string') return current;
        await workUnitsRepo.clearUsers(idResult.value, tx);
        await workUnitsRepo.addUsersToUnit(idResult.value, userIdsResult.value, tx);
        return current;
      });
      if (typeof unit === 'string') return assignmentError(request, reply, idResult.value, unit);
      if (!unit) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Work unit not found',
          action: 'work_unit.assign_users.not_found',
          entityType: 'work_unit',
          entityId: idResult.value,
        });
      }

      await logAudit({
        request,
        action: 'work_unit.users_updated',
        entityType: 'work_unit',
        entityId: idResult.value,
        details: {
          targetLabel: unit.name,
          counts: { users: userIdsResult.value.length },
        },
      });
      return { message: 'Work unit users updated' };
    },
  );
}
