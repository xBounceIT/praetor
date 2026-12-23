import { expect, test } from 'bun:test';
import {
  resolveProductCost,
  resolveProductCosts,
  type CostSource,
} from '../../services/clientProductCost.ts';
import { productUnitCost } from '../../utils/cost-unit.ts';

const row: CostSource = {
  id: 'item',
  productId: 'service',
  productCost: 100.01,
  productCostUnit: 'days',
  unitType: 'hours',
};
const catalog = { productCost: 17.61, productCostUnit: 'hours', productMolPercentage: 20 } as const;

test('a time line always starts from the catalog, then uses its retained rate even if the catalog changes', async () => {
  expect(resolveProductCost({ productId: row.productId }, undefined, catalog)).toMatchObject({
    productCost: 17.61,
    productCostUnit: 'hours',
  });
  const incoming = { ...row, productCost: 12.5 };
  const [stored] = await resolveProductCosts([incoming], [row], true);
  expect(stored.productCost).toBe(100.01);
  expect(productUnitCost(stored.productCost, stored)).toBe(12.5);
  expect(resolveProductCost({ ...incoming, unitType: 'days' }, stored, catalog)).toMatchObject({
    productCost: 100.01,
    productCostUnit: 'days',
  });
});

test('manual costs survive ordinary edits but never replace the base or follow a unit change', () => {
  const manual = { ...row, unitCostOverride: 17 };
  expect(resolveProductCost(row, manual)).toMatchObject({
    productCost: 100.01,
    unitCostOverride: 17,
  });
  expect(
    resolveProductCost({ ...row, unitCostOverride: null }, manual).unitCostOverride,
  ).toBeNull();
  expect(resolveProductCost({ ...manual, unitType: 'days' }, manual)).toMatchObject({
    productCost: 100.01,
    unitCostOverride: null,
  });
});

test('historical, supplier and restricted rows never import a live rate or a manual override', async () => {
  const legacy = { id: 'item', productId: 'service', productCost: 91, unitCostOverride: 7 };
  for (const snapshot of [
    resolveProductCost(legacy, legacy, catalog),
    resolveProductCost({ ...legacy, supplierQuoteItemId: 'linked' }, row, catalog),
  ]) {
    expect(snapshot.productCostUnit).toBeUndefined();
    expect(snapshot.unitCostOverride).toBeUndefined();
  }
  const [retained, duplicate] = await resolveProductCosts([legacy, legacy], [row], false);
  expect(retained.productCost).toBe(100.01);
  expect(duplicate.productCost).toBe(91);
  expect(duplicate.productCostUnit).toBeUndefined();
  expect(duplicate.unitCostOverride).toBeUndefined();
});

test('offers retain their original rate after product deletion sets the foreign key to null', async () => {
  const orphan = { ...row, productId: null };
  const [stored] = await resolveProductCosts(
    [{ id: orphan.id, productId: null, productCost: 0, unitType: 'days' as const }],
    [orphan],
    true,
  );
  expect(stored).toMatchObject({ productCost: 100.01, productCostUnit: 'days' });
});

test('re-entering the calculated rate at currency scale keeps automatic pricing', () => {
  expect(
    resolveProductCost({ ...row, unitCostOverride: 12.50125 }, row).unitCostOverride,
  ).toBeNull();
  expect(resolveProductCost({ ...row, unitCostOverride: 1.235 }, row).unitCostOverride).toBe(1.24);
});

test('a saved 0.15.0 day line with its old hourly price recovers on switching, never on read', () => {
  const stored = {
    ...row,
    productCostUnit: 'hours' as const,
    unitType: 'days' as const,
    productCost: 25.13,
    unitPrice: 33.50666666666667,
  };
  expect(resolveProductCost(stored, stored).saleBasis).toBeUndefined();
  const hourly = { ...stored, unitType: 'hours' as const };
  const corrected = { ...hourly, ...resolveProductCost(hourly, stored) };
  expect(corrected).toMatchObject({
    saleBasis: { kind: 'mol', value: 25 },
    unitPrice: stored.unitPrice,
  });
  expect(resolveProductCost(stored, corrected)).toMatchObject({ unitPrice: 268.05333333333334 });
});

test('a new negotiated rate supersedes the retained MOL, even if below cost', () => {
  const daily = {
    ...row,
    unitType: 'days' as const,
    unitPrice: 125.0125,
    saleBasis: { kind: 'mol' as const, value: 20 },
  };
  const edit = { ...daily, unitType: 'hours' as const, unitPrice: 8.11 };
  const stored = { ...edit, ...resolveProductCost(edit, daily) };
  expect(stored.saleBasis).toEqual({ kind: 'price', value: 64.88 });
  expect(resolveProductCost({ ...stored, unitType: 'days' }, stored)).toMatchObject({
    unitPrice: 64.88,
  });
});

test('legacy v1 uses the stored hourly contract, while v2 never borrows a unit from the live catalog', () => {
  const legacy = {
    id: 'old',
    productId: 'service',
    unitType: 'hours' as const,
    productCost: 40,
    unitPrice: 50,
    pricingSemanticsVersion: 1,
  };
  const day = { ...legacy, unitType: 'days' as const };
  const switched = { ...day, ...resolveProductCost(day, legacy, catalog) };
  expect(switched).toMatchObject({ unitPrice: 400, saleBasis: { kind: 'price', value: 50 } });
  expect(resolveProductCost({ ...switched, unitType: 'hours' }, switched)).toMatchObject({
    unitPrice: 50,
  });
  expect(
    resolveProductCost(day, { ...legacy, pricingSemanticsVersion: 2 }, catalog),
  ).not.toHaveProperty('unitPrice');
});

test('rejects converted rates outside the document range before writing', () => {
  const high = {
    ...row,
    unitPrice: 2_000_000_000_000,
    saleBasis: { kind: 'price' as const, value: 16_000_000_000_000 },
  };
  expect(() => resolveProductCost({ ...high, unitType: 'days' }, high)).toThrow('supported range');
});

test('new API lines use the catalog target only for an exact match without an explicit basis', () => {
  const product = { productCost: 8.04, productCostUnit: 'days', productMolPercentage: 99 } as const;
  const daily = {
    productId: 'service',
    productCost: 8.04,
    unitPrice: 804,
    unitType: 'days' as const,
  };
  const automatic = { ...daily, ...resolveProductCost(daily, undefined, product) };
  expect(automatic.saleBasis).toEqual({ kind: 'mol', value: 99 });
  expect(resolveProductCost({ ...daily, unitType: 'hours' }, automatic)).toMatchObject({
    unitPrice: 101,
  });
  const price = { kind: 'price', value: 804 } as const;
  expect(resolveProductCost({ ...daily, saleBasis: price }, undefined, product).saleBasis).toEqual(
    price,
  );
  expect(resolveProductCost({ ...daily, unitPrice: 803 }, undefined, product).saleBasis).toEqual({
    kind: 'price',
    value: 803,
  });
});
