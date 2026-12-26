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
        response: {
          200: notificationsResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const userId = request.user.id;

      const [notifications, unreadCount] = await Promise.all([
        notificationsRepo.listForUser(userId),
        notificationsRepo.countUnreadForUser(userId),
      ]);

      return { notifications, unreadCount };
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

      const found = await notificationsRepo.markReadForUser(idResult.value, request.user.id);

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
        headers: mutationHeaders,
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

      const found = await notificationsRepo.deleteForUser(idResult.value, request.user.id);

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
