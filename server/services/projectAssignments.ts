import type { FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userAssignmentsRepo from '../repositories/userAssignmentsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { NotFoundError } from '../utils/http-errors.ts';
import { requestHasPermission as has } from '../utils/permissions.ts';
import { sameAssignmentIds } from '../utils/validation.ts';
import { runMutation } from './mutation.ts';
import { findIneligibleTaskAssigneeIds } from './taskAssignmentEligibility.ts';

export const userIdsSchema = {
  type: 'object',
  properties: {
    userIds: { type: 'array', items: { type: 'string' } },
    expectedUserIds: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Original user IDs. Required with Idempotency-Key. For tasks use GET users?excludeAutomatic=true.',
    },
  },
  required: ['userIds'],
} as const;
export class StaleAssignments extends Error {}
export class InvalidAssignee extends Error {}
type Kind = 'project' | 'task';
const checkScope = async (request: FastifyRequest, kind: Kind, id: string, tx: DbExecutor) => {
  const actor = request.user?.id;
  if (!actor) throw new NotFoundError('User');
  if (has(request, 'projects.assignments.view')) return;
  if (kind === 'project') {
    if (
      has(request, 'projects.manage_all.view') ||
      (await userAssignmentsRepo.isProjectAssignedToUser(actor, id, tx, true))
    )
      return;
  } else if (
    has(request, 'projects.tasks_all.view') ||
    has(request, 'projects.tasks_all.update') ||
    (await userAssignmentsRepo.isTaskAssignedToUser(actor, id, tx, true))
  )
    return;
  throw Object.assign(new Error('Insufficient permissions'), { statusCode: 403 });
};

export async function saveAssignments(
  request: FastifyRequest,
  kind: Kind,
  id: string,
  userIds: string[],
  addOne = false,
) {
  const userId = request.user?.id;
  if (!userId) throw new NotFoundError('User');
  const key = request.headers['idempotency-key'];
  const expected = addOne
    ? undefined
    : (request.body as { expectedUserIds?: string[] }).expectedUserIds;
  if (key && !addOne && !expected)
    throw new InvalidAssignee('expectedUserIds is required with Idempotency-Key');
  const incoming = [...new Set(userIds)].sort();
  const prior = expected ? [...new Set(expected)].sort() : null;
  return runMutation<{ name: string; count: number } | null>({
    userId,
    key: typeof key === 'string' ? key : undefined,
    action: addOne ? 'task.add_user' : kind + '.assign_users',
    input: { id, userIds: incoming, expectedUserIds: prior },
    execute: async (tx) => {
      // Users → Assignments takes the user lock first. Include removed users and
      // acquire the union in one deterministic order before locking the target.
      if (prior || addOne)
        await usersRepo.lockAssignmentUsers([...new Set([...incoming, ...(prior ?? [])])], tx);
      if (kind === 'project') {
        const project = await projectsRepo.lockNameAndClientById(id, tx);
        if (!project) throw new NotFoundError('Project');
        await checkScope(request, kind, id, tx);
        if (prior && !sameAssignmentIds(await projectsRepo.findAssignedUserIds(id, tx), prior))
          throw new StaleAssignments();
        await projectsRepo.replaceNonTopManagerAssignments(id, incoming, project.clientId, tx);
        return { value: { name: project.name, count: incoming.length }, resourceId: id };
      }
      const task = await tasksRepo.findNameAndProjectId(id, tx, true);
      if (!task) throw new NotFoundError('Task');
      await checkScope(request, kind, id, tx);
      if (prior && !sameAssignmentIds(await tasksRepo.findAssignedUserIds(id, true, tx), prior))
        throw new StaleAssignments();
      if ((await findIneligibleTaskAssigneeIds(request, userIds, tx)).length)
        throw new InvalidAssignee(
          addOne
            ? 'User is not eligible for task assignment'
            : 'userIds contains users who are not eligible for task assignment',
        );
      if (!addOne) await tasksRepo.clearNonTopManagerAssignments(id, tx);
      const inserted = await tasksRepo.addManualAssignments(id, incoming, tx);
      return {
        value: { name: task.name, count: addOne ? inserted : incoming.length },
        resourceId: id,
      };
    },
    replay: async (tx) => {
      await checkScope(request, kind, id, tx);
      return null;
    },
  });
}
