import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  formatSequenceSuffix,
  generateClientOrderId,
  generatePrefixedId,
  generateSupplierOrderId,
  ITEM_ID_COLUMN_LENGTH,
  ITEM_ID_PREFIXES,
} from '../../utils/order-ids.ts';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

describe('generatePrefixedId', () => {
  test('formats id as prefix-uuid', () => {
    const id = generatePrefixedId('audit');
    expect(id).toMatch(new RegExp(`^audit-${UUID_RE.source}$`));
  });

  test('produces a fresh id per call', () => {
    expect(generatePrefixedId('x')).not.toBe(generatePrefixedId('x'));
  });

  test('preserves multi-segment prefixes verbatim', () => {
    const id = generatePrefixedId('rpt-chat');
    expect(id.startsWith('rpt-chat-')).toBe(true);
  });
});

describe('ITEM_ID_PREFIXES (per-line-item id generation)', () => {
  // Regression guard for #524: every item-id prefix must produce a `<prefix>-<UUID>` shape
  // (i.e. the crypto-backed `generatePrefixedId` path), not the previous Date.now+Math.random
  // body that this PR removed.
  test.each(Object.entries(ITEM_ID_PREFIXES))(
    'ITEM_ID_PREFIXES.%s yields a `<prefix>-<uuid>` id',
    (_key, prefix) => {
      const id = generatePrefixedId(prefix);
      expect(id).toMatch(new RegExp(`^${prefix}-${UUID_RE.source}$`));
    },
  );

  // The id columns in `server/db/schema/*` are `varchar(50)`. Adding a longer prefix here
  // without widening those columns would silently truncate inserts; this asserts the invariant
  // so a future prefix addition fails the test instead of the database.
  test.each(Object.entries(ITEM_ID_PREFIXES))(
    'ITEM_ID_PREFIXES.%s fits within ITEM_ID_COLUMN_LENGTH',
    (_key, prefix) => {
      expect(generatePrefixedId(prefix).length).toBeLessThanOrEqual(ITEM_ID_COLUMN_LENGTH);
    },
  );
});

describe('formatSequenceSuffix', () => {
  test('uses 4 digits as the minimum display width', () => {
    expect(formatSequenceSuffix(1)).toBe('0001');
    expect(formatSequenceSuffix(9999)).toBe('9999');
  });

  test('keeps sequence suffixes untruncated after 9999', () => {
    expect(formatSequenceSuffix(10000)).toBe('10000');
  });
});

// `generateClientOrderId` / `generateSupplierOrderId` should be race-free: they back onto
// PostgreSQL SEQUENCEs (`order_id_seq`, `supplier_order_id_seq`) via `nextval()`. We mock
// the executor so the test runs without a live DB while still exercising the actual logic
// the routes will execute.
describe('generateSequentialId (sequence-backed)', () => {
  let counter: number;
  let mockExec: { execute: ReturnType<typeof mock> };

  beforeEach(() => {
    counter = 0;
    mockExec = {
      execute: mock(async () => {
        counter += 1;
        return { rows: [{ nextValue: counter }] };
      }),
    };
  });

  afterEach(() => {
    mockExec.execute.mockReset();
  });

  test('uses nextval() rather than SELECT MAX', async () => {
    await generateClientOrderId(mockExec as never);
    // The drizzle SQL object passed to execute() carries the literal `nextval(` we wrote.
    const callArg = mockExec.execute.mock.calls[0]?.[0] as unknown;
    const serialized = JSON.stringify(callArg);
    expect(serialized).toContain('nextval');
    expect(serialized).not.toContain('MAX(');
  });

  test('concurrent generateClientOrderId calls produce unique sequential ids', async () => {
    const ids = await Promise.all(
      Array.from({ length: 50 }, () => generateClientOrderId(mockExec as never)),
    );
    expect(new Set(ids).size).toBe(ids.length);
    const year = new Date().getFullYear();
    for (const id of ids) {
      expect(id).toMatch(new RegExp(`^ORD-${year}-\\d{4,}$`));
    }
  });

  test('concurrent generateSupplierOrderId calls produce unique sequential ids', async () => {
    const ids = await Promise.all(
      Array.from({ length: 25 }, () => generateSupplierOrderId(mockExec as never)),
    );
    expect(new Set(ids).size).toBe(ids.length);
    const year = new Date().getFullYear();
    for (const id of ids) {
      expect(id).toMatch(new RegExp(`^SORD-${year}-\\d{4,}$`));
    }
  });

  test('formats sequence value as zero-padded 4-digit suffix', async () => {
    const id = await generateClientOrderId(mockExec as never);
    const year = new Date().getFullYear();
    expect(id).toBe(`ORD-${year}-0001`);
  });

  test('does not truncate generated ids after the 4-digit range', async () => {
    counter = 9999;
    const id = await generateClientOrderId(mockExec as never);
    const year = new Date().getFullYear();
    expect(id).toBe(`ORD-${year}-10000`);
  });
});
