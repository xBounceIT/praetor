import type { FastifyRequest, FastifyReply } from 'fastify';
import { withDbTransaction, type DbExecutor } from '../db/drizzle.ts';
import { requireDocumentStatus } from '../middleware/actionGuard.ts';
import * as offers from '../repositories/clientOffersRepo.ts';
import * as quotes from '../repositories/clientQuotesRepo.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import { normalizeQuoteStatus } from '../utils/quote-status.ts';
import { deferReplyErrors, DeferredReplyError, replyError } from '../utils/replyError.ts';
import { runMutation } from './mutation.ts';

type Context = {
  exec?: DbExecutor;
  transaction: <T>(fn: (tx: DbExecutor) => Promise<T>) => Promise<T>;
  afterCommit: (fn: () => Promise<unknown>) => void;
  expectedVersion?: string;
};
type Save = (request: FastifyRequest, reply: FastifyReply, context: Context) => Promise<unknown>;
type Action =
  | 'client_quote.create'
  | 'client_quote.update'
  | 'client_offer.create'
  | 'client_offer.update'
  | 'client_offer.revert';
type Document = { id: string; updatedAt: number };
class Rejected extends Error {}
const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });
const stale = () => fail(409, 'Document changed. Reload before continuing.');

// Check the receipt before looking up the source quote, validating the current status
// or allocating a document number. Validation and writes share one connection.
export function salesSave(
  action: Action,
  read: (id: string, tx: DbExecutor) => Promise<Document | null>,
  save: Save,
) {
  const quote = action.startsWith('client_quote.');
  const scope = quote ? 'sales.client_quotes' : 'sales.client_offers';
  const lock = quote ? quotes.lockCurrentById : offers.lockExistingById;
  const create = action.endsWith('.create');
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = request.headers['idempotency-key'];
    const { expectedVersion } = request.query as { expectedVersion?: string };
    const effects: Array<() => Promise<unknown>> = [];
    const afterCommit = (fn: () => Promise<unknown>) => {
      effects.push(fn);
    };
    const finish = async (value: unknown) => {
      if (reply.sent) return reply;
      for (const effect of effects) await effect();
      return reply.code(create ? 201 : 200).send(value);
    };
    if (!key)
      return finish(
        await save(request, reply, {
          transaction: withDbTransaction,
          afterCommit,
          expectedVersion,
        }),
      );
    if (Array.isArray(key)) throw fail(400, 'Invalid Idempotency-Key');
    if (!request.user) throw fail(401, 'Authentication required');
    if (action.endsWith('.update') && !Number.isSafeInteger((request.body as Document).updatedAt))
      throw fail(400, 'updatedAt required');
    if ((action === 'client_offer.create' || action === 'client_offer.revert') && !expectedVersion)
      throw fail(400, 'expectedVersion required');
    try {
      const result = await runMutation<unknown>({
        userId: request.user.id,
        key,
        action,
        input: JSON.parse(JSON.stringify([request.params, request.query, request.body])),
        execute: async (tx) => {
          const value = await deferReplyErrors(request, () =>
            save(request, reply, {
              exec: tx,
              transaction: (fn) => fn(tx),
              afterCommit,
              expectedVersion,
            }),
          );
          if (reply.sent || reply.statusCode >= 400) throw new Rejected();
          const doc = value as Document | null;
          if (!doc?.id || !Number.isSafeInteger(doc.updatedAt)) throw stale();
          return { value, resourceId: JSON.stringify([doc.id, doc.updatedAt]) };
        },
        replay: async (tx, token) => {
          if (!requestHasPermission(request, scope + '.view'))
            throw fail(403, 'Document access required');
          if (!token) throw stale();
          const [id, stamp] = JSON.parse(token) as [string, number];
          const current = await lock(id, tx);
          if (!current || current.updatedAt !== stamp) throw stale();
          const status = normalizeQuoteStatus(current.status);
          if (status !== 'draft') requireDocumentStatus(request, scope, status);
          const value = await read(id, tx);
          if (!value) throw stale();
          return value;
        },
      });
      return finish(result.value);
    } catch (error) {
      if (error instanceof DeferredReplyError) return replyError(request, reply, error.params);
      if (error instanceof Rejected) return reply;
      throw error;
    }
  };
}
