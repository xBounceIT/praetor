import { beforeEach, describe, expect, test } from 'bun:test';
import type { DbExecutor } from '../../db/drizzle.ts';
import * as clientOffersRepo from '../../repositories/clientOffersRepo.ts';
import { type FakeExecutor, makeRow, setupTestDb } from '../helpers/fakeExecutor.ts';

let exec: FakeExecutor;
let testDb: DbExecutor;

beforeEach(() => {
  ({ exec, testDb } = setupTestDb());
});

// Builder fixtures match the column order in db/schema/customerOffers.ts and
// db/schema/customerOfferItems.ts.
const OFFER_BASE: readonly unknown[] = [
  'co-1',
  'cq-1',
  'c-1',
  'Acme',
  'net30',
  '5',
  'percentage',
  'draft',
  null,
  '2026-06-01',
  null,
  new Date('2026-01-01T00:00:00Z'),
  new Date('2026-01-01T00:01:40Z'),
];

const offerRow = (overrides: Record<number, unknown> = {}) => makeRow(OFFER_BASE, overrides);

// customer_offer_items column order (from schema): created_at sits at index 10 (earlier than
// the supplier_quote_* group), and duration_months / duration_unit trail as the last two
// columns (indices 16 / 17).
const ITEM_BASE: readonly unknown[] = [
  'coi-1',
  'co-1',
  'p-1',
  'Widget',
  '2',
  '10',
  '5',
  null,
  '0',
  null,
  new Date('2026-01-01T00:00:00Z'),
  'unit',
  null,
  null,
  null,
  null,
  1,
  'months',
];

const itemRow = (overrides: Record<number, unknown> = {}) => makeRow(ITEM_BASE, overrides);

describe('listAll', () => {
  test('orders by created_at DESC and maps types', async () => {
    exec.enqueue({ rows: [offerRow()] });
    const result = await clientOffersRepo.listAll(testDb);
    expect(exec.calls[0].sql).toContain('from "customer_offers"');
    expect(exec.calls[0].sql).toContain('order by "customer_offers"."created_at" desc');
    expect(result[0].discount).toBe(5);
    expect(result[0].deliveryDate).toBeNull();
    expect(result[0].expirationDate).toBe('2026-06-01');
  });

  test('maps delivery_date as a date-only string', async () => {
    exec.enqueue({ rows: [offerRow({ 8: '2026-05-14' })] });
    const result = await clientOffersRepo.listAll(testDb);
    expect(result[0].deliveryDate).toBe('2026-05-14');
  });
});

describe('listAllItems', () => {
  test('orders items by position then creation time and id', async () => {
    exec.enqueue({ rows: [itemRow()] });
    const result = await clientOffersRepo.listAllItems(testDb);
    expect(exec.calls[0].sql).toContain(
      'order by "customer_offer_items"."position" asc, "customer_offer_items"."created_at" asc, "customer_offer_items"."id" asc',
    );
    expect(result[0].quantity).toBe(2);
    expect(result[0].unitPrice).toBe(10);
    expect(result[0].unitType).toBe('unit');
    expect(result[0].durationMonths).toBe(1);
    expect(result[0].durationUnit).toBe('months');
  });

  test('maps a multi-month duration through to durationMonths (issue #757)', async () => {
    exec.enqueue({ rows: [itemRow({ 16: 12 })] });
    const result = await clientOffersRepo.listAllItems(testDb);
    expect(result[0].durationMonths).toBe(12);
  });

  test('maps duration_unit through to durationUnit (issue #757)', async () => {
    exec.enqueue({ rows: [itemRow({ 17: 'years' })] });
    const result = await clientOffersRepo.listAllItems(testDb);
    expect(result[0].durationUnit).toBe('years');
  });
});

describe('existsById / findIdConflict', () => {
  test('existsById returns true on match', async () => {
    exec.enqueue({ rows: [['co-1']] });
    expect(await clientOffersRepo.existsById('co-1', testDb)).toBe(true);
  });

  test('findIdConflict excludes the current id via <> predicate', async () => {
    exec.enqueue({ rows: [] });
    await clientOffersRepo.findIdConflict('new', 'cur', testDb);
    expect(exec.calls[0].sql).toContain('"id" <> $2');
    expect(exec.calls[0].params).toEqual(['new', 'cur']);
  });
});

describe('findExisting', () => {
  test('returns existing offer fields needed for permission checks', async () => {
    exec.enqueue({
      rows: [
        ['co-1', 'cq-1', null, 'c-1', 'Acme', '125.50', 'currency', 'draft', null, '2999-12-31'],
      ],
    });
    const result = await clientOffersRepo.findExisting('co-1', testDb);
    expect(result?.linkedQuoteId).toBe('cq-1');
    expect(result?.discount).toBe(125.5);
    expect(result?.discountType).toBe('currency');
    expect(result?.status).toBe('draft');
  });

  test('returns null when not found', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.findExisting('co-x', testDb)).toBeNull();
  });
});

describe('lockExistingById', () => {
  test('uses FOR UPDATE in the emitted SQL', async () => {
    exec.enqueue({
      rows: [['co-1', 'cq-1', null, 'c-1', 'Acme', '0', 'percentage', 'draft', null, '2999-12-31']],
    });
    await clientOffersRepo.lockExistingById('co-1', testDb);
    expect(exec.calls[0].sql.toLowerCase()).toContain('for update');
    expect(exec.calls[0].params).toContain('co-1');
  });

  test('returns mapped row when present', async () => {
    exec.enqueue({
      rows: [['co-1', 'cq-1', null, 'c-1', 'Acme', '0', 'percentage', 'draft', null, '2999-12-31']],
    });
    const result = await clientOffersRepo.lockExistingById('co-1', testDb);
    expect(result?.id).toBe('co-1');
    expect(result?.status).toBe('draft');
  });

  test('returns null when row missing', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.lockExistingById('co-x', testDb)).toBeNull();
  });
});

describe('findExistingForQuote', () => {
  test('returns offer id when one exists for the quote', async () => {
    exec.enqueue({ rows: [['co-1']] });
    expect(await clientOffersRepo.findExistingForQuote('cq-1', testDb)).toBe('co-1');
  });

  test('returns null when none exists', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.findExistingForQuote('cq-1', testDb)).toBeNull();
  });
});

describe('findStatusAndClientName', () => {
  test('returns status + clientName when offer exists', async () => {
    exec.enqueue({ rows: [['draft', 'Acme', '2999-12-31']] });
    const result = await clientOffersRepo.findStatusAndClientName('co-1', testDb);
    expect(exec.calls[0].params).toEqual(['co-1']);
    expect(result).toEqual({ status: 'draft', clientName: 'Acme', expirationDate: '2999-12-31' });
  });

  test('returns null when not found', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.findStatusAndClientName('co-x', testDb)).toBeNull();
  });
});

describe('findItemsForOffer', () => {
  test('queries by offer_id and maps rows', async () => {
    exec.enqueue({ rows: [itemRow(), itemRow({ 0: 'coi-2', 4: '3' })] });
    const result = await clientOffersRepo.findItemsForOffer('co-1', testDb);
    expect(exec.calls[0].sql).toContain('from "customer_offer_items"');
    expect(exec.calls[0].sql).toContain('"offer_id" = $1');
    expect(exec.calls[0].params).toEqual(['co-1']);
    expect(result.map((i) => i.id)).toEqual(['coi-1', 'coi-2']);
    expect(result[1].quantity).toBe(3);
  });

  test('orders rows by position with deterministic legacy tie-breakers', async () => {
    exec.enqueue({ rows: [] });
    await clientOffersRepo.findItemsForOffer('co-1', testDb);
    const sql = exec.calls[0].sql.toLowerCase();
    expect(sql).toContain('order by');
    expect(sql).toMatch(/order by .*"position".*,.*"created_at".*,.*"id"/);
  });

  test('returns [] when no items for offer', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.findItemsForOffer('co-x', testDb)).toEqual([]);
  });
});

describe('findLinkedSaleId', () => {
  test('queries sales.linked_offer_id and returns sale id', async () => {
    exec.enqueue({ rows: [['s-1']] });
    const result = await clientOffersRepo.findLinkedSaleId('co-1', testDb);
    expect(exec.calls[0].sql).toContain('from "sales"');
    expect(exec.calls[0].sql).toContain('"linked_offer_id" = $1');
    expect(result).toBe('s-1');
  });
});

describe('create', () => {
  test('inserts the candidate linkage field and returns the mapped offer', async () => {
    exec.enqueue({ rows: [offerRow()] });
    const result = await clientOffersRepo.create(
      {
        id: 'co-1',
        description: 'Annual support offer',
        linkedQuoteId: 'cq-1',
        clientId: 'c-1',
        clientName: 'Acme',
        paymentTerms: 'net30',
        discount: 5,
        discountType: 'percentage',
        status: 'draft',
        deliveryDate: null,
        expirationDate: '2026-06-01',
        notes: null,
      },
      testDb,
    );
    expect(exec.calls[0].sql).toContain('insert into "customer_offers"');
    expect(exec.calls[0].params).toHaveLength(13);
    expect(exec.calls[0].params).toContain('Annual support offer');
    expect(exec.calls[0].params[5]).toBe('5'); // discount via numericForDb
    expect(result.id).toBe('co-1');
  });
});

describe('update', () => {
  test('binds patch values via COALESCE, WHERE id last - no id in SET', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.update('co-1', { status: 'accepted' }, testDb);
    const sql = exec.calls[0].sql;
    expect(sql).toContain('update "customer_offers"');
    expect(sql).toContain('COALESCE');
    expect(sql).toContain('CURRENT_TIMESTAMP');
    // The SET clause must NOT touch the primary key column (issue #621).
    expect(sql).not.toMatch(/set[^"]*"id"\s*=/i);
    // Omitted deliveryDate keeps the column (no bound param); 8 COALESCE/direct args + WHERE id.
    expect(sql).toContain('"id" = $9');
    expect(exec.calls[0].params).toHaveLength(9);
    expect(exec.calls[0].params[5]).toBe('accepted'); // status
    expect(exec.calls[0].params[8]).toBe('co-1'); // where id
  });

  test('clears deliveryDate when the patch explicitly supplies null', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.update('co-1', { deliveryDate: null }, testDb);
    const sql = exec.calls[0].sql.toLowerCase();
    expect(sql).not.toMatch(/"delivery_date"\s*=\s*coalesce/);
    expect(exec.calls[0].params).toContain(null);
    expect(exec.calls[0].params).toContain('co-1');
  });

  test('keeps deliveryDate when the patch omits it', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.update('co-1', { status: 'sent' }, testDb);
    const sql = exec.calls[0].sql.toLowerCase();
    const setClause = sql.slice(sql.indexOf(' set ') + 5, sql.indexOf(' where '));
    expect(setClause).toMatch(/"delivery_date"\s*=\s*"customer_offers"\."delivery_date"/);
  });

  test('returns null when no row updated', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.update('co-x', { status: 'accepted' }, testDb)).toBeNull();
  });

  test('numericForDb stringifies discount before COALESCE', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.update('co-1', { discount: 12.5 }, testDb);
    // Discount is the 4th COALESCE argument (clientId, clientName, paymentTerms, discount, ...).
    expect(exec.calls[0].params[3]).toBe('12.5');
  });
});

describe('rename', () => {
  test('issues a dedicated UPDATE that sets the id column and returns the mapped offer', async () => {
    exec.enqueue({ rows: [offerRow({ 0: 'co-2' })] });
    const result = await clientOffersRepo.rename('co-1', 'co-2', testDb);
    const sql = exec.calls[0].sql;
    expect(sql).toContain('update "customer_offers"');
    expect(sql).toMatch(/set[^"]*"id"\s*=/i);
    expect(sql).toContain('CURRENT_TIMESTAMP');
    expect(sql).toContain('"id" = $');
    expect(exec.calls[0].params).toContain('co-2'); // new id
    expect(exec.calls[0].params).toContain('co-1'); // where current id
    expect(result?.id).toBe('co-2');
  });

  test('returns null when no row matched currentId', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientOffersRepo.rename('co-x', 'co-y', testDb)).toBeNull();
  });
});

describe('insertItems', () => {
  test('binds 19 fields per row in column order, with current pricing semantics', async () => {
    exec.enqueue({ rows: [itemRow()] });
    await clientOffersRepo.insertItems(
      'co-1',
      [
        {
          id: 'coi-1',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 2,
          unitPrice: 10,
          productCost: 5,
          productMolPercentage: null,
          discount: 0,
          note: null,
          supplierQuoteId: null,
          supplierQuoteItemId: null,
          supplierQuoteSupplierName: null,
          supplierQuoteUnitPrice: null,
          // hours (not unit): duration applies to non-unit lines, so the distinctive 12 below is
          // bound through unchanged — letting this assert the column *order*, not the unit-line
          // duration coercion (covered elsewhere).
          unitType: 'hours',
          durationMonths: 12,
          durationUnit: 'months',
        },
      ],
      testDb,
    );
    expect(exec.calls[0].sql).toContain('insert into "customer_offer_items"');
    // Drizzle emits columns in schema declaration order (createdAt is skipped - has
    // CURRENT_TIMESTAMP default and isn't passed), so unitType lands between note and the
    // supplier_quote_* group, and duration_months / duration_unit trail as the last bound
    // values, followed by the pricing-semantics marker and line position.
    expect(exec.calls[0].params).toEqual([
      'coi-1',
      'co-1',
      'p-1',
      'Widget',
      '2',
      '10',
      '5',
      null,
      '0',
      null,
      'hours',
      null,
      null,
      null,
      null,
      12,
      'months',
      2,
      0,
    ]);
  });

  test('locks and revalidates supplier references before inserting offer items', async () => {
    exec.enqueue({ rows: [['sqi-1', 'sq-1']] });
    exec.enqueue({ rows: [['sq-1']] });
    exec.enqueue({
      rows: [
        ['sqi-1', 'sq-1', 'Vendor', 'p-1', '5', 2, '2999-12-31', null, null, null, null, null],
      ],
    });
    exec.enqueue({ rows: [itemRow()] });

    await clientOffersRepo.insertItems(
      'co-1',
      [
        {
          id: 'coi-1',
          productId: 'p-1',
          productName: 'Widget',
          quantity: 2,
          unitPrice: 10,
          productCost: 5,
          productMolPercentage: null,
          discount: 0,
          note: null,
          supplierQuoteId: 'sq-1',
          supplierQuoteItemId: 'sqi-1',
          supplierQuoteSupplierName: 'Vendor',
          supplierQuoteUnitPrice: 5,
          unitType: 'unit',
          durationMonths: 1,
          durationUnit: 'months',
        },
      ],
      testDb,
    );

    expect(exec.calls[1].sql.toLowerCase()).toContain('for update');
    expect(exec.calls[3].sql.toLowerCase()).toContain('insert into "customer_offer_items"');
  });
});

describe('replaceItems', () => {
  test('issues DELETE then a single multi-row INSERT and preserves order', async () => {
    exec.enqueue({ rows: [] });
    exec.enqueue({
      rows: [itemRow({ 0: 'a' }), itemRow({ 0: 'b' })],
    });
    const items: clientOffersRepo.NewClientOfferItem[] = [
      {
        id: 'a',
        productId: 'p-1',
        productName: 'A',
        quantity: 1,
        unitPrice: 5,
        productCost: 2,
        productMolPercentage: null,
        discount: 0,
        note: null,
        supplierQuoteId: null,
        supplierQuoteItemId: null,
        supplierQuoteSupplierName: null,
        supplierQuoteUnitPrice: null,
        unitType: 'unit',
        durationMonths: 1,
        durationUnit: 'months',
      },
      {
        id: 'b',
        productId: null,
        productName: 'B',
        quantity: 2,
        unitPrice: 6,
        productCost: 3,
        productMolPercentage: null,
        discount: 1,
        note: null,
        supplierQuoteId: null,
        supplierQuoteItemId: null,
        supplierQuoteSupplierName: null,
        supplierQuoteUnitPrice: null,
        unitType: 'hours',
        durationMonths: 6,
        durationUnit: 'months',
      },
    ];
    const result = await clientOffersRepo.replaceItems('co-1', items, testDb);
    expect(exec.calls).toHaveLength(2);
    expect(exec.calls[0].sql).toContain('delete from "customer_offer_items"');
    expect(exec.calls[1].sql).toContain('insert into "customer_offer_items"');
    expect(exec.calls[1].params[0]).toBe('a');
    expect(exec.calls[1].params[18]).toBe(0);
    expect(exec.calls[1].params[19]).toBe('b');
    expect(exec.calls[1].params[37]).toBe(1);
    expect(result.map((i) => i.id)).toEqual(['a', 'b']);
  });

  test('with empty items skips the INSERT', async () => {
    exec.enqueue({ rows: [] });
    const result = await clientOffersRepo.replaceItems('co-1', [], testDb);
    expect(exec.calls).toHaveLength(1);
    expect(exec.calls[0].sql).toContain('delete from');
    expect(result).toEqual([]);
  });
});

describe('findFullForSnapshot', () => {
  test('returns offer + items when offer exists', async () => {
    exec.enqueue({ rows: [offerRow()] });
    exec.enqueue({ rows: [itemRow()] });
    const result = await clientOffersRepo.findFullForSnapshot('co-1', testDb);
    expect(result).not.toBeNull();
    expect(result?.offer.id).toBe('co-1');
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0].id).toBe('coi-1');
  });

  test('returns null when offer is missing', async () => {
    exec.enqueue({ rows: [] });
    exec.enqueue({ rows: [] });
    const result = await clientOffersRepo.findFullForSnapshot('co-x', testDb);
    expect(result).toBeNull();
  });
});

describe('restoreSnapshotOffer', () => {
  test('sets nullable notes directly instead of COALESCE-keeping the old value', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.restoreSnapshotOffer(
      'co-1',
      {
        description: 'Restored offer description',
        clientId: 'c-1',
        clientName: 'Acme',
        paymentTerms: 'net30',
        discount: 5,
        discountType: 'percentage',
        status: 'draft',
        deliveryDate: null,
        expirationDate: '2026-06-01',
        notes: null,
      },
      testDb,
    );
    const sql = exec.calls[0].sql.toLowerCase();
    expect(sql).toContain('update "customer_offers"');
    expect(sql).not.toContain('coalesce');
    expect(sql.slice(sql.indexOf(' set ') + 5, sql.indexOf(' where '))).toContain('"description"');
    expect(exec.calls[0].params).toContain('Restored offer description');
    expect(exec.calls[0].params).toContain(null);
    expect(exec.calls[0].params).toContain('co-1');
  });

  test('leaves description untouched when a legacy snapshot omits it', async () => {
    exec.enqueue({ rows: [offerRow()] });
    await clientOffersRepo.restoreSnapshotOffer(
      'co-1',
      {
        clientId: 'c-1',
        clientName: 'Acme',
        paymentTerms: 'net30',
        discount: 5,
        discountType: 'percentage',
        status: 'draft',
        deliveryDate: null,
        expirationDate: '2026-06-01',
        notes: null,
      },
      testDb,
    );
    const sql = exec.calls[0].sql.toLowerCase();
    const setClause = sql.slice(sql.indexOf(' set ') + 5, sql.indexOf(' where '));
    expect(setClause).not.toContain('"description"');
  });

  test('returns null when no row is restored', async () => {
    exec.enqueue({ rows: [] });
    const result = await clientOffersRepo.restoreSnapshotOffer(
      'co-x',
      {
        clientId: 'c-1',
        clientName: 'Acme',
        paymentTerms: 'net30',
        discount: 5,
        discountType: 'percentage',
        status: 'draft',
        deliveryDate: null,
        expirationDate: '2026-06-01',
        notes: null,
      },
      testDb,
    );
    expect(result).toBeNull();
  });
});

describe('deleteById', () => {
  test('returns true when row deleted', async () => {
    exec.enqueue({ rows: [], rowCount: 1 });
    expect(await clientOffersRepo.deleteById('co-1', testDb)).toBe(true);
  });

  test('returns false when no row matched', async () => {
    exec.enqueue({ rows: [], rowCount: 0 });
    expect(await clientOffersRepo.deleteById('co-x', testDb)).toBe(false);
  });
});

describe('mapOffer (exercised via create return path)', () => {
  const baseInput: clientOffersRepo.NewClientOffer = {
    id: 'co-1',
    linkedQuoteId: 'cq-1',
    clientId: 'c-1',
    clientName: 'Acme',
    paymentTerms: 'net30',
    discount: 5,
    discountType: 'percentage',
    status: 'draft',
    deliveryDate: null,
    expirationDate: '2026-06-01',
    notes: null,
  };

  test('numeric-string discount is parsed to number', async () => {
    exec.enqueue({ rows: [offerRow({ 5: '12.5' })] });
    const result = await clientOffersRepo.create(baseInput, testDb);
    expect(result.discount).toBe(12.5);
  });

  test('unknown discountType falls back to percentage', async () => {
    exec.enqueue({ rows: [offerRow({ 6: 'mystery' })] });
    const result = await clientOffersRepo.create(baseInput, testDb);
    expect(result.discountType).toBe('percentage');
  });

  test('null createdAt/updatedAt fall back to 0', async () => {
    exec.enqueue({ rows: [offerRow({ 11: null, 12: null })] });
    const result = await clientOffersRepo.create(baseInput, testDb);
    expect(result.createdAt).toBe(0);
    expect(result.updatedAt).toBe(0);
  });
});

describe('mapItem (exercised via insertItems return path)', () => {
  const baseItem: clientOffersRepo.NewClientOfferItem = {
    id: 'coi-1',
    productId: 'p-1',
    productName: 'Widget',
    quantity: 2,
    unitPrice: 10,
    productCost: 5,
    productMolPercentage: null,
    discount: 0,
    note: null,
    supplierQuoteId: null,
    supplierQuoteItemId: null,
    supplierQuoteSupplierName: null,
    supplierQuoteUnitPrice: null,
    unitType: 'unit',
    durationMonths: 1,
    durationUnit: 'months',
  };

  test('null productMolPercentage stays null (not coerced to 0)', async () => {
    exec.enqueue({ rows: [itemRow({ 7: null })] });
    const [result] = await clientOffersRepo.insertItems('co-1', [baseItem], testDb);
    expect(result.productMolPercentage).toBeNull();
  });

  test('numeric-string productMolPercentage is parsed to number', async () => {
    exec.enqueue({ rows: [itemRow({ 7: '12.5' })] });
    const [result] = await clientOffersRepo.insertItems('co-1', [baseItem], testDb);
    expect(result.productMolPercentage).toBe(12.5);
  });

  test('null unitType normalizes to default "hours"', async () => {
    exec.enqueue({ rows: [itemRow({ 11: null })] });
    const [result] = await clientOffersRepo.insertItems('co-1', [baseItem], testDb);
    expect(result.unitType).toBe('hours');
  });
});
