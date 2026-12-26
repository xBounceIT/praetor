import type { FastifyRequest, FastifyReply } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import * as repo from '../repositories/productsRepo.ts';
import { runMutation } from '../services/mutation.ts';
import { stageAudit, type AuditLogParams } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { ConflictError, NotFoundError } from '../utils/http-errors.ts';
import { hasAnyPermission, PRODUCT_LIST_PERMISSIONS } from '../utils/permissions.ts';
import { replyError, type ReplyErrorParams } from '../utils/replyError.ts';
import { badRequest } from '../utils/validation.ts';
export { mutationHeaders } from '../services/mutation.ts';
export const catalogQuery = {
  type: 'object',
  properties: {
    expectedVersion: {
      type: 'string',
      pattern: '^[a-f0-9]{32}$',
      description: 'Required with Idempotency-Key. Send version from the catalog row.',
    },
  },
};
class CatalogError extends Error {
  constructor(readonly params: ReplyErrorParams) {
    super(params.message);
  }
}
export function rejectCatalog(params: ReplyErrorParams): never {
  throw new CatalogError(params);
}
export function invalidCatalog(message: string): never {
  return rejectCatalog({ statusCode: 400, message, action: 'catalog.invalid', skipAudit: true });
}

type Write = (
  request: FastifyRequest,
  tx: DbExecutor,
  audit: (event: AuditLogParams) => void,
) => Promise<object | null>;
export function catalogWrite(kind: repo.CatalogKind, write: Write) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!assertAuthenticated(request, reply)) return;
    const key = request.headers['idempotency-key'];
    if (Array.isArray(key)) return badRequest(reply, 'Invalid Idempotency-Key');
    const query = request.query as Record<string, string>;
    const params = request.params as Record<string, string>;
    const body = (request.body ?? {}) as Record<string, string | number | boolean | null>;
    // Ignore extra legacy fields when identifying an intent. Only schema-declared
    // catalog fields participate in validation and the mutation fingerprint.
    const schema = request.routeOptions.schema?.body as
      | { properties?: Record<string, unknown> }
      | undefined;
    const fields = Object.fromEntries(
      Object.entries(body).filter(([name]) => Object.hasOwn(schema?.properties ?? {}, name)),
    );
    const expected = query.expectedVersion;
    const deleting = request.method === 'DELETE';
    const creating = request.method === 'POST';
    if (key && !creating && !expected) return badRequest(reply, 'expectedVersion is required');
    let publish: (() => Promise<void>) | undefined;
    try {
      const { value, replayed } = await runMutation<object | null>({
        userId: request.user.id,
        key,
        action: 'catalog.' + kind + '.' + request.method,
        input: {
          params,
          body: fields,
          expected: expected ?? null,
          ...(kind === 'subcategories' && deleting
            ? { type: query.type, category: query.category }
            : {}),
        },
        execute: async (tx) => {
          await repo.lockCatalog(tx);
          if (expected && !creating) {
            const current = await repo.catalogRow(
              kind,
              params.id,
              tx,
              params.name,
              deleting ? query : body,
            );
            if (!current)
              throw new ConflictError('Catalog row no longer available. Reload before saving.');
            if (current.version !== expected)
              throw new ConflictError('Catalog row changed. Reload before saving.');
          }
          let event: AuditLogParams | undefined;
          const result = await write(request, tx, (e) => {
            event = e;
          });
          if (!event?.entityId) throw new Error('Missing catalog audit');
          publish = await stageAudit(tx, event);
          const id = event.entityId;
          const value =
            !deleting && (key || expected) ? await repo.catalogRow(kind, id, tx) : result;
          if (!deleting && !value) throw new NotFoundError('Catalog row');
          return { value: value ?? null, resourceId: id };
        },
        replay: async (tx, id) => {
          if (deleting) return null;
          if (
            !hasAnyPermission(
              request.user?.permissions,
              kind === 'products' ? PRODUCT_LIST_PERMISSIONS : ['catalog.internal_listing.view'],
            )
          )
            return rejectCatalog({
              statusCode: 403,
              message: 'Insufficient permissions',
              action: 'catalog.replay.denied',
            });
          if (!id) throw new NotFoundError('Catalog row');
          await repo.lockCatalog(tx);
          const row = await repo.catalogRow(kind, id, tx);
          if (!row) throw new NotFoundError('Catalog row');
          return row;
        },
      });
      if (!replayed) await publish?.();
      if (deleting) return reply.code(204).send();
      return reply.code(creating ? 201 : 200).send(value);
    } catch (err) {
      if (err instanceof CatalogError) return replyError(request, reply, err.params);
      throw err;
    }
  };
}
