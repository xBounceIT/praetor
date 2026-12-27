import { expect, test } from 'bun:test';
import { computeInvoiceTotals } from '../../server/utils/invoice-math';
import type { Product, ProductPackage } from '../../types';
import { calculatePricingTotals, getItemPricingContext, roundCurrency } from '../../utils/numbers';
import { makeUnitTypeUpdater } from '../../utils/pricingHandlers';
import {
  customerRows,
  duplicatePackageGroups,
  expandPackage,
  togglePackage,
  packageSummary,
  packageRemovalPatch,
} from '../../utils/productPackages';
const products = new Map(
  ['a', 'b'].map((id): [string, Product] => [
    id,
    {
      id,
      name: 'Product ' + id,
      productCode: id,
      type: 'item',
      costo: 1.99,
      molPercentage: 50,
      costUnit: 'unit',
    },
  ]),
);
const entry: ProductPackage = {
  id: 'p',
  name: 'Group',
  packageCode: 'PACK-INT_1',
  notes: 'Catalog only',
  items: [{ productId: 'b' }, { productId: 'a' }],
};
function expanded() {
  const result = expandPackage(entry, products, 2);
  if (!result) throw new Error('Package missing');
  return result;
}
test('keeps a native cost and unit for each time-based package component', () => {
  const components = new Map(products);
  const hourly = products.get('a');
  const daily = products.get('b');
  if (!hourly || !daily) throw new Error('Missing fixture');
  components.set('a', { ...hourly, costUnit: 'hours', costo: 25.13 });
  components.set('b', { ...daily, costUnit: 'days', costo: 100.01 });
  const rows = expandPackage(entry, components, 2);
  if (!rows) throw new Error('Package missing');
  expect(rows[0]).toMatchObject({ unitType: 'days', productCostUnit: 'days', productCost: 100.01 });
  expect(rows[1]).toMatchObject({
    unitType: 'hours',
    productCostUnit: 'hours',
    productCost: 25.13,
  });
  expect(
    calculatePricingTotals(
      [
        { ...rows[0], unitType: 'hours', quantity: 8 },
        { ...rows[1], unitType: 'days' },
      ],
      0,
    ).totalCost,
  ).toBe(301.04);
});
test('insertion resolves all components or none, preserves product order and assigns independent instances', () => {
  const first = expanded();
  const second = expanded();
  expect(first.map((item) => item.productId)).toEqual(['b', 'a']);
  expect(first.map((item) => item.quantity)).toEqual([1, 1]);
  expect(first[0]).toMatchObject({
    unitPrice: 3.98,
    quantity: 1,
    productCost: 1.99,
    packageGroup: { name: 'Group', collapsed: false },
  });
  expect(JSON.stringify(first)).not.toContain(entry.notes);
  expect(JSON.stringify(first)).not.toContain(entry.packageCode);
  expect(first[0].packageGroup).toEqual(first[1].packageGroup);
  expect(second[0].packageGroup).not.toEqual(first[0].packageGroup);
  const disabled = new Map(products);
  const product = products.get('a');
  if (!product) throw new Error('Missing fixture');
  disabled.set('a', { ...product, isDisabled: true });
  expect(expandPackage(entry, disabled)).toBeNull();
  disabled.delete('a');
  expect(expandPackage(entry, disabled)).toBeNull();
  const items = togglePackage(
    [first[0], ...second, first[1]],
    first[0].packageGroup.instanceId,
    true,
  );
  expect(customerRows(items).rows.map((row) => row.name)).toEqual([
    'Group',
    'Product b',
    'Product a',
  ]);
  expect(packageSummary(items.slice(1)).get(first[0].packageGroup.instanceId)?.count).toBe(1);
  const duplicate = duplicatePackageGroups(items);
  expect(duplicate[0].packageGroup).toEqual(duplicate[3].packageGroup);
  expect(duplicate[0].packageGroup).not.toEqual(items[0].packageGroup);
  expect(customerRows(duplicate)).toEqual(customerRows(items));
});
test('grouping never reprices, rounds only at the boundary, and exposes no internal costs', () => {
  const items = expanded().map((line, i) => ({
    ...line,
    discount: 12.34,
    unitPrice: i ? 12.33 : 8.13,
    durationMonths: 24,
    durationUnit: 'years' as const,
    taxRate: i ? 22 : 10,
    note: 'internal',
    supplierQuoteSupplierName: 'secret',
  }));
  const grouped = togglePackage(items, items[0].packageGroup.instanceId, true);
  for (const type of ['percentage', 'currency'] as const)
    expect(calculatePricingTotals(grouped, 5, type)).toEqual(
      calculatePricingTotals(items, 5, type),
    );
  const invoice = computeInvoiceTotals(items);
  expect(computeInvoiceTotals(grouped)).toEqual(invoice);
  expect(customerRows(grouped).taxTotal).toBe(invoice.taxTotal);
  expect(customerRows(grouped).taxes.map((t) => t.rate)).toEqual([10, 22]);
  expect(customerRows(grouped).rows).toEqual([
    { id: items[0].id, name: 'Group', amount: invoice.subtotal, isPackage: true, quantity: 1 },
  ]);
  expect(JSON.stringify(customerRows(items))).not.toMatch(
    /internal|secret|productCost|supplier|molPercentage/i,
  );
  expect(customerRows(togglePackage(grouped, items[0].packageGroup.instanceId, false))).toEqual(
    customerRows(items),
  );
});

test('package insertion retains catalog precision when document quantity and duration change', () => {
  const inputs = new Map(
    Array.from(products, ([id, product]) => [
      id,
      {
        ...product,
        costo: id === 'a' ? 800 : 600,
        molPercentage: id === 'a' ? 35 : 45,
      },
    ]),
  );
  const items = expandPackage(entry, inputs, 2);
  if (!items) throw new Error('Missing fixture');
  items[0].quantity = 3;
  items[0].durationMonths = 4;
  expect(customerRows(items).rows[0].amount).toBe(13090.91);
  const grouped = togglePackage(items, items[0].packageGroup.instanceId, true);
  expect(customerRows(grouped).rows[0].amount).toBe(14321.68);
  expect(calculatePricingTotals(items, 5)).toMatchObject({ subtotal: 14321.68, total: 13605.59 });
});

test('only the last removed member of a known instance acknowledges group removal', () => {
  const a = expanded();
  const b = expanded();
  const original = [...a, ...b];
  expect(packageRemovalPatch([], original)).toEqual({});
  expect(packageRemovalPatch(original, [a[1], b[1]])).toEqual({});
  expect(packageRemovalPatch(original, [...b, ...expanded()])).toEqual({
    removedPackageGroupIds: [a[0].packageGroup.instanceId],
  });
});

test('insertion and duplication keep UUIDs on browsers without randomUUID', () => {
  const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
  try {
    const lines = expanded();
    const copy = duplicatePackageGroups(lines);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(lines[0].packageGroup.instanceId).toMatch(uuid);
    expect(copy[0].packageGroup.instanceId).toMatch(uuid);
    expect(copy[0].packageGroup.instanceId).not.toBe(lines[0].packageGroup.instanceId);
    expect(copy[1].packageGroup.instanceId).toBe(copy[0].packageGroup.instanceId);
  } finally {
    if (original) Object.defineProperty(crypto, 'randomUUID', original);
    else Reflect.deleteProperty(crypto, 'randomUUID');
  }
});

test('two monitoring components reprice independently, including package, VAT and document totals', () => {
  const components = new Map(products);
  const a = products.get('a');
  const b = products.get('b');
  if (!a || !b) throw new Error('Missing fixture');
  components.set('b', { ...b, costUnit: 'hours', costo: 25.13, molPercentage: 25 });
  components.set('a', { ...a, costUnit: 'days', costo: 100.04, molPercentage: 20 });
  const lines = expandPackage(entry, components, 2);
  if (!lines) throw new Error('Package missing');
  const initial = lines.map((l, i) => ({
    ...l,
    quantity: 2,
    durationMonths: 3,
    discount: 10,
    taxRate: i ? 10 : 22,
  }));
  let state = { items: initial };
  const change = (i: number, unit: 'hours' | 'days') => {
    state = structuredClone(makeUnitTypeUpdater<typeof state>(i, unit)(state));
  };
  const economics = () =>
    state.items.map((item) => {
      const line = getItemPricingContext(item);
      return [
        line.unitCost,
        item.unitPrice,
        line.molPercentage,
        line.lineCost,
        line.netRevenue,
        line.lineMargin,
        line.lineDiscount,
      ].map(roundCurrency);
    });
  const original = economics();
  expect(original).toEqual([
    [25.13, 33.51, 25, 150.78, 180.94, 30.16, 20.1],
    [100.04, 125.05, 20, 600.24, 675.27, 75.03, 75.03],
  ]);
  for (let n = 0; n < 3; n++) {
    change(0, 'days');
    expect(economics()).toEqual([
      [201.04, 268.05, 25, 1206.24, 1447.49, 241.25, 160.83],
      original[1],
    ]);
    expect(calculatePricingTotals(state.items, 0)).toMatchObject({
      total: 2122.76,
      totalCost: 1806.48,
      margin: 316.28,
    });
    const detailed = customerRows(state.items);
    const collapsed = customerRows(
      togglePackage(state.items, initial[0].packageGroup.instanceId, true),
    );
    expect(detailed.rows.map((row) => row.amount)).toEqual([1447.49, 675.27]);
    expect(collapsed.rows.map((row) => row.amount)).toEqual([2122.76]);
    expect(collapsed.taxTotal).toBe(385.97);
    expect(collapsed.taxes).toEqual(detailed.taxes);
    change(0, 'hours');
    expect(economics()).toEqual(original);
    change(1, 'hours');
    expect(economics()).toEqual([original[0], [12.51, 15.64, 20, 75.06, 84.44, 9.38, 9.38]]);
    change(1, 'days');
    expect(economics()).toEqual(original);
  }
});

test('customer rounding reconciles displayed cents without changing negotiated lines', () => {
  const group = { instanceId: 'bundle', name: 'Bundle', collapsed: false };
  const lines = ['a', 'b', 'c'].map((id, i) => ({
    id,
    quantity: 1,
    durationMonths: 1,
    unitPrice: 100.05,
    discount: 10,
    packageGroup: i < 2 ? group : null,
  }));
  const original = structuredClone(lines);
  const detailed = customerRows(lines);
  expect(detailed.rows.map((row) => row.amount)).toEqual([90.05, 90.05, 90.05]);
  expect(detailed).toMatchObject({ rounding: -0.01, total: 270.14 });
  const grouped = customerRows(togglePackage(lines, group.instanceId, true));
  expect(grouped.rows.map((row) => row.amount)).toEqual([180.09, 90.05]);
  expect(grouped).toMatchObject({ rounding: 0, total: 270.14 });
  expect(customerRows(lines, 1, 'currency')).toMatchObject({ rounding: -0.01, total: 269.14 });
  expect(lines).toEqual(original);
});

test('rounding includes displayed document discounts and VAT by rate', () => {
  expect(customerRows([{ id: 'a', quantity: 1, unitPrice: 2.05 }], 10)).toMatchObject({
    total: 1.85,
    discountAmount: 0.21,
    rounding: 0.01,
  });
  const lines = [
    { id: 'a', quantity: 1, unitPrice: 0.04, taxRate: 10 },
    { id: 'b', quantity: 1, unitPrice: 0.02, taxRate: 22 },
  ];
  expect(customerRows(lines)).toMatchObject({ taxTotal: 0.01, total: 0.07, rounding: 0.01 });
  expect(
    customerRows([{ id: 'custom', quantity: 6, unitPrice: 7000 / 5.4, discount: 10 }]),
  ).toMatchObject({ total: 7000, rounding: 0 });
});

test('customer print and CSV rows use the invoice VAT tie and any saved legacy total', () => {
  const items = [{ id: 'tie', quantity: 1, unitPrice: 0.35, taxRate: 90 }];
  expect(customerRows(items)).toMatchObject({
    taxes: [{ rate: 90, base: 0.35, tax: 0.32 }],
    total: 0.67,
    rounding: 0,
  });
  expect(customerRows(items, 0, undefined, { taxTotal: 0.31, total: 0.66 })).toMatchObject({
    taxes: [{ rate: 90, base: 0.35, tax: 0.31 }],
    total: 0.66,
    rounding: 0,
  });
});

test('a collapsed package keeps its net amount when discounted lines move', () => {
  const packageGroup = { instanceId: 'bundle', name: 'Bundle', collapsed: true };
  const lines = [50, 19.9, 19.95].map((unitPrice, i) => ({
    id: String(i),
    quantity: 1,
    unitPrice,
    discount: i === 2 ? 10 : 0,
    packageGroup,
  }));
  for (const order of [lines, [lines[0], lines[2], lines[1]]]) {
    expect(customerRows(order)).toMatchObject({
      rows: [{ amount: 87.86 }],
      total: 87.86,
      rounding: 0,
    });
  }
});
