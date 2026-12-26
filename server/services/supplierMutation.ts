import type { FastifyRequest } from 'fastify';
import { type DbExecutor, withDbTransaction } from '../db/drizzle.ts';
import { getForeignKeyViolation } from '../utils/db-errors.ts';
import { runMutation } from './mutation.ts';

export const supplierVersionQuery = {
  type: 'object',
  properties: { expectedUpdatedAt: { type: 'integer', minimum: 0 } },
} as const;

export function supplierConflict(message: string, statusCode = 409): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function checkSupplierVersion(request: FastifyRequest, current: number) {
  const expected = (request.query as { expectedUpdatedAt?: number }).expectedUpdatedAt;
  if (expected === undefined) {
    if (request.headers['idempotency-key']) supplierConflict('expectedUpdatedAt is required', 400);
  } else if (expected !== current) supplierConflict('Document has changed. Refresh before saving.');
}

class Rejection<T> {
  constructor(readonly value: T) {}
}

// Domain rejections must unwind snapshots, document counters and the receipt together.
export async function supplierMutation<T>(
  request: FastifyRequest,
  action: string,
  execute: (tx: DbExecutor) => Promise<T>,
  identify: (value: T) => string | null,
  replay: (tx: DbExecutor, id: string) => Promise<T>,
  body: unknown = request.body,
) {
  const key = request.headers['idempotency-key'];
  if (Array.isArray(key)) supplierConflict('Invalid Idempotency-Key', 400);
  const write = async (tx: DbExecutor) => {
    const value = await execute(tx);
    const resourceId = identify(value);
    if (resourceId === null) throw new Rejection(value);
    return { value, resourceId };
  };
  try {
    if (!key) return { ...(await withDbTransaction(write)), replayed: false };
    if (!request.user) supplierConflict('Unauthorized', 401);
    return await runMutation<T>({
      userId: request.user.id,
      key,
      action,
      input: JSON.parse(JSON.stringify([request.params, request.query, body])),
      execute: write,
      replay: (tx, id) => replay(tx, id ?? supplierConflict('Missing receipt identity')),
    });
  } catch (error) {
    if (getForeignKeyViolation(error)) supplierConflict('Linked records have changed');
    if (error instanceof Rejection) return { value: error.value as T, replayed: false };
    throw error;
  }
}
