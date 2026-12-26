import { createHash } from 'node:crypto';
import { type DbExecutor, withDbTransaction } from '../db/drizzle.ts';
import { lockReceipt, recordReceipt } from '../repositories/mutationReceiptsRepo.ts';

export const mutationKeyPattern =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$';
export const mutationHeaders = {
  type: 'object',
  properties: {
    'idempotency-key': {
      type: 'string',
      pattern: mutationKeyPattern,
      description: 'Reuse one UUID v4 per intent for 24 hours. Omit for legacy execution.',
    },
  },
} as const;

type Json = string | boolean | number | null | Json[] | { [name: string]: Json };
function canonical(value: Json): Json {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  }
  if (value === undefined || (typeof value === 'number' && !Number.isFinite(value)))
    throw new TypeError('Expected JSON mutation input');
  return value;
}

// Only non-secret, validated JSON and stable public identifiers belong here.
// Throw on any failed write. A returned value means success and commits the receipt.
export async function runMutation<T>(options: {
  userId: string;
  key: string | undefined;
  action: string;
  input: Json;
  execute: (tx: DbExecutor) => Promise<{ value: T; resourceId?: string }>;
  replay: (tx: DbExecutor, resourceId: string | null) => Promise<T>;
}): Promise<{ value: T; replayed: boolean }> {
  const { userId, action, input, execute, replay } = options;
  const key = options.key?.toLowerCase();
  if (key !== undefined && !new RegExp(mutationKeyPattern).test(key)) {
    throw Object.assign(new Error('Invalid Idempotency-Key'), { statusCode: 400 });
  }
  return withDbTransaction(
    async (tx) => {
      if (key === undefined) return { value: (await execute(tx)).value, replayed: false };
      const fingerprint = createHash('sha256')
        .update(JSON.stringify([action, canonical(input)]))
        .digest('hex');
      const prior = await lockReceipt(tx, userId, key);
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw Object.assign(new Error('Idempotency-Key already used for another operation'), {
            statusCode: 409,
          });
        return { value: await replay(tx, prior.resourceId), replayed: true };
      }
      const result = await execute(tx);
      await recordReceipt(tx, userId, key, fingerprint, result.resourceId ?? null);
      return { value: result.value, replayed: false };
    },
    { isolationLevel: 'read committed' },
  );
}
