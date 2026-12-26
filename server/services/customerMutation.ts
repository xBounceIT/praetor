import type { FastifyRequest, FastifyReply } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { requireDocumentStatus } from '../middleware/actionGuard.ts';
import { findFullForSnapshot } from '../repositories/clientsOrdersRepo.ts';
import { lockDocument, type CustomerDocument } from '../repositories/customerDocumentsRepo.ts';
import { findWithItems } from '../repositories/invoicesRepo.ts';
import { requirePathSegment } from '../utils/path-segments.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import { DeferredReplyError, deferReplyErrors, replyError } from '../utils/replyError.ts';
import { mutationHeaders, runMutation } from './mutation.ts';

export const customerWriteSchema = {
  headers: mutationHeaders,
  querystring: {
    type: 'object',
    properties: {
      expectedVersion: {
        type: 'string',
        format: 'uuid',
        description:
          'Version from the displayed document. Required for keyed edits, restores and deletes.',
      },
    },
  },
} as const;
const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });
const stale = () => fail(409, 'Document changed or was replaced. Reload before continuing.');
class RejectedWrite extends Error {}

type Write = (
  request: FastifyRequest,
  reply: FastifyReply,
  tx: DbExecutor,
  afterCommit: (effect: () => Promise<void>) => void,
) => Promise<unknown>;

export function customerMutation(
  kind: CustomerDocument,
  operation: 'create' | 'update' | 'delete' | 'restore',
  write: Write,
) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = request.headers['idempotency-key'];
    const { expectedVersion } = request.query as { expectedVersion?: string };
    const { id } = request.params as { id?: string };
    if (!request.user) throw fail(401, 'Authentication required');
    if (Array.isArray(key)) throw fail(400, 'Invalid Idempotency-Key');
    if (key && operation !== 'create' && !expectedVersion)
      throw fail(400, 'expectedVersion required');
    const effects: Array<() => Promise<void>> = [];
    try {
      const result = await runMutation<unknown>({
        userId: request.user.id,
        key,
        action: kind + '.' + operation,
        input: key
          ? JSON.parse(
              JSON.stringify({ params: request.params, expectedVersion, body: request.body }),
            )
          : null,
        execute: async (tx) => {
          if (id !== undefined) {
            const target = requirePathSegment(id, 'id');
            if (!target.ok) throw fail(400, target.message);
            const current = await lockDocument(kind, target.value, tx);
            if (!current)
              throw fail(404, kind === 'sales' ? 'Order not found' : 'Invoice not found');
            if (expectedVersion && current !== expectedVersion) throw stale();
          }
          const value = await deferReplyErrors(request, () =>
            write(request, reply, tx, (fn) => effects.push(fn)),
          );
          // Existing validation helpers send a 4xx reply. Never commit their partial work or a receipt.
          if (reply.sent || reply.statusCode >= 400 || value === undefined)
            throw new RejectedWrite();
          if (operation === 'delete') return { value: null };
          const document = value as { id: string; version?: string };
          // Supplier links can advance the stamp after the order INSERT.
          const version =
            kind === 'sales' && operation === 'create'
              ? await lockDocument(kind, document.id, tx)
              : document.version;
          if (key && !version) throw stale();
          return {
            value: { ...document, version },
            resourceId: version ? version + document.id : undefined,
          };
        },
        replay: async (tx, resourceId) => {
          if (operation === 'delete') return null;
          const permission =
            kind === 'sales'
              ? 'accounting.clients_orders.view'
              : 'accounting.clients_invoices.view';
          if (!requestHasPermission(request, permission))
            throw fail(403, 'Document access required');
          if (!resourceId) throw stale();
          const savedId = resourceId.slice(36),
            version = resourceId.slice(0, 36);
          if (!version || (await lockDocument(kind, savedId, tx)) !== version) throw stale();
          if (kind === 'invoices') return findWithItems(savedId, tx);
          const current = await findFullForSnapshot(savedId, tx);
          if (!current) throw stale();
          if (operation === 'restore' && current.order.status !== 'draft')
            requireDocumentStatus(request, 'accounting.clients_orders', current.order.status);
          return { ...current.order, items: current.items };
        },
      });
      if (!result.replayed) for (const effect of effects) await effect();
      return reply
        .code(operation === 'delete' ? 204 : operation === 'create' ? 201 : 200)
        .send(result.value);
    } catch (error) {
      if (error instanceof DeferredReplyError) return replyError(request, reply, error.params);
      if (error instanceof RejectedWrite) return reply;
      throw error;
    }
  };
}
