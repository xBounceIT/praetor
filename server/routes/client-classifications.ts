import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import {
  authenticateToken,
  requirePermission,
  requireScopedPermission,
} from '../middleware/auth.ts';
import * as classifications from '../repositories/clientClassificationsRepo.ts';
import {
  standardErrorResponses,
  standardRateLimitedErrorResponses,
  successResponseSchema,
} from '../schemas/common.ts';
import { logAudit } from '../utils/audit.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';

export const classificationIdSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 50,
  pattern: '^[a-z0-9-]+$',
} as const;
const name = {
  type: 'string',
  minLength: 1,
  maxLength: 120,
  pattern: '^(?=.*\\S)[^\\x00-\\x1f\\x7f]+$',
};
const option = {
  type: 'object',
  properties: { id: classificationIdSchema, name, isDefault: { type: 'boolean' } },
  required: ['id', 'name', 'isDefault'],
};
const params = { type: 'object', properties: { id: classificationIdSchema }, required: ['id'] };
const body = { type: 'object', properties: { name }, required: ['name'] };
const tags = ['clients'];
const entityType = 'client_classification';
const path = '/classifications';
const itemPath = path + '/:id';

// Ajv can otherwise turn numbers and one-element arrays into strings.
async function validateName(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as { name?: unknown } | null;
  if (typeof body?.name !== 'string')
    return reply.code(400).send({ error: 'A classification name is required' });
}

async function save(
  request: FastifyRequest<{ Body: { name: string } }>,
  reply: FastifyReply,
  id?: string,
) {
  const label = request.body.name.trim();
  try {
    const saved = id
      ? await classifications.rename(id, label)
      : await classifications.create(generatePrefixedId('cc'), label);
    if (!saved) return reply.code(404).send({ error: 'Classification not found' });
    await logAudit({
      request,
      action: id ? 'client.classification.updated' : 'client.classification.created',
      entityType,
      entityId: saved.id,
      details: { targetLabel: saved.name },
    });
    return reply.code(id ? 200 : 201).send(saved);
  } catch (error) {
    if (getUniqueViolation(error)?.constraint !== 'idx_client_classifications_name') throw error;
    return replyError(request, reply, {
      statusCode: 409,
      action: 'client.classification.conflict',
      entityType,
      entityId: id,
      message: 'Classification already exists',
      errorCode: 'duplicate',
    });
  }
}

export function registerClientClassifications(fastify: FastifyInstance) {
  const view = requirePermission('crm.clients.view');
  const onRequest = [authenticateToken, view, requireScopedPermission('crm.clients', 'update')];
  fastify.get(
    path,
    {
      onRequest: [fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT), authenticateToken, view],
      schema: {
        tags,
        summary: 'List client classifications with stable IDs and the default',
        response: { 200: { type: 'array', items: option }, ...standardRateLimitedErrorResponses },
      },
    },
    async () => classifications.list(),
  );
  fastify.post<{ Body: { name: string } }>(
    path,
    {
      onRequest: [...onRequest, requireAction('crm.clients.add_classification')],
      preValidation: validateName,
      schema: {
        tags,
        summary: 'Create a client classification',
        body,
        response: { 201: option, ...standardErrorResponses },
      },
    },
    (request, reply) => save(request, reply),
  );
  fastify.put<{ Params: { id: string }; Body: { name: string } }>(
    itemPath,
    {
      onRequest: [...onRequest, requireAction('crm.clients.rename_classification')],
      preValidation: validateName,
      schema: {
        tags,
        summary: 'Rename a client classification without changing assignments',
        params,
        body,
        response: { 200: option, ...standardErrorResponses },
      },
    },
    (request, reply) => save(request, reply, request.params.id),
  );
  fastify.delete<{ Params: { id: string } }>(
    itemPath,
    {
      onRequest: [...onRequest, requireAction('crm.clients.remove_classification')],
      schema: {
        tags,
        summary: 'Delete an unused, non-default client classification',
        params,
        response: { 200: successResponseSchema, ...standardErrorResponses },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const result = await classifications.remove(id);
      if (result.status === 'missing')
        return reply.code(404).send({ error: 'Classification not found' });
      if (result.status !== 'deleted')
        return replyError(request, reply, {
          statusCode: 409,
          action: 'client.classification.delete.conflict',
          entityType,
          entityId: id,
          errorCode: result.status,
          message:
            result.status === 'default'
              ? 'Cannot delete the default classification'
              : 'Reassign linked clients before deleting this classification',
        });
      await logAudit({
        request,
        action: 'client.classification.deleted',
        entityType,
        entityId: id,
        details: { targetLabel: result.deleted.name },
      });
      return { success: true };
    },
  );
}
