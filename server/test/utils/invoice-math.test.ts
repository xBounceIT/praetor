import { describe, expect, test } from 'bun:test';
import {
  computeInvoiceTotals,
  getSupplierInvoiceTotal,
  roundCurrency,
} from '../../utils/invoice-math.ts';

describe('computeInvoiceTotals', () => {
  test('empty items → zero subtotal, taxTotal, and total', () => {
    expect(computeInvoiceTotals([])).toEqual({ subtotal: 0, taxTotal: 0, total: 0 });
  });

  test('single item with no discount and no tax', () => {
    expect(computeInvoiceTotals([{ quantity: 2, unitPrice: 50, discount: 0 }])).toEqual({
      subtotal: 100,
      taxTotal: 0,
      total: 100,
    });
  });

  test('single item with 10% discount and no tax', () => {
    expect(computeInvoiceTotals([{ quantity: 2, unitPrice: 50, discount: 10 }])).toEqual({
      subtotal: 90,
      taxTotal: 0,
      total: 90,
    });
  });

  test('multiple items sum correctly with no tax', () => {
    expect(
      computeInvoiceTotals([
        { quantity: 2, unitPrice: 50, discount: 0 }, // 100
        { quantity: 3, unitPrice: 20, discount: 0 }, // 60
        { quantity: 1, unitPrice: 40, discount: 25 }, // 30
      ]),
    ).toEqual({ subtotal: 190, taxTotal: 0, total: 190 });
  });

  test('preserves a cent-exact taxable amount at the half-cent VAT boundary', () => {
    const item = {
      quantity: 8.75,
      discount: 17.25,
      taxRate: 22,
      unitPrice: 0.75 / (8.75 * (1 - 17.25 / 100)),
    };
    expect(computeInvoiceTotals([item])).toEqual({ subtotal: 0.75, taxTotal: 0.17, total: 0.92 });
  });

  test('100% discount yields 0 line including tax', () => {
    expect(
      computeInvoiceTotals([{ quantity: 5, unitPrice: 100, discount: 100, taxRate: 22 }]),
    ).toEqual({
      subtotal: 0,
      taxTotal: 0,
      total: 0,
    });
  });

  test('caps invalid line discounts at 100 percent', () => {
    expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 100, discount: 120 }])).toEqual({
      subtotal: 0,
      taxTotal: 0,
      total: 0,
    });
  });

  test('rounds to 2 decimals (subtotal)', () => {
    // 0.1 * 0.2 = 0.020000000000000004 in JS floats; rounding pins it to 0.02
    expect(computeInvoiceTotals([{ quantity: 0.1, unitPrice: 0.2, discount: 0 }])).toEqual({
      subtotal: 0.02,
      taxTotal: 0,
      total: 0.02,
    });
  });

  test('rounds halves up', () => {
    // 1 * 0.005 = 0.005 → rounds to 0.01
    expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 0.005, discount: 0 }])).toEqual({
      subtotal: 0.01,
      taxTotal: 0,
      total: 0.01,
    });
  });

  test('rounds floating-point half-cent boundaries up', () => {
    expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 1.005, discount: 0 }])).toEqual({
      subtotal: 1.01,
      taxTotal: 0,
      total: 1.01,
    });
    expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 1.015, discount: 0 }])).toEqual({
      subtotal: 1.02,
      taxTotal: 0,
      total: 1.02,
    });
  });

  test('matches frontend formula: quantity * unitPrice * (1 - discount/100)', () => {
    // 7 * 13.50 * 0.85 = 80.325 → rounded to 80.33
    expect(computeInvoiceTotals([{ quantity: 7, unitPrice: 13.5, discount: 15 }])).toEqual({
      subtotal: 80.33,
      taxTotal: 0,
      total: 80.33,
    });
  });

  test('preserves historical unit rounding only for migrated supplier lines', () => {
    const item = { quantity: 150, unitPrice: 37.75, discount: 15 };

    expect(computeInvoiceTotals([{ ...item, legacyDiscountRounding: true }]).subtotal).toBe(4813.5);
    expect(computeInvoiceTotals([{ ...item, legacyDiscountRounding: false }]).subtotal).toBe(
      4813.13,
    );
  });

  test('Italian standard 22% VAT', () => {
    // taxable 100 * 22% = 22 tax, total 122
    expect(
      computeInvoiceTotals([{ quantity: 2, unitPrice: 50, discount: 0, taxRate: 22 }]),
    ).toEqual({ subtotal: 100, taxTotal: 22, total: 122 });
  });

  test('reduced Italian rates (10%, 5%, 4%) and 0% exempt mix', () => {
    expect(
      computeInvoiceTotals([
        { quantity: 1, unitPrice: 100, discount: 0, taxRate: 22 }, // 100 + 22
        { quantity: 1, unitPrice: 200, discount: 0, taxRate: 10 }, // 200 + 20
        { quantity: 1, unitPrice: 50, discount: 0, taxRate: 4 }, // 50 + 2
        { quantity: 1, unitPrice: 30, discount: 0, taxRate: 0 }, // 30 + 0 (exempt)
      ]),
    ).toEqual({ subtotal: 380, taxTotal: 44, total: 424 });
  });

  test('decimal tax rate (4.5%) still rounds cleanly', () => {
    // 100 * 4.5% = 4.5 → rounded to 4.50
    expect(
      computeInvoiceTotals([{ quantity: 2, unitPrice: 50, discount: 0, taxRate: 4.5 }]),
    ).toEqual({ subtotal: 100, taxTotal: 4.5, total: 104.5 });
  });

  test('tax applies on top of discount (taxable = qty*price*(1-discount/100))', () => {
    // 10 * 100 * 0.9 = 900 taxable; 22% = 198 tax; total 1098
    expect(
      computeInvoiceTotals([{ quantity: 10, unitPrice: 100, discount: 10, taxRate: 22 }]),
    ).toEqual({ subtotal: 900, taxTotal: 198, total: 1098 });
  });

  test('taxRate undefined defaults to 0 (legacy / pre-feature data)', () => {
    expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 99.99, discount: 0 }])).toEqual({
      subtotal: 99.99,
      taxTotal: 0,
      total: 99.99,
    });
  });

  test('missing quantity, unit price, or discount defaults to 0 instead of NaN', () => {
    expect(
      computeInvoiceTotals([
        { quantity: 2, unitPrice: 50 },
        { unitPrice: 50, discount: 0 },
        { quantity: 2, discount: 0 },
      ]),
    ).toEqual({
      subtotal: 100,
      taxTotal: 0,
      total: 100,
    });
  });

  test('total equals subtotal + taxTotal exactly (rounding consistency)', () => {
    const result = computeInvoiceTotals([
      { quantity: 3, unitPrice: 33.33, discount: 0, taxRate: 22 },
    ]);
    expect(result.total).toBe(roundCurrency(result.subtotal + result.taxTotal));
  });

  test('a displayed month duration multiplies the taxable amount and tax (issue #757)', () => {
    // taxable = 2 × 50 × 12 = 1200; 22% VAT = 264; total 1464
    expect(
      computeInvoiceTotals([
        { quantity: 2, unitPrice: 50, discount: 0, taxRate: 22, durationMonths: 12 },
      ]),
    ).toEqual({ subtotal: 1200, taxTotal: 264, total: 1464 });
  });

  test('a years duration multiplies by the displayed year value', () => {
    // 12 canonical months display as 1 year: taxable = 2 × 50 × 1 = 100.
    expect(
      computeInvoiceTotals([
        {
          quantity: 2,
          unitPrice: 50,
          discount: 0,
          taxRate: 22,
          durationMonths: 12,
          durationUnit: 'years',
        },
      ]),
    ).toEqual({ subtotal: 100, taxTotal: 22, total: 122 });
  });

  test('durationMonths applies after the line discount', () => {
    // taxable = 10 × 100 × 0.9 × 3 = 2700
    expect(
      computeInvoiceTotals([{ quantity: 10, unitPrice: 100, discount: 10, durationMonths: 3 }]),
    ).toEqual({ subtotal: 2700, taxTotal: 0, total: 2700 });
  });

  test('absent / zero / negative durationMonths falls back to 1 (unchanged totals)', () => {
    const baseline = computeInvoiceTotals([{ quantity: 2, unitPrice: 50, discount: 0 }]);
    expect(computeInvoiceTotals([{ quantity: 2, unitPrice: 50, durationMonths: 1 }])).toEqual(
      baseline,
    );
    expect(computeInvoiceTotals([{ quantity: 2, unitPrice: 50, durationMonths: 0 }])).toEqual(
      baseline,
    );
    expect(computeInvoiceTotals([{ quantity: 2, unitPrice: 50, durationMonths: -4 }])).toEqual(
      baseline,
    );
  });

  test("durationUnit 'na' never multiplies, even with a stored durationMonths (issue #775)", () => {
    // 'N/A' lines ignore duration: taxable = 2 × 50 = 100 (not ×12), 22% VAT = 22, total 122.
    expect(
      computeInvoiceTotals([
        {
          quantity: 2,
          unitPrice: 50,
          discount: 0,
          taxRate: 22,
          durationMonths: 12,
          durationUnit: 'na',
        },
      ]),
    ).toEqual({ subtotal: 100, taxTotal: 22, total: 122 });
  });

  test('preserves the historical year total for legacy invoice rows', () => {
    expect(
      computeInvoiceTotals([
        {
          quantity: 2,
          unitPrice: 50,
          taxRate: 22,
          durationMonths: 12,
          durationUnit: 'years',
          pricingSemanticsVersion: 1,
        },
      ]),
    ).toEqual({ subtotal: 1200, taxTotal: 264, total: 1464 });
  });
});

describe('roundCurrency', () => {
  test('rounds to 2 decimals', () => {
    expect(roundCurrency(0.1 + 0.2)).toBe(0.3);
  });

  test('rounds halves up', () => {
    expect(roundCurrency(0.005)).toBe(0.01);
  });

  test('rounds floating-point half-cent boundaries up', () => {
    expect(roundCurrency(1.005)).toBe(1.01);
    expect(roundCurrency(1.015)).toBe(1.02);
    expect(roundCurrency(10.075)).toBe(10.08);
  });

  test('does not return negative zero for sub-cent negative values', () => {
    expect(Object.is(roundCurrency(-0.001), -0)).toBe(false);
    expect(roundCurrency(-0.001)).toBe(0);
  });
});

test('VAT and discount ties round once at document level, independently of order', () => {
  const taxed = { quantity: 1, unitPrice: 0.35, taxRate: 90 };
  expect(computeInvoiceTotals([taxed])).toEqual({ subtotal: 0.35, taxTotal: 0.32, total: 0.67 });
  const lines = [0.1, 0.7, 0.005].map((unitPrice) => ({ quantity: 1, unitPrice }));
  for (const items of [lines, [...lines].reverse()]) {
    expect(computeInvoiceTotals(items).subtotal).toBe(0.81);
  }
  expect(computeInvoiceTotals([{ quantity: 1, unitPrice: 0.7, discount: 55 }]).subtotal).toBe(0.32);
});

test('supplier invoice keeps the order discount and preserves an unchanged historical half-cent', () => {
  const line = { quantity: 1, unitPrice: 2.05, legacyDiscountRounding: false };
  const stored = { items: [line], total: 1.84 };
  expect(getSupplierInvoiceTotal([line], 10, 'percentage')).toBe(1.85);
  expect(getSupplierInvoiceTotal([line], 10, 'percentage', stored)).toBe(1.84);
  expect(getSupplierInvoiceTotal([{ ...line, quantity: 2 }], 10, 'percentage', stored)).toBe(3.69);
  expect(getSupplierInvoiceTotal([line], 2.05, 'currency')).toBe(0);
  expect(getSupplierInvoiceTotal([line], 10, 'percentage', { items: [line], total: 0 })).toBe(1.85);
});

for (const [unitPrice, discount, orderDiscount, type, historical, expected] of [
  [19.95, 10, 5, 'currency', 12.95, 12.96],
  [15.5, 5, 40, 'percentage', 8.83, 8.84],
  // Only the writer with precise lines and a floating-point document discount produced 15.95.
  [39.95, 10, 20, 'currency', 15.95, 15.96],
] as const) {
  test(`supplier invoice applies the ${type} discount to the unrounded net of ${unitPrice}`, () => {
    const items = [{ quantity: 1, unitPrice, discount, legacyDiscountRounding: false }];
    const stored = { items, total: historical };
    expect(getSupplierInvoiceTotal(items, orderDiscount, type)).toBe(expected);
    expect(getSupplierInvoiceTotal(items, orderDiscount, type, stored)).toBe(stored.total);
  });
}
