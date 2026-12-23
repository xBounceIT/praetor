import { describe, expect, test } from 'bun:test';
import {
  calculateClientLineMol,
  withCalculatedClientLineMol,
} from '../../utils/client-line-pricing.ts';

const productLine = (overrides = {}) => ({
  unitPrice: 100,
  productCost: 60,
  productMolPercentage: null,
  supplierQuoteItemId: null,
  supplierQuoteUnitPrice: null,
  unitType: 'hours' as const,
  ...overrides,
});

describe('calculateClientLineMol', () => {
  test('derives MOL from product cost and sale price', () => {
    expect(calculateClientLineMol(productLine())).toBe(40);
  });

  test('does not convert a product cost for a day-labelled line', () => {
    expect(
      calculateClientLineMol(productLine({ unitPrice: 100, productCost: 10, unitType: 'days' })),
    ).toBe(90);
  });

  test('preserves the historical day x8 cost only for legacy product lines', () => {
    expect(
      calculateClientLineMol(
        productLine({
          unitPrice: 100,
          productCost: 10,
          unitType: 'days',
          pricingSemanticsVersion: 1,
        }),
      ),
    ).toBe(20);
  });

  test('uses the supplier quote cost as already expressed in the line unit', () => {
    expect(
      calculateClientLineMol(
        productLine({
          unitPrice: 100,
          productCost: 10,
          supplierQuoteItemId: 'sqi-1',
          supplierQuoteUnitPrice: 75,
          unitType: 'days',
        }),
      ),
    ).toBe(25);
  });

  test('returns a negative MOL for a below-cost sale', () => {
    expect(calculateClientLineMol(productLine({ unitPrice: 50, productCost: 60 }))).toBe(-20);
  });

  test('returns null when a positive cost has no sale price', () => {
    expect(calculateClientLineMol(productLine({ unitPrice: 0 }))).toBeNull();
  });

  test('returns null for an invalid negative cost', () => {
    expect(calculateClientLineMol(productLine({ productCost: -10 }))).toBeNull();
  });
});

describe('withCalculatedClientLineMol', () => {
  test('replaces a stale submitted MOL and preserves the sale price', () => {
    const line = withCalculatedClientLineMol(
      productLine({ unitPrice: 80, productCost: 60, productMolPercentage: 5 }),
    );
    expect(line.unitPrice).toBe(80);
    expect(line.productMolPercentage).toBe(25);
  });
});

test.each([
  [100.01, 12.5],
  [100.04, 12.51],
  [100.05, 12.51],
  [8.04, 1.01],
])('bases MOL on the rounded hourly cost for a daily rate of %d', (productCost, unitPrice) => {
  const item = productLine({ productCost, productCostUnit: 'days', unitType: 'hours', unitPrice });
  expect(calculateClientLineMol(item)).toBe(0);
});

test('uses the original catalog unit only for time-based product lines', () => {
  const hour = productLine({ productCost: 10, productCostUnit: 'hours', unitType: 'days' });
  expect(calculateClientLineMol(hour)).toBe(20);
  expect(calculateClientLineMol({ ...hour, unitType: 'unit' })).toBe(90);
  expect(
    calculateClientLineMol({ ...hour, supplierQuoteItemId: 's', supplierQuoteUnitPrice: 55 }),
  ).toBe(45);
  expect(
    calculateClientLineMol(
      productLine({ productCost: 100.01, productCostUnit: 'days', unitType: 'hours' }),
    ),
  ).toBe(87.5);
});

test('keeps target MOL when a daily rate rounds to zero hourly', () => {
  const tiny = productLine({
    productCost: 0.03,
    productCostUnit: 'days',
    unitType: 'hours',
    unitPrice: 0,
    saleBasis: { kind: 'mol', value: 25 },
  });
  expect(calculateClientLineMol(tiny)).toBe(25);
});
