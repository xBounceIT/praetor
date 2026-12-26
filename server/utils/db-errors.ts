import { DatabaseError } from 'pg';

export { DatabaseError };

// Drizzle wraps thrown driver errors in `DrizzleQueryError` with the original error available via
// `.cause`. Match PostgreSQL errors structurally by SQLSTATE: `instanceof DatabaseError` is not
// reliable when the driver is loaded more than once (for example in isolated tests or bundles).
const findByCode = (err: unknown, ...codes: string[]): DatabaseError | null => {
  let current: unknown = err;
  for (let depth = 0; depth < 8; depth++) {
    if (current === null || typeof current !== 'object') return null;
    const candidate = current as { cause?: unknown; code?: unknown };
    if (typeof candidate.code === 'string' && codes.includes(candidate.code))
      return current as DatabaseError;
    const next = candidate.cause;
    if (next === current) return null;
    current = next;
  }
  return null;
};

export const getUniqueViolation = (err: unknown): DatabaseError | null => findByCode(err, '23505');

// PostgreSQL 18 reports RESTRICT on referenced rows separately from other FK violations.
export const getForeignKeyViolation = (err: unknown): DatabaseError | null =>
  findByCode(err, '23503', '23001');

export const isTransactionAborted = (error: unknown) => !!findByCode(error, '40001', '40P01');

export const isLockUnavailable = (error: unknown) => !!findByCode(error, '55P03');

export class SupplierOrderReferenceConflict extends Error {
  constructor() {
    super('Supplier order references have changed');
  }
}
