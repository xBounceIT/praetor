import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requireScopedPermission } from '../middleware/auth.ts';
import * as workUnitsRepo from '../repositories/workUnitsRepo.ts';
import { messageResponseSchema, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { deriveToggleAction, getAuditChangedFields, stageAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { getForeignKeyViolation } from '../utils/db-errors.ts';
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

const versionSchema = { type: 'string', pattern: '^[a-f0-9]{64}$' } as const;
const workUnitSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    managers: { type: 'array', items: managerSchema },
    members: { type: 'array', items: managerSchema },
    description: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    detailsVersion: {
      ...versionSchema,
      description: 'Snapshot of name, description and disabled state for PUT.',
    },
    version: { ...versionSchema, description: 'Includes manager and member sets for DELETE.' },
    userCount: { type: 'number' },
  },
  required: ['id', 'name', 'managers', 'isDisabled', 'userCount'],
} as const;

const workUnitNameSchema = { type: 'string', maxLength: 255 } as const;

const workUnitCreateBodySchema = {
  type: 'object',
  properties: {
    name: workUnitNameSchema,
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
    name: workUnitNameSchema,
    managerIds: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Only newly appointed managers are automatically added as members. Retained and removed managers keep their current membership.',
    },
    description: { type: 'string' },
    isDisabled: { type: 'boolean' },
    expectedDetailsVersion: {
      ...versionSchema,
      description:
        'Send detailsVersion from the original read. Required for keyed name, description or disabled-state changes. A mismatch returns 409 stale_work_unit.',
    },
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

type Unit = workUnitsRepo.WorkUnit;
type AssignmentSnapshot = { expectedManagerIds?: string[]; expectedUserIds?: string[] };
type Details = {
  name?: string;
  description?: string;
  isDisabled?: boolean;
  expectedDetailsVersion?: string;
};

function version(parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

// Content snapshots exclude display names, ordering and unrelated units.
function detailsSnapshot(unit: Unit) {
  return version([unit.id, unit.name, unit.description, unit.isDisabled]);
}
function withVersions(unit: Unit) {
  const detailsVersion = detailsSnapshot(unit);
  return {
    ...unit,
    detailsVersion,
    version: version([
      detailsVersion,
      unit.managers.map((m) => m.id).sort(),
      unit.members.map((m) => m.id).sort(),
    ]),
  };
}

class UnitError extends Error {
  constructor(
    readonly statusCode: 400 | 403 | 404 | 409,
    message: string,
    readonly errorCode?: string,
  ) {
    super(message);
  }
}

async function lockedUnit(
  request: FastifyRequest,
  id: string,
  tx: DbExecutor,
  operation: 'create' | 'update' | 'delete',
) {
  const current = (await workUnitsRepo.lockById(id, tx))
    ? await workUnitsRepo.findById(id, tx)
    : null;
  if (!current) throw new UnitError(404, 'Work unit not found');
  if (
    !hasPermission(request, 'hr.work_units_all.' + operation) &&
    !current.managers.some((m) => m.id === request.user?.id)
  ) {
    throw new UnitError(403, 'Access denied');
  }
  return current;
}

function checkAssignments(
  current: Unit,
  { expectedManagerIds, expectedUserIds }: AssignmentSnapshot,
) {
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
  ) {
    throw new UnitError(409, 'Assignments changed since they were loaded', 'stale_assignments');
  }
}

const staleUnit = () =>
  new UnitError(409, 'Work unit changed since it was loaded', 'stale_work_unit');

const canAccessWorkUnit = makeAccessChecker(
  (userId, unitId) => workUnitsRepo.isUserManagerOfUnit(userId, unitId),
  'hr.work_units_all.view',
);

async function checkManagers(
  request: FastifyRequest,
  managerIds: string[],
  operation: 'create' | 'update',
  tx: DbExecutor,
) {
  if (hasPermission(request, 'hr.work_units_all.' + operation)) return;
  const actorId = request.user?.id;
  if (actorId && managerIds.includes(actorId)) {
    const allowed = new Set([actorId, ...(await workUnitsRepo.listManagedUserIds(actorId, tx))]);
    if (managerIds.every((id) => allowed.has(id))) return;
  }
  throw new UnitError(403, 'Access denied');
}

type Command = {
  action: 'create' | 'update' | 'members' | 'delete';
  id?: string;
  input: Record<string, string | string[] | boolean | undefined | null>;
  execute: (tx: DbExecutor) => Promise<Unit>;
};

// All refusals throw inside runMutation, so none can consume a receipt.
async function mutate(request: FastifyRequest, reply: FastifyReply, command: Command) {
  if (!assertAuthenticated(request, reply)) return;
  const { action, id, input, execute } = command;
  const key = request.headers['idempotency-key'];
  try {
    const result = await runMutation<{ unit: Unit | null; forward?: () => Promise<void> }>({
      userId: request.user.id,
      key: typeof key === 'string' ? key : undefined,
      action: 'work_unit.' + action,
      input: Object.fromEntries(
        Object.entries(input).filter(
          (pair): pair is [string, string | string[] | boolean | null] => pair[1] !== undefined,
        ),
      ),
      execute: async (tx) => {
        const unit = await execute(tx);
        const auditAction =
          action === 'update'
            ? deriveToggleAction(
                getAuditChangedFields({
                  name: input.name,
                  managerIds: input.managerIds,
                  description: input.description,
                  isDisabled: input.isDisabled,
                }),
                'isDisabled',
                'work_unit.updated',
                'work_unit.disabled',
                'work_unit.enabled',
                input.isDisabled as boolean | undefined,
              )
            : {
                create: 'work_unit.created',
                delete: 'work_unit.deleted',
                members: 'work_unit.users_updated',
              }[action];
        const forward = await stageAudit(tx, {
          request,
          action: auditAction,
          entityType: 'work_unit',
          entityId: unit.id,
          details: {
            targetLabel: unit.name,
            ...(action !== 'delete' && {
              counts: {
                users: action === 'members' ? (input.userIds as string[]).length : unit.userCount,
              },
            }),
          },
        });
        return { value: { unit, forward }, resourceId: unit.id };
      },
      replay: async (tx, resourceId) => {
        // A deletion acknowledges only this account's already committed command.
        // The route still requires current delete permission. No deleted data is returned.
        if (action === 'delete') return { unit: null };
        if (!resourceId) throw new UnitError(404, 'Work unit not found');
        const unit = await lockedUnit(
          request,
          resourceId,
          tx,
          action === 'create' ? 'create' : 'update',
        );
        if (
          action !== 'members' &&
          !hasPermission(request, 'hr.work_units_all.view') &&
          !(
            hasPermission(request, 'hr.work_units.view') &&
            unit.managers.some((m) => m.id === request.user?.id)
          )
        ) {
          throw new UnitError(403, 'Access denied');
        }
        return { unit };
      },
    });
    const { unit, forward } = result.value;
    if (!result.replayed) await forward?.();
    if (action === 'delete') return reply.code(204).send();
    if (action === 'members') return { message: 'Work unit users updated' };
    if (!unit) throw new UnitError(404, 'Work unit not found');
    return reply.code(action === 'create' ? 201 : 200).send(withVersions(unit));
  } catch (error) {
    const reason = getForeignKeyViolation(error)
      ? new UnitError(400, 'One or more users no longer exist')
      : error;
    if (!(reason instanceof UnitError)) throw error;
    return replyError(request, reply, {
      statusCode: reason.statusCode,
      message: reason.message,
      errorCode: reason.errorCode,
      action:
        'work_unit.' +
        action +
        '.' +
        (reason.statusCode === 409
          ? 'conflict'
          : reason.statusCode === 404
            ? 'not_found'
            : 'denied'),
      entityType: 'work_unit',
      entityId: id,
    });
  }
}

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
        return (await workUnitsRepo.listAll()).map(withVersions);
      }
      return (await workUnitsRepo.listManagedBy(request.user.id)).map(withVersions);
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
        headers: mutationHeaders,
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

      const managers = managerIdsResult.value;
      return mutate(request, reply, {
        action: 'create',
        input: { name: nameResult.value, description, managerIds: managers },
        execute: async (tx) => {
          await checkManagers(request, managers, 'create', tx);
          const id = generatePrefixedId('wu');
          await workUnitsRepo.create(
            { id, name: nameResult.value, description: description ?? null },
            tx,
          );
          await workUnitsRepo.addManagers(id, managers, tx);
          await workUnitsRepo.addUsersToUnit(id, managers, tx);
          const created = await workUnitsRepo.findById(id, tx);
          if (!created) throw new Error('Work unit missing after insert');
          return created;
        },
      });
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
        headers: mutationHeaders,
        description:
          'Without hr.work_units_all.update, the caller must manage the target work unit and, when changing managers, must remain a manager and assign only users in their managed HR scope. Keyed changes to managers require both expectedManagerIds and expectedUserIds.',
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
      const {
        name,
        managerIds,
        description,
        isDisabled,
        expectedManagerIds,
        expectedUserIds,
        expectedDetailsVersion,
      } = request.body as Details & AssignmentSnapshot & { managerIds?: string[] };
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

      const target = idResult.value;
      const managers = managerIdsResult?.value;
      const changedDetails =
        name !== undefined || description !== undefined || isDisabled !== undefined;
      if (request.headers['idempotency-key']) {
        if (changedDetails && !expectedDetailsVersion)
          return badRequest(reply, 'expectedDetailsVersion is required for detail changes');
        if (managers && (!expectedManagerIds || !expectedUserIds))
          return badRequest(
            reply,
            'expectedManagerIds and expectedUserIds are required for manager changes',
          );
        if (!changedDetails && !managers) return badRequest(reply, 'No changes supplied');
      }
      return mutate(request, reply, {
        action: 'update',
        id: target,
        input: {
          id: target,
          name: nameResult?.value,
          description,
          isDisabled,
          managerIds: managers,
          expectedManagerIds,
          expectedUserIds,
          expectedDetailsVersion,
        },
        execute: async (tx) => {
          const current = await lockedUnit(request, target, tx, 'update');
          if (managers) await checkManagers(request, managers, 'update', tx);
          checkAssignments(current, { expectedManagerIds, expectedUserIds });
          if (expectedDetailsVersion && detailsSnapshot(current) !== expectedDetailsVersion)
            throw staleUnit();
          if (changedDetails)
            await workUnitsRepo.updateFields(
              target,
              { name: nameResult?.value, description, isDisabled },
              tx,
            );
          if (managers) {
            const previous = current.managers.map((m) => m.id);
            if (!sameAssignmentIds(previous, managers)) {
              const existing = new Set(previous);
              const added = managers.filter((id) => !existing.has(id));
              await workUnitsRepo.clearManagers(target, tx, managers);
              await workUnitsRepo.addManagers(target, added, tx);
              await workUnitsRepo.addUsersToUnit(target, added, tx);
            }
          }
          const updated = await workUnitsRepo.findById(target, tx);
          if (!updated) throw new UnitError(404, 'Work unit not found');
          return updated;
        },
      });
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
        querystring: {
          type: 'object',
          properties: {
            expectedVersion: {
              ...versionSchema,
              description:
                'Send version from the original read, including both rosters. Required with Idempotency-Key. A mismatch returns 409 stale_work_unit.',
            },
          },
        },
        headers: mutationHeaders,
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

      const { expectedVersion } = request.query as { expectedVersion?: string };
      if (request.headers['idempotency-key'] && !expectedVersion)
        return badRequest(reply, 'expectedVersion is required for deletion');
      const target = idResult.value;
      return mutate(request, reply, {
        action: 'delete',
        id: target,
        input: { id: target, expectedVersion },
        execute: async (tx) => {
          const current = await lockedUnit(request, target, tx, 'delete');
          if (expectedVersion && withVersions(current).version !== expectedVersion)
            throw staleUnit();
          if (!(await workUnitsRepo.deleteById(target, tx)))
            throw new UnitError(404, 'Work unit not found');
          return current;
        },
      });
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
        headers: mutationHeaders,
        description:
          'Without hr.work_units_all.update, the caller must manage the target work unit. Keyed changes require expectedUserIds.',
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

      const { expectedUserIds } = request.body as AssignmentSnapshot;
      if (request.headers['idempotency-key'] && !expectedUserIds)
        return badRequest(reply, 'expectedUserIds is required for member changes');
      const target = idResult.value;
      const ids = userIdsResult.value;
      return mutate(request, reply, {
        action: 'members',
        id: target,
        input: { id: target, userIds: ids, expectedUserIds },
        execute: async (tx) => {
          const current = await lockedUnit(request, target, tx, 'update');
          checkAssignments(current, { expectedUserIds });
          if (
            !sameAssignmentIds(
              current.members.map((m) => m.id),
              ids,
            )
          ) {
            await workUnitsRepo.clearUsers(target, tx, ids);
            await workUnitsRepo.addUsersToUnit(target, ids, tx);
          }
          return current;
        },
      });
    },
  );
}
