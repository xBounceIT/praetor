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
