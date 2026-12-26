import type { FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { requireDocumentStatus } from '../middleware/actionGuard.ts';
import * as offers from '../repositories/clientOffersRepo.ts';
import * as quotes from '../repositories/clientQuotesRepo.ts';
import * as offerVersions from '../repositories/offerVersionsRepo.ts';
import * as quoteVersions from '../repositories/quoteVersionsRepo.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import { normalizeQuoteStatus } from '../utils/quote-status.ts';
import { mutationHeaders, runMutation } from './mutation.ts';

export const salesRestoreSchema = {
  headers: mutationHeaders,
  querystring: {
    type: 'object',
    properties: {
      expectedVersion: {
        type: 'string',
        pattern: '^[0-9]{1,16}$',
        description: 'updatedAt of the displayed document. Required for keyed restores.',
      },
    },
  },
} as const;

type Failure = {
  ok: false;
  statusCode: 404 | 409;
  message: string;
  action: string;
  secondaryLabel?: string;
  extraBody?: Record<string, unknown>;
};
class RejectedRestore extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
  }
}
const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

export type SalesRestoreWrite = (
  tx: DbExecutor,
  current: { status: string; expirationDate: string | null } | null,
  versioned: boolean,
) => Promise<{ ok: true } | Failure>;

export async function restoreSalesVersion<T extends { updatedAt: number }>(
  request: FastifyRequest,
  kind: 'quote' | 'offer',
  id: string,
  versionId: string,
  write: SalesRestoreWrite,
  read: (tx: DbExecutor) => Promise<T | null>,
) {
  const key = request.headers['idempotency-key'];
  const { expectedVersion } = request.query as { expectedVersion?: string };
  if (!request.user) throw fail(401, 'Authentication required');
  if (Array.isArray(key) || (key && !expectedVersion))
    throw fail(400, 'Expected a single key and expectedVersion');
  const scope = kind === 'quote' ? 'sales.client_quotes' : 'sales.client_offers';
  if (key && !requestHasPermission(request, scope + '.view'))
    throw fail(403, 'Document access required');
  const lock = kind === 'quote' ? quotes.lockCurrentById : offers.lockExistingById;
  const versions = kind === 'quote' ? quoteVersions : offerVersions;
  const stale = () => fail(409, 'Document changed. Reload before restoring.');
  const readCurrent = async (tx: DbExecutor) => {
    const value = await read(tx);
    if (!value) throw stale();
    return value;
  };
  try {
    const result = await runMutation<T>({
      userId: request.user.id,
      key,
      action: scope + '.restore_version',
      input: { id, versionId, expectedVersion: expectedVersion ?? null },
      execute: async (tx) => {
        const current = await lock(id, tx);
        if (expectedVersion && current?.updatedAt !== Number(expectedVersion)) throw stale();
        const outcome = await write(tx, current, expectedVersion !== undefined);
        if (!outcome.ok) throw new RejectedRestore(outcome);
        const value = await readCurrent(tx);
        return { value, resourceId: String(value.updatedAt) };
      },
      replay: async (tx, stamp) => {
        const current = await lock(id, tx);
        // The immutable history row is scoped to this document and cascades on deletion.
        if (
          !current ||
          String(current.updatedAt) !== stamp ||
          !(await versions.findById(id, versionId, tx))
        )
          throw stale();
        const status = normalizeQuoteStatus(current.status);
        if (status !== 'draft') requireDocumentStatus(request, scope, status);
        return readCurrent(tx);
      },
    });
    return { ok: true as const, document: result.value, replayed: result.replayed };
  } catch (error) {
    if (error instanceof RejectedRestore) return error.failure;
    throw error;
  }
}
