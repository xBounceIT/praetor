import type { FastifyRequest, FastifyReply } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { deferReplyErrors, DeferredReplyError, replyError } from '../utils/replyError.ts';
import { mutationHeaders, runMutation } from './mutation.ts';

export const salesVersionedSchema = {
  headers: mutationHeaders,
  querystring: {
    type: 'object',
    properties: {
      expectedVersion: {
        type: 'string',
        pattern: '^[0-9]{1,16}$',
        description: 'Displayed updatedAt in milliseconds. Required with Idempotency-Key.',
      },
    },
  },
} as const;

type Write = (
  request: FastifyRequest,
  reply: FastifyReply,
  tx: DbExecutor,
  expectedVersion: string | undefined,
) => Promise<FastifyReply | (() => Promise<unknown>)>;

// A receipt acknowledges the removal, even if the document code has since been reused.
// Only schedule audit writes once the removal and any linked rollback have committed.
export function salesDelete(action: 'client_offer.delete' | 'client_quote.delete', write: Write) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = request.headers['idempotency-key'];
    const { expectedVersion } = request.query as { expectedVersion?: string };
    if (Array.isArray(key) || (key && !expectedVersion))
      throw Object.assign(new Error('expectedVersion required'), { statusCode: 400 });
    if (!request.user)
      throw Object.assign(new Error('Authentication required'), { statusCode: 401 });
    try {
      const result = await runMutation<null | (() => Promise<unknown>)>({
        userId: request.user.id,
        key,
        action,
        input: {
          id: (request.params as { id: string }).id,
          expectedVersion: expectedVersion ?? null,
        },
        execute: async (tx) => {
          const audit = await deferReplyErrors(request, () =>
            write(request, reply, tx, expectedVersion),
          );
          if (typeof audit !== 'function') throw new Error('Missing deletion result');
          return { value: audit };
        },
        replay: async () => null,
      });
      await result.value?.();
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof DeferredReplyError) return replyError(request, reply, error.params);
      throw error;
    }
  };
}
