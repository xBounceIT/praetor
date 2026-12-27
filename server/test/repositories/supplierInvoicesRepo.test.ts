import { beforeEach, describe, expect, test } from 'bun:test';
import type { DbExecutor } from '../../db/drizzle.ts';
import * as supplierInvoicesRepo from '../../repositories/supplierInvoicesRepo.ts';
import { type FakeExecutor, makeRow, setupTestDb } from '../helpers/fakeExecutor.ts';

let exec: FakeExecutor;
let testDb: DbExecutor;

beforeEach(() => {
  ({ exec, testDb } = setupTestDb());
});

// Builder fixtures match the column order in db/schema/supplierInvoices.ts. Drizzle's date
// columns in `mode: 'string'` return YYYY-MM-DD strings; numerics return as strings;
// timestamps return as Date instances.
const INVOICE_BASE: readonly unknown[] = [
  'SINV-2026-0001',
  'so-1',
  's-1',
  'Acme',
  '2026-04-01',
  '2026-04-30',
  'draft',
  '100.50',
  '120.60',
  '0',
  null,
  new Date(1735689600000),
  new Date(1735689700000),
];

const invoiceRow = (overrides: Record<number, unknown> = {}) => makeRow(INVOICE_BASE, overrides);

const ITEM_BASE: readonly unknown[] = [
  'sinv-item-1',
  'SINV-2026-0001',
  null,
  'Widget',
  '2',
  '50',
  null,
  false,
  new Date(1735689600000),
];

const itemRow = (overrides: Record<number, unknown> = {}) => makeRow(ITEM_BASE, overrides);

// lockExistingById select({...}) returns array-mode rows in Drizzle's node-postgres driver.
// Order: [id, status, issueDate, dueDate, total, amountPaid, supplierName]
const LOCK_ROW: unknown[] = [
  'SINV-2026-0001',
  'draft',
  '2026-04-01',
  '2026-04-30',
  '120.60',
  '0',
  'Acme',
];

describe('listAll mapInvoice', () => {
  test('coerces numeric subtotal/total/amountPaid', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    const result = await supplierInvoicesRepo.listAll(testDb);
    expect(result[0].subtotal).toBe(100.5);
    expect(result[0].total).toBe(120.6);
    expect(result[0].amountPaid).toBe(0);
  });

  test('defaults null numerics to 0', async () => {
    exec.enqueue({ rows: [invoiceRow({ 7: null, 8: null, 9: null })] });
    const result = await supplierInvoicesRepo.listAll(testDb);
    expect(result[0].subtotal).toBe(0);
    expect(result[0].total).toBe(0);
    expect(result[0].amountPaid).toBe(0);
  });

  test('passes issueDate/dueDate through as YYYY-MM-DD strings', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    const result = await supplierInvoicesRepo.listAll(testDb);
    expect(result[0].issueDate).toBe('2026-04-01');
    expect(result[0].dueDate).toBe('2026-04-30');
  });

  test('caps the result set with LIST_ALL_LIMIT to avoid unbounded loads', async () => {
    exec.enqueue({ rows: [] });
    await supplierInvoicesRepo.listAll(testDb);
    expect(exec.calls[0].sql.toLowerCase()).toContain('limit');
    expect(exec.calls[0].params).toContain(supplierInvoicesRepo.LIST_ALL_LIMIT);
  });
});

describe('listAllItems', () => {
  test('coerces item numerics', async () => {
    exec.enqueue({ rows: [itemRow()] });
    const result = await supplierInvoicesRepo.listAllItems(testDb);
    expect(result[0].quantity).toBe(2);
    expect(result[0].unitPrice).toBe(50);
    expect(result[0].discount).toBe(0);
    expect(result[0].legacyDiscountRounding).toBe(false);
  });
});

describe('listAllWithItems', () => {
  test('queries items only for the capped invoice ids with deterministic ordering', async () => {
    exec.enqueue({
      rows: [invoiceRow({ 0: 'SINV-2' }), invoiceRow({ 0: 'SINV-1' })],
    });
    exec.enqueue({ rows: [] });

    await supplierInvoicesRepo.listAllWithItems(testDb);

    const itemQuery = exec.calls[1];
    expect(itemQuery.sql.toLowerCase()).toContain('where "supplier_invoice_items"."invoice_id" in');
    expect(itemQuery.params).toContain('SINV-2');
    expect(itemQuery.params).toContain('SINV-1');
    expect(itemQuery.sql.toLowerCase()).toMatch(/order by.*"created_at".*,.*"id"/);
  });

  test('groups items by invoiceId and preserves invoice order', async () => {
    exec.enqueue({
      rows: [invoiceRow({ 0: 'SINV-1' }), invoiceRow({ 0: 'SINV-2' })],
    });
    exec.enqueue({
      rows: [
        itemRow({ 0: 'i-a', 1: 'SINV-2' }),
        itemRow({ 0: 'i-b', 1: 'SINV-1' }),
        itemRow({ 0: 'i-c', 1: 'SINV-1' }),
      ],
    });
    const result = await supplierInvoicesRepo.listAllWithItems(testDb);
    expect(result.map((i) => i.id)).toEqual(['SINV-1', 'SINV-2']);
    expect(result[0].items.map((i) => i.id)).toEqual(['i-b', 'i-c']);
    expect(result[1].items.map((i) => i.id)).toEqual(['i-a']);
  });

  test('returns empty items array when no items exist', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    exec.enqueue({ rows: [] });
    const result = await supplierInvoicesRepo.listAllWithItems(testDb);
    expect(result[0].items).toEqual([]);
  });

  test('skips the item query when the capped invoice list is empty', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.listAllWithItems(testDb)).toEqual([]);
    expect(exec.calls).toHaveLength(1);
  });
});

describe('findItemsForInvoice', () => {
  test('filters by invoice_id and maps rows', async () => {
    exec.enqueue({ rows: [itemRow()] });
    const result = await supplierInvoicesRepo.findItemsForInvoice('SINV-2026-0001', testDb);
    expect(exec.calls[0].params).toContain('SINV-2026-0001');
    expect(result[0].id).toBe('sinv-item-1');
  });

  test('orders rows by saved position, then legacy created_at and id', async () => {
    exec.enqueue({ rows: [] });
    await supplierInvoicesRepo.findItemsForInvoice('SINV-2026-0001', testDb);
    const sql = exec.calls[0].sql.toLowerCase();
    expect(sql).toContain('order by');
    expect(sql).toMatch(/order by.*"position".*,.*"created_at".*,.*"id"/);
  });
});

describe('findInvoiceForLinkedSale', () => {
  test('returns id when found', async () => {
    exec.enqueue({ rows: [['SINV-2026-0001']] });
    expect(await supplierInvoicesRepo.findInvoiceForLinkedSale('so-1', testDb)).toBe(
      'SINV-2026-0001',
    );
  });

  test('returns null when no match', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.findInvoiceForLinkedSale('so-x', testDb)).toBeNull();
  });
});

describe('findExisting', () => {
  test('returns update-gating fields', async () => {
    exec.enqueue({
      rows: [['SINV-2026-0001', 'draft', '2026-04-01', '2026-04-30', '120.60', '20.10']],
    });
    expect(await supplierInvoicesRepo.findExisting('SINV-2026-0001', testDb)).toEqual({
      id: 'SINV-2026-0001',
      status: 'draft',
      issueDate: '2026-04-01',
      dueDate: '2026-04-30',
      total: 120.6,
      amountPaid: 20.1,
    });
  });
});

describe('lockExistingById', () => {
  test('locks and returns the fields needed by mutation gates', async () => {
    exec.enqueue({
      rows: [
        [
          'SINV-2026-0001',
          'draft',
          '2026-04-01',
          '2026-04-30',
          '120.60',
          '20.10',
          'Acme',
          's1',
          null,
          null,
          '120.60',
          '15.50',
          'currency',
        ],
      ],
    });

    expect(await supplierInvoicesRepo.lockExistingById('SINV-2026-0001', testDb)).toEqual({
      id: 'SINV-2026-0001',
      status: 'draft',
      issueDate: '2026-04-01',
      dueDate: '2026-04-30',
      total: 120.6,
      amountPaid: 20.1,
      supplierName: 'Acme',
      supplierId: 's1',
      linkedSaleId: null,
      updatedAt: 0,
      subtotal: 120.6,
      orderDiscount: 15.5,
      orderDiscountType: 'currency',
    });
    expect(exec.calls[0].sql.toLowerCase()).toContain('for update');
  });
});

describe('maxSequenceForYear', () => {
  test('parses string maxSequence to BigInt', async () => {
    exec.enqueue({ rows: [{ maxSequence: '42' }] });
    expect(await supplierInvoicesRepo.maxSequenceForYear('2026', testDb)).toBe(42n);
  });

  test('parses numeric maxSequence as BigInt', async () => {
    exec.enqueue({ rows: [{ maxSequence: 7 }] });
    expect(await supplierInvoicesRepo.maxSequenceForYear('2026', testDb)).toBe(7n);
  });

  test('preserves sequence values beyond Number safe integer precision', async () => {
    exec.enqueue({ rows: [{ maxSequence: '9007199254740993' }] });
    expect(await supplierInvoicesRepo.maxSequenceForYear('2026', testDb)).toBe(9007199254740993n);
  });

  test('uses regex parameter for the year', async () => {
    exec.enqueue({ rows: [{ maxSequence: 0 }] });
    await supplierInvoicesRepo.maxSequenceForYear('2026', testDb);
    expect(exec.calls[0].params).toContain('^SINV-2026-[0-9]+$');
  });

  test('returns 0 when no rows or null maxSequence', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.maxSequenceForYear('2026', testDb)).toBe(0n);
  });

  test('rejects non-4-digit years before building the regex', async () => {
    await expect(supplierInvoicesRepo.maxSequenceForYear('2026.*', testDb)).rejects.toThrow(
      'supplier invoice year must be a 4-digit year',
    );
    expect(exec.calls).toHaveLength(0);
  });
});

describe('create', () => {
  test('does NOT swallow unique-violation errors (propagates with cause preserved)', async () => {
    exec.enqueue(() => {
      const err = new Error('duplicate key') as Error & { code?: string; constraint?: string };
      err.code = '23505';
      err.constraint = 'supplier_invoices_pkey';
      throw err;
    });
    let thrown: unknown;
    try {
      await supplierInvoicesRepo.create(
        {
          id: 'SINV-2026-0001',
          linkedSaleId: null,
          supplierId: 's-1',
          supplierName: 'Acme',
          issueDate: '2026-04-01',
          dueDate: '2026-04-30',
          status: 'draft',
          subtotal: 0,
          total: 0,
          amountPaid: 0,
          notes: null,
        },
        testDb,
      );
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeDefined();
    const inner = (thrown as { cause?: Error & { code?: string } }).cause;
    expect(inner?.code).toBe('23505');
    expect(inner?.message).toContain('duplicate key');
  });

  test('returns mapped invoice on success', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    const result = await supplierInvoicesRepo.create(
      {
        id: 'SINV-2026-0001',
        linkedSaleId: 'so-1',
        supplierId: 's-1',
        supplierName: 'Acme',
        issueDate: '2026-04-01',
        dueDate: '2026-04-30',
        status: 'draft',
        subtotal: 100.5,
        total: 120.6,
        amountPaid: 0,
        notes: null,
      },
      testDb,
    );
    expect(result.id).toBe('SINV-2026-0001');
    expect(result.subtotal).toBe(100.5);
    expect(result.issueDate).toBe('2026-04-01');
  });
});

describe('update', () => {
  test('binds patch values via COALESCE, WHERE id last - no id in SET (issue #621)', async () => {
    // lockExistingById inside runAtomically — array-mode select({...})
    exec.enqueue({ rows: [LOCK_ROW] });
    exec.enqueue({ rows: [invoiceRow()] });
    await supplierInvoicesRepo.update(
      'SINV-2026-0001',
      { status: 'paid', amountPaid: 100 },
      testDb,
    );
    const sql = exec.calls[0].sql;
    expect(sql).toContain('select');
    expect(sql).toContain('for update');
    // The UPDATE is the second call (call index 1)
    const updateSql = exec.calls[1].sql;
    expect(updateSql).toContain('update "supplier_invoices"');
    expect(updateSql).toContain('COALESCE');
    expect(updateSql).toContain('clock_timestamp()');
    expect(updateSql).not.toMatch(/set[^"]*"id"\s*=/i);
    expect(updateSql).toContain('"id" = $10');
    expect(exec.calls[1].params).toHaveLength(10);
    expect(exec.calls[1].params[4]).toBe('paid');
    expect(exec.calls[1].params[7]).toBe('100');
    expect(exec.calls[1].params[9]).toBe('SINV-2026-0001');
  });

  test('returns null when lock finds no row', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.update('SINV-X', { status: 'paid' }, testDb)).toBeNull();
  });

  test('empty patch falls back to SELECT (no UPDATE issued, updated_at preserved)', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    const result = await supplierInvoicesRepo.update('SINV-2026-0001', {}, testDb);
    const sqlText = exec.calls[0].sql.toLowerCase();
    expect(sqlText).not.toContain('update "supplier_invoices"');
    expect(sqlText).toContain('select');
    expect(result?.id).toBe('SINV-2026-0001');
  });

  test('patch with only undefined values also falls back to SELECT', async () => {
    exec.enqueue({ rows: [invoiceRow()] });
    await supplierInvoicesRepo.update(
      'SINV-2026-0001',
      { status: undefined, notes: undefined },
      testDb,
    );
    expect(exec.calls[0].sql.toLowerCase()).not.toContain('update "supplier_invoices"');
  });
});

describe('rename', () => {
  test('issues a dedicated UPDATE that sets the id column and returns the mapped invoice', async () => {
    // lockExistingById inside runAtomically
    exec.enqueue({ rows: [LOCK_ROW] });
    exec.enqueue({ rows: [invoiceRow({ 0: 'SINV-2026-0002' })] });
    const result = await supplierInvoicesRepo.rename('SINV-2026-0001', 'SINV-2026-0002', testDb);
    // Call 0 is the lock query
    expect(exec.calls[0].sql.toLowerCase()).toContain('for update');
    // Call 1 is the rename UPDATE
    const renameSql = exec.calls[1].sql.toLowerCase();
    expect(renameSql).toContain('update "supplier_invoices"');
    expect(renameSql).toMatch(/set[^"]*"id"\s*=/);
    expect(renameSql).toContain('clock_timestamp()');
    expect(exec.calls[1].params).toContain('SINV-2026-0002');
    expect(exec.calls[1].params).toContain('SINV-2026-0001');
    expect(result?.id).toBe('SINV-2026-0002');
  });

  test('returns null when no row matched currentId', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.rename('SINV-X', 'SINV-Y', testDb)).toBeNull();
  });
});

describe('replaceItems', () => {
  test('issues DELETE then a single multi-row INSERT and preserves calculation provenance', async () => {
    exec.enqueue({ rows: [] });
    exec.enqueue({ rows: [itemRow({ 0: 'sinv-item-a', 3: 'A', 4: '1', 5: '5' })] });
    await supplierInvoicesRepo.replaceItems(
      'SINV-2026-0001',
      [
        {
          id: 'sinv-item-a',
          productId: null,
          description: 'A',
          quantity: 1,
          unitPrice: 5,
          discount: 0,
          legacyDiscountRounding: true,
          durationMonths: 1,
          durationUnit: 'months',
        },
      ],
      testDb,
    );
    expect(exec.calls).toHaveLength(2);
    expect(exec.calls[0].sql).toContain('delete from "supplier_invoice_items"');
    expect(exec.calls[1].sql).toContain('insert into "supplier_invoice_items"');
    expect(exec.calls[1].params).toContain(true);
  });

  test('with empty items, deletes existing and skips INSERT', async () => {
    exec.enqueue({ rows: [] });
    const result = await supplierInvoicesRepo.replaceItems('SINV-2026-0001', [], testDb);
    expect(exec.calls).toHaveLength(1);
    expect(exec.calls[0].sql).toContain('delete from');
    expect(result).toEqual([]);
  });
});

describe('deleteById', () => {
  test('returns true when row deleted', async () => {
    // lockExistingById inside runAtomically
    exec.enqueue({ rows: [LOCK_ROW] });
    exec.enqueue({ rows: [], rowCount: 1 });
    expect(await supplierInvoicesRepo.deleteById('SINV-2026-0001', testDb)).toBe(true);
    expect(exec.calls[0].sql.toLowerCase()).toContain('for update');
  });

  test('returns false when lock finds no row', async () => {
    exec.enqueue({ rows: [] });
    expect(await supplierInvoicesRepo.deleteById('SINV-2026-9999', testDb)).toBe(false);
  });
});
