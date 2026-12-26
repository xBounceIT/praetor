import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authenticateToken, requirePermission } from '../middleware/auth.ts';
import * as notificationsRepo from '../repositories/notificationsRepo.ts';
import {
  standardErrorResponses,
  standardRateLimitedErrorResponses,
  successResponseSchema,
} from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { requirePathSegment } from '../utils/path-segments.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import { badRequest } from '../utils/validation.ts';

// An old tab may share a cookie jar with a newly signed-in account.
// This optional precondition can only reject a request, never identify the actor.
const inboxHeaders = {
  type: 'object',
  properties: {
    'x-praetor-inbox-owner': {
      type: 'string',
      description: 'URL-encoded expected account ID. A different active account returns 409.',
    },
  },
} as const;
const inboxMutationHeaders = {
  type: 'object',
  properties: { ...inboxHeaders.properties, ...mutationHeaders.properties },
} as const;

class MissingNotification extends Error {}

async function changeNotification(
  userId: string,
  id: string,
  action: 'read' | 'delete',
  key: unknown,
) {
  const write =
    action === 'read' ? notificationsRepo.markReadForUser : notificationsRepo.deleteForUser;
  if (typeof key !== 'string') return write(id, userId);
  try {
    await runMutation({
      userId,
      key,
      action: 'notifications.' + action,
      input: { id },
      execute: async (tx) => {
        if (!(await write(id, userId, tx))) throw new MissingNotification();
        return { value: true };
      },
      // The receipt belongs to this account and immutable notification ID.
      // The permission hook has run again. Never return content or recreate a deleted row.
      replay: async () => true,
    });
    return true;
  } catch (error) {
    if (error instanceof MissingNotification) return false;
    throw error;
  }
}

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const notificationSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    type: { type: 'string' },
    title: { type: 'string' },
    message: { type: 'string' },
    data: { type: ['object', 'null'], additionalProperties: true },
    isRead: { type: 'boolean' },
    createdAt: { type: 'number' },
  },
  required: ['id', 'userId', 'type', 'title', 'message', 'isRead', 'createdAt'],
} as const;

const notificationsResponseSchema = {
  type: 'object',
  properties: {
    notifications: { type: 'array', items: notificationSchema },
    unreadCount: { type: 'number' },
  },
  required: ['notifications', 'unreadCount'],
} as const;

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // All notifications routes require authentication
  fastify.addHook('onRequest', authenticateToken);

  fastify.addHook('preHandler', async (request, reply) => {
    const expected = request.headers['x-praetor-inbox-owner'];
    if (
      expected !== undefined &&
      request.user &&
      expected !== encodeURIComponent(request.user.id)
    ) {
      return reply.code(409).send({ error: 'Inbox account changed' });
    }
  });

  // GET / - Fetch notifications for current user
  fastify.get(
    '/',
    {
      config: { passiveBrowserSession: true },
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('notifications.view'),
      ],
      schema: {
        tags: ['notifications'],
        summary: 'Fetch notifications',
        headers: inboxHeaders,
        response: {
          200: notificationsResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const userId = request.user.id;

      return notificationsRepo.inboxForUser(userId);
    },
  );

  // PUT /:id/read - Mark single notification as read
  fastify.put(
    '/:id/read',
    {
      onRequest: [requirePermission('notifications.update')],
      schema: {
        tags: ['notifications'],
        summary: 'Mark notification as read',
        params: idParamSchema,
        headers: inboxMutationHeaders,
        response: {
          200: successResponseSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { id } = request.params as { id: string };

      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const found = await changeNotification(
        request.user.id,
        idResult.value,
        'read',
        request.headers['idempotency-key'],
      );

      if (!found) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Notification not found',
          action: 'notification.mark_read.not_found',
          entityType: 'notification',
          entityId: idResult.value,
        });
      }

      return { success: true };
    },
  );

  // PUT /read-all - Mark all notifications as read
  fastify.put(
    '/read-all',
    {
      onRequest: [requirePermission('notifications.update')],
      schema: {
        tags: ['notifications'],
        summary: 'Mark all notifications as read',
        headers: inboxMutationHeaders,
        response: {
          200: successResponseSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const userId = request.user.id;
      const key = request.headers['idempotency-key'];
      if (typeof key === 'string') {
        await runMutation({
          userId,
          key,
          action: 'notifications.read-all',
          input: null,
          execute: async (tx) => {
            await notificationsRepo.markAllReadForUser(userId, tx);
            return { value: true };
          },
          replay: async () => true,
        });
      } else {
        await notificationsRepo.markAllReadForUser(userId);
      }

      return { success: true };
    },
  );

  // DELETE /:id - Delete a notification
  fastify.delete(
    '/:id',
    {
      onRequest: [requirePermission('notifications.delete')],
      schema: {
        tags: ['notifications'],
        summary: 'Delete notification',
        params: idParamSchema,
        headers: inboxMutationHeaders,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { id } = request.params as { id: string };

      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const found = await changeNotification(
        request.user.id,
        idResult.value,
        'delete',
        request.headers['idempotency-key'],
      );

      if (!found) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Notification not found',
          action: 'notification.delete.not_found',
          entityType: 'notification',
          entityId: idResult.value,
        });
      }

      return reply.code(204).send();
    },
  );
}
