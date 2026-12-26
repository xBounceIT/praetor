import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requireAnyPermission } from '../middleware/auth.ts';
import * as channelsRepo from '../repositories/quoteCommunicationChannelsRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { getForeignKeyViolation, getUniqueViolation } from '../utils/db-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { requestHasPermission } from '../utils/permissions.ts';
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

const channelSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    icon: { type: 'string', enum: [...channelsRepo.QUOTE_COMMUNICATION_CHANNEL_ICONS] },
    isDefault: { type: 'boolean' },
    createdAt: { type: 'number' },
    updatedAt: { type: 'number' },
    clientQuoteCount: { type: 'number' },
    supplierQuoteCount: { type: 'number' },
    totalQuoteCount: { type: 'number' },
  },
  required: [
    'id',
    'name',
    'icon',
    'isDefault',
    'clientQuoteCount',
    'supplierQuoteCount',
    'totalQuoteCount',
  ],
} as const;

const channelBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    icon: { type: 'string', enum: [...channelsRepo.QUOTE_COMMUNICATION_CHANNEL_ICONS] },
  },
  required: ['name'],
} as const;

const viewPermissions = ['sales.client_quotes.view', 'sales.supplier_quotes.view'];
const createPermissions = ['sales.client_quotes.create', 'sales.supplier_quotes.create'];
const updatePermissions = ['sales.client_quotes.update', 'sales.supplier_quotes.update'];
const deletePermissions = ['sales.client_quotes.delete', 'sales.supplier_quotes.delete'];

const CHANNEL_NAME_UNIQUE_INDEX = 'quote_communication_channels_name_unique';
const CHANNEL_NAME_CONFLICT_MESSAGE = 'Communication channel with this name already exists';

const isChannelNameConflict = (error: unknown): boolean =>
  getUniqueViolation(error)?.constraint === CHANNEL_NAME_UNIQUE_INDEX;

const versionSchema = {
  type: 'integer',
  minimum: 0,
  description:
    'Displayed updatedAt in milliseconds. Required with Idempotency-Key. A stale version returns 409.',
} as const;
type Channel = channelsRepo.QuoteCommunicationChannel;
class ChannelError extends Error {
  constructor(
    readonly statusCode: 400 | 403 | 404 | 409,
    message: string,
    readonly reason: string,
  ) {
    super(message);
  }
}
const missing = () => new ChannelError(404, 'Communication channel not found', 'not_found');

function writeChannel(operation: 'create' | 'update' | 'delete') {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!assertAuthenticated(request, reply)) return;
    const key = request.headers['idempotency-key'];
    const id = operation === 'create' ? null : (request.params as { id: string }).id.trim();
    if (id === '') return badRequest(reply, 'id is required');
    const body = (operation === 'delete' ? undefined : request.body) as
      | { name: string; icon?: channelsRepo.QuoteCommunicationChannelIcon; updatedAt?: number }
      | undefined;
    const name = body?.name?.trim();
    if (operation !== 'delete' && !name) return badRequest(reply, 'name is required');
    const expected =
      operation === 'delete'
        ? (request.query as { updatedAt?: number }).updatedAt
        : operation === 'update'
          ? body?.updatedAt
          : undefined;
    if (typeof key === 'string' && operation !== 'create' && expected === undefined)
      return badRequest(reply, 'updatedAt is required for a keyed channel update or delete');
    const action = 'quote_communication_channel.' + operation;
    try {
      const { value, replayed } = await runMutation<{
        channel: Channel;
        previousName?: string;
      } | null>({
        userId: request.user.id,
        key: typeof key === 'string' ? key : undefined,
        action,
        input: { id, name: name ?? null, icon: body?.icon ?? null, updatedAt: expected ?? null },
        execute: async (tx) => {
          if (operation === 'delete') await channelsRepo.lockChannelDeletions(tx);
          const current = id === null ? null : await channelsRepo.lockChannel(id, tx);
          if (id !== null && !current) throw missing();
          if (current?.isDefault)
            throw new ChannelError(
              409,
              'Default communication channels cannot be changed',
              'default_channel',
            );
          if (expected !== undefined && expected !== current?.updatedAt)
            throw new ChannelError(
              409,
              'Channel changed. Reload before retrying.',
              'stale_channel',
            );
          if (operation === 'delete' && current) {
            if ((await channelsRepo.countAll(tx)) <= 1)
              throw new ChannelError(
                409,
                'Cannot delete the last communication channel',
                'last_channel',
              );
            const counts = await channelsRepo.countReferences(current.id, tx);
            if (counts.totalQuoteCount > 0)
              throw new ChannelError(
                409,
                `Cannot delete channel "${current.name}" because ${counts.totalQuoteCount} quote(s) are using it`,
                'in_use_by_quotes',
              );
            if (!(await channelsRepo.deleteById(current.id, tx))) throw missing();
            return { value: { channel: current }, resourceId: current.id };
          }
          if (!name || (await channelsRepo.existsByName(name, id, tx)))
            throw new ChannelError(400, CHANNEL_NAME_CONFLICT_MESSAGE, 'duplicate');
          const icon =
            body?.icon ??
            current?.icon ??
            channelsRepo.DEFAULT_CUSTOM_QUOTE_COMMUNICATION_CHANNEL_ICON;
          const channel = current
            ? await channelsRepo.update(current.id, name, icon, tx)
            : await channelsRepo.create(generatePrefixedId('qcc'), name, icon, tx);
          if (!channel) throw missing();
          const result = current
            ? { ...channel, ...(await channelsRepo.countReferences(channel.id, tx)) }
            : channel;
          return {
            value: { channel: result, previousName: current?.name },
            resourceId: channel.id,
          };
        },
        replay: async (tx, resourceId) => {
          if (operation === 'delete') return null;
          if (!viewPermissions.some((permission) => requestHasPermission(request, permission)))
            throw new ChannelError(403, 'Insufficient permissions', 'forbidden');
          if (!resourceId) throw missing();
          const channel = await channelsRepo.lockChannel(resourceId, tx);
          if (!channel) throw missing();
          return {
            channel: { ...channel, ...(await channelsRepo.countReferences(resourceId, tx)) },
          };
        },
      });
      if (!replayed && value)
        await logAudit({
          request,
          action: `quote_communication_channel.${operation}d`,
          entityType: 'quote_communication_channel',
          entityId: value.channel.id,
          details: {
            targetLabel: value.channel.name,
            ...(value.previousName
              ? { fromValue: value.previousName, toValue: value.channel.name }
              : {}),
          },
        });
      return operation === 'delete'
        ? reply.code(204).send()
        : reply.code(operation === 'create' ? 201 : 200).send(value?.channel);
    } catch (error) {
      if (isChannelNameConflict(error)) return badRequest(reply, CHANNEL_NAME_CONFLICT_MESSAGE);
      const failure =
        operation === 'delete' && getForeignKeyViolation(error)
          ? new ChannelError(409, 'Communication channel is in use', 'in_use_by_quotes')
          : error;
      if (!(failure instanceof ChannelError)) throw error;
      if (failure.statusCode === 400) return badRequest(reply, failure.message);
      return replyError(request, reply, {
        statusCode: failure.statusCode,
        message: failure.message,
        action: action + '.' + (failure.statusCode === 404 ? 'not_found' : 'conflict'),
        entityType: 'quote_communication_channel',
        entityId: id ?? undefined,
        details: { secondaryLabel: failure.reason },
      });
    }
  };
}

export default async function (fastify: FastifyInstance, _opts: unknown) {
  fastify.addHook('onRequest', authenticateToken);

  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requireAnyPermission(...viewPermissions),
      ],
      schema: {
        tags: ['quote-communication-channels'],
        summary: 'List quote communication channels',
        response: {
          200: { type: 'array', items: channelSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async () => await channelsRepo.listAllWithCounts(),
  );

  fastify.post(
    '/',
    {
      preHandler: requireAction('sales.client_quotes.channels'),
      onRequest: [requireAnyPermission(...createPermissions)],
      schema: {
        tags: ['quote-communication-channels'],
        headers: mutationHeaders,
        summary: 'Create quote communication channel',
        body: channelBodySchema,
        response: {
          201: channelSchema,
          ...standardErrorResponses,
        },
      },
    },
    writeChannel('create'),
  );

  fastify.put(
    '/:id',
    {
      preHandler: requireAction('sales.client_quotes.channels'),
      onRequest: [requireAnyPermission(...updatePermissions)],
      schema: {
        tags: ['quote-communication-channels'],
        headers: mutationHeaders,
        summary: 'Update quote communication channel',
        params: idParamSchema,
        body: {
          ...channelBodySchema,
          properties: { ...channelBodySchema.properties, updatedAt: versionSchema },
        },
        response: {
          200: channelSchema,
          ...standardErrorResponses,
        },
      },
    },
    writeChannel('update'),
  );

  fastify.delete(
    '/:id',
    {
      preHandler: requireAction('sales.client_quotes.channels'),
      onRequest: [requireAnyPermission(...deletePermissions)],
      schema: {
        tags: ['quote-communication-channels'],
        headers: mutationHeaders,
        summary: 'Delete quote communication channel',
        params: idParamSchema,
        querystring: { type: 'object', properties: { updatedAt: versionSchema } },
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    writeChannel('delete'),
  );
}
