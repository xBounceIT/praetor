import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { withDbTransaction } from '../db/drizzle.ts';
import { requirePermission } from '../middleware/auth.ts';
import type { RevisionRow, RevisionTitleUpdate } from '../repositories/revisionsRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders } from '../services/mutation.ts';
import { RevisionRestoreConflict } from '../services/revisionRestore.ts';
import {
  checkSupplierVersion,
  supplierMutation,
  supplierConflict,
  supplierVersionQuery,
} from '../services/supplierMutation.ts';
import { logAudit } from '../utils/audit.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import type { Permission } from '../utils/permissions.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import { parseRevisionTitle, REVISION_TITLE_MAX_LENGTH } from '../utils/revision-titles.ts';
import { badRequest, requireNonEmptyString } from '../utils/validation.ts';

// Customer revision IDs survive a title edit, but cascade with their parent.
// A restored draft may be replayed only while it still has the committed stamp.
export function customerRevisionIntents<T extends { updatedAt: number }>(
  permission: Permission,
  lockParent: (id: string, tx: DbExecutor) => Promise<{ updatedAt: number } | null>,
  findRevision: (id: string, rid: string, tx: DbExecutor) => Promise<unknown>,
  read: (id: string, tx: DbExecutor) => Promise<T | null>,
) {
  return {
    lock: async (tx: DbExecutor, id: string, request?: FastifyRequest) => {
      const current = await lockParent(id, tx);
      if (!current) supplierConflict('Document not found', 404);
      if (request) checkSupplierVersion(request, current.updatedAt);
    },
    identity: (value: T) => String(value.updatedAt),
    replay: async (request: FastifyRequest, tx: DbExecutor, token: string) => {
      if (!requestHasPermission(request, permission))
        supplierConflict('Insufficient permissions', 403);
      const { id, revisionId } = request.params as { id: string; revisionId: string };
      const current = await lockParent(id, tx);
      if (
        !current ||
        String(current.updatedAt) !== token ||
        !(await findRevision(id, revisionId, tx))
      )
        supplierConflict('Document changed. Reload before restoring.');
      return (await read(id, tx)) ?? supplierConflict('Document not found', 404);
    },
  };
}

const revisionRowSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    revisionNumber: { type: 'integer' },
    revisionCode: { type: 'string' },
    title: { type: ['string', 'null'] },
    createdByUserId: { type: ['string', 'null'] },
    createdByUserName: { type: ['string', 'null'] },
    createdAt: { type: 'number' },
  },
  required: ['id', 'revisionNumber', 'revisionCode', 'title', 'createdAt'],
} as const;

const revisionSchema = {
  ...revisionRowSchema,
  properties: {
    ...revisionRowSchema.properties,
    snapshot: { type: 'object', additionalProperties: true },
  },
  required: [...revisionRowSchema.required, 'snapshot'],
} as const;

const revisionTitleUpdateSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: ['string', 'null'] },
  },
  required: ['id', 'title'],
} as const;

type RevisionWithSnapshot = RevisionRow & { snapshot: unknown };

export const registerRevisionHistoryRoutes = <
  TResult,
  TRevision extends RevisionWithSnapshot = RevisionWithSnapshot,
>(
  fastify: FastifyInstance,
  options: {
    entityType: 'client_quote' | 'client_offer' | 'supplier_quote';
    viewPermission: Permission;
    updatePermission: Permission;
    list: (objectId: string) => Promise<RevisionRow[]>;
    exists: (objectId: string, exec?: DbExecutor) => Promise<boolean>;
    find: (objectId: string, revisionId: string, exec?: DbExecutor) => Promise<TRevision | null>;
    updateTitle: (
      objectId: string,
      revisionId: string,
      title: string | null,
      exec?: DbExecutor,
    ) => Promise<RevisionTitleUpdate | null>;
    restore: (
      objectId: string,
      revision: TRevision,
      createdByUserId: string | null,
      tx: DbExecutor,
    ) => Promise<TResult | null>;
    intents?: {
      lock: (tx: DbExecutor, id: string, request?: FastifyRequest) => Promise<void>;
      identity: (value: TResult) => string;
      replay: (request: FastifyRequest, tx: DbExecutor, token: string) => Promise<TResult>;
    };
    responseSchema: object;
  },
) => {
  fastify.get(
    '/:id/revisions',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission(
          options.viewPermission,
          options.viewPermission.replace(/\.view$/, '.history'),
        ),
      ],
      schema: {
        summary: `List ${options.entityType} revisions`,
        response: {
          200: { type: 'array', items: revisionRowSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = requireNonEmptyString(id, 'id');
      if (!parsed.ok) return badRequest(reply, parsed.message);
      if (!(await options.exists(parsed.value))) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Document not found',
          action: `${options.entityType}.revision_list.not_found`,
          entityType: options.entityType,
          entityId: parsed.value,
        });
      }
      return options.list(parsed.value);
    },
  );

  fastify.get(
    '/:id/revisions/:revisionId',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission(
          options.viewPermission,
          options.viewPermission.replace(/\.view$/, '.history'),
        ),
      ],
      schema: {
        summary: `Get a ${options.entityType} revision`,
        response: { 200: revisionSchema, ...standardRateLimitedErrorResponses },
      },
    },
    async (request, reply) => {
      const { id, revisionId } = request.params as { id: string; revisionId: string };
      const revision = await options.find(id, revisionId);
      if (!revision) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Revision not found',
          action: `${options.entityType}.revision_get.not_found`,
          entityType: options.entityType,
          entityId: id,
        });
      }
      return revision;
    },
  );

  fastify.patch(
    '/:id/revisions/:revisionId',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission(
          options.updatePermission,
          options.updatePermission.replace(/\.update$/, '.retitle'),
        ),
      ],
      schema: {
        ...(options.intents ? { headers: mutationHeaders } : {}),
        summary: `Update a ${options.entityType} revision title`,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...(options.intents
              ? {
                  expectedTitle: { type: ['string', 'null'], maxLength: REVISION_TITLE_MAX_LENGTH },
                }
              : {}),
            title: { type: ['string', 'null'], maxLength: REVISION_TITLE_MAX_LENGTH },
          },
          required: ['title'],
        },
        response: { 200: revisionTitleUpdateSchema, ...standardRateLimitedErrorResponses },
      },
    },
    async (request, reply) => {
      const { id: rawId, revisionId } = request.params as { id: string; revisionId: string };
      const objectIdResult = requireNonEmptyString(rawId, 'id');
      if (!objectIdResult.ok) return badRequest(reply, objectIdResult.message);
      const revisionIdResult = requireNonEmptyString(revisionId, 'revisionId');
      if (!revisionIdResult.ok) return badRequest(reply, revisionIdResult.message);
      const titleResult = parseRevisionTitle((request.body as { title?: unknown }).title, 'title');
      if (!titleResult.ok) return badRequest(reply, titleResult.message);

      const id = objectIdResult.value,
        rid = revisionIdResult.value;
      const intents = options.intents;
      const { value: updated, replayed } = intents
        ? await supplierMutation(
            request,
            options.entityType + '.retitle',
            async (tx) => {
              await intents.lock(tx, id);
              const revision = await options.find(id, rid, tx);
              if (!revision) return null;
              const { expectedTitle } = request.body as { expectedTitle?: string | null };
              if (request.headers['idempotency-key'] && expectedTitle === undefined)
                supplierConflict('expectedTitle is required', 400);
              if (expectedTitle !== undefined && expectedTitle !== revision.title)
                supplierConflict('Revision title has changed');
              return options.updateTitle(id, rid, titleResult.value, tx);
            },
            (row) => row?.id ?? null,
            async (tx, token) => {
              if (!requestHasPermission(request, options.viewPermission))
                supplierConflict('Insufficient permissions', 403);
              const current = await options.find(id, token, tx);
              return current ? { id: current.id, title: current.title } : null;
            },
          )
        : { value: await options.updateTitle(id, rid, titleResult.value), replayed: false };
      if (!updated) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Revision not found',
          action: `${options.entityType}.revision_title_update.not_found`,
          entityType: options.entityType,
          entityId: objectIdResult.value,
        });
      }

      if (!replayed)
        await logAudit({
          request,
          action: `${options.entityType}.revision.title_updated`,
          entityType: options.entityType,
          entityId: objectIdResult.value,
          details: { secondaryLabel: revisionIdResult.value },
        });
      return updated;
    },
  );

  fastify.post(
    '/:id/revisions/:revisionId/restore',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission(
          options.updatePermission,
          options.updatePermission.replace(/\.update$/, '.restore'),
        ),
      ],
      schema: {
        ...(options.intents ? { headers: mutationHeaders, querystring: supplierVersionQuery } : {}),
        summary: `Restore a ${options.entityType} revision into draft`,
        response: { 200: options.responseSchema, ...standardErrorResponses },
      },
    },
    async (request, reply) => {
      const { id, revisionId } = request.params as { id: string; revisionId: string };
      try {
        const intents = options.intents;
        const execute = async (tx: DbExecutor) => {
          if (intents) await intents.lock(tx, id, request);
          const revision = await options.find(id, revisionId, tx);
          if (!revision) return null;
          return options.restore(id, revision, request.user?.id ?? null, tx);
        };
        const { value: result, replayed } = intents
          ? await supplierMutation(
              request,
              options.entityType + '.restore_revision',
              execute,
              (value) => (value ? intents.identity(value) : null),
              (tx, token) => intents.replay(request, tx, token),
            )
          : { value: await withDbTransaction(execute), replayed: false };
        if (!result) {
          return replyError(request, reply, {
            statusCode: 404,
            message: 'Revision or document not found',
            action: `${options.entityType}.revision_restore.not_found`,
            entityType: options.entityType,
            entityId: id,
          });
        }
        if (!replayed)
          await logAudit({
            request,
            action: `${options.entityType}.revision.restored`,
            entityType: options.entityType,
            entityId: id,
            details: { secondaryLabel: revisionId },
          });
        return result;
      } catch (error) {
        if (error instanceof RevisionRestoreConflict) {
          return replyError(request, reply, {
            statusCode: 409,
            message: error.message,
            action: `${options.entityType}.revision_restore.conflict`,
            entityType: options.entityType,
            entityId: id,
            details: { secondaryLabel: error.secondaryLabel },
          });
        }
        throw error;
      }
    },
  );
};
