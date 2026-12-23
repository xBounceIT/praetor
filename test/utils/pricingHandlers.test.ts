import { describe, expect, test } from 'bun:test';
import {
  calcProductSalePrice,
  calculatePricingTotals,
  getItemPricingContext,
  type PricingItem,
  roundCurrency,
} from '../../utils/numbers';
import {
  makeCostUpdater,
  makeUnitTypeUpdater,
  makeMolUpdater,
  makeRevenueUpdater,
  makeUnitPriceUpdater,
} from '../../utils/pricingHandlers';

type FormState = { items?: PricingItem[]; otherField?: string };

const baseItem = (overrides: Partial<PricingItem> = {}): PricingItem => ({
  unitPrice: 100,
  quantity: 1,
  productCost: 50,
  productMolPercentage: 0,
  unitType: 'hours',
  ...overrides,
});

type CatalogState = { items: PricingItem[] };
describe('catalog cost conversions', () => {
  const change = (unit: 'hours' | 'days' | 'unit') => makeUnitTypeUpdater<CatalogState>(0, unit);
  test('converts the exact negotiated rate, restoring custom revenue and duration', () => {
    let state: CatalogState = {
      items: [
        baseItem({
          quantity: 6,
          productCost: 25.13,
          productCostUnit: 'hours',
          durationMonths: 12,
          durationUnit: 'years',
        }),
      ],
    };
    state = makeRevenueUpdater<CatalogState>(0, '7000')(state);
    for (let i = 0; i < 4; i++) {
      state = structuredClone(change('days')(state));
      expect(getItemPricingContext(state.items[0])).toMatchObject({
        unitCost: 201.04,
        netRevenue: 56000,
        molPercentage: 97.85,
        durationMultiplier: 1,
      });
      state = structuredClone(change('hours')(state));
      expect(getItemPricingContext(state.items[0])).toMatchObject({
        unitCost: 25.13,
        netRevenue: 7000,
        molPercentage: 97.85,
      });
      expect(state.items[0]).toMatchObject({
        productCost: 25.13,
        productCostUnit: 'hours',
        unitPrice: 7000 / 6,
      });
    }
  });

  test('keeps target MOL on rounded costs, but never reconstructs negotiated prices from rounded MOL', () => {
    let state: CatalogState = {
      items: [
        baseItem({
          unitType: 'days',
          productCostUnit: 'days',
          productCost: 8.04,
          quantity: 6,
          discount: 10,
        }),
      ],
    };
    state = makeMolUpdater<CatalogState>(0, '99')(state);
    expect(state.items[0].unitPrice).toBe(804);
    state = change('hours')(state);
    expect(state.items[0].unitPrice).toBe(101);
    expect(getItemPricingContext(state.items[0])).toMatchObject({
      unitCost: 1.01,
      molPercentage: 99,
    });
    expect(roundCurrency(getItemPricingContext(state.items[0]).netRevenue)).toBe(545.4);
    state = makeUnitPriceUpdater<CatalogState>(0, '0,75')(state);
    state = change('days')(state);
    expect(state.items[0].unitPrice).toBe(6);
    expect(getItemPricingContext(state.items[0]).lineMargin).toBeLessThan(0);
    expect(change('hours')(state).items[0].unitPrice).toBe(0.75);
  });

  test('uses the original implied hourly rate only on historical version 1 rows', () => {
    const item = baseItem({
      pricingSemanticsVersion: 1,
      productCost: 40,
      unitPrice: 50,
      productMolPercentage: 20,
    });
    const day = change('days')({ items: [item] });
    expect(day.items[0].unitPrice).toBe(400);
    expect(getItemPricingContext(day.items[0])).toMatchObject({
      unitCost: 320,
      molPercentage: 20,
      lineMargin: 80,
    });
    expect(change('hours')(day).items[0].unitPrice).toBe(50);
    expect(
      change('days')({ items: [{ ...item, pricingSemanticsVersion: 2 }] }).items[0].unitPrice,
    ).toBe(50);
  });

  test('uses the rounded hourly cost before quantity, discarding manual costs on the next unit change', () => {
    let state: CatalogState = {
      items: [
        baseItem({ unitType: 'days', quantity: 8, productCost: 100.01, productCostUnit: 'days' }),
      ],
    };
    for (let i = 0; i < 4; i++) {
      state = structuredClone(change('hours')(state));
      expect(getItemPricingContext(state.items[0])).toMatchObject({
        unitCost: 12.5,
        lineCost: 100,
      });
      state = makeCostUpdater<CatalogState>(0, '17')(state);
      expect(getItemPricingContext(state.items[0]).unitCost).toBe(17);
      state = makeCostUpdater<CatalogState>(0, '12,50125')(state);
      expect(state.items[0].unitCostOverride).toBeNull();
      state = makeCostUpdater<CatalogState>(0, '1,235')(state);
      expect(getItemPricingContext(state.items[0]).unitCost).toBe(1.24);
      state = structuredClone(change('days')(state));
      expect(getItemPricingContext(state.items[0]).unitCost).toBe(100.01);
      expect(state.items[0]).toMatchObject({
        productCost: 100.01,
        productCostUnit: 'days',
        unitCostOverride: null,
      });
    }
    expect(getItemPricingContext(change('unit')(state).items[0]).unitCost).toBe(100.01);
  });

  test.each([
    [100.01, 12.5, 100],
    [100.03, 12.5, 100],
    [100.04, 12.51, 100.08],
    [100.05, 12.51, 100.08],
    [8.04, 1.01, 8.08],
    [0.04, 0.01, 0.08],
  ])(
    'rounds %d per day to %d per hour and restores the exact daily rate',
    (base, hourly, total) => {
      const initial = baseItem({
        quantity: 8,
        productCost: base,
        productCostUnit: 'days',
        unitType: 'days',
      });
      let state = { items: [initial] };
      for (let i = 0; i < 3; i++) {
        state = structuredClone(change('hours')(state));
        expect(getItemPricingContext(state.items[0])).toMatchObject({ unitCost: hourly });
        expect(calculatePricingTotals(state.items, 0).totalCost).toBe(total);
        state = structuredClone(change('days')(state));
        expect(getItemPricingContext(state.items[0]).unitCost).toBe(base);
        expect(state.items[0].productCost).toBe(base);
      }
    },
  );

  test.each([
    [baseItem({ productCostUnit: 'unit' }), 50],
    [baseItem({ pricingSemanticsVersion: 2 }), 50],
    [
      baseItem({
        supplierQuoteItemId: 'linked',
        supplierQuoteUnitPrice: 37,
        productCostUnit: 'hours',
      }),
      37,
    ],
  ] as const)('leaves other cost sources unchanged', (item, expected) => {
    expect(getItemPricingContext(change('days')({ items: [item] }).items[0]).unitCost).toBe(
      expected,
    );
  });
});

describe('makeCostUpdater', () => {
  test('updates productCost and derives MOL while preserving the sale price', () => {
    const state: FormState = { items: [baseItem({ productCost: 50, productMolPercentage: 25 })] };
    const next = makeCostUpdater<FormState>(0, '80')(state);
    const updated = next.items?.[0];
    expect(updated?.productCost).toBe(80);
    expect(updated?.unitPrice).toBe(100);
    expect(updated?.productMolPercentage).toBe(20);
  });

  test('returns the same reference when the cost is unchanged (no-op optimization)', () => {
    const state: FormState = { items: [baseItem({ productCost: 50 })] };
    const next = makeCostUpdater<FormState>(0, '50')(state);
    expect(next).toBe(state);
  });

  test('returns the same reference when the index is out of range', () => {
    const state: FormState = { items: [baseItem()] };
    const next = makeCostUpdater<FormState>(5, '99')(state);
    expect(next).toBe(state);
  });

  test('returns the same reference when items is undefined', () => {
    const state: FormState = {};
    const next = makeCostUpdater<FormState>(0, '99')(state);
    expect(next).toBe(state);
  });

  test('preserves sibling fields and other items in the array', () => {
    const a = baseItem({ productCost: 10 });
    const b = baseItem({ productCost: 20 });
    const state: FormState = { items: [a, b], otherField: 'keep' };
    const next = makeCostUpdater<FormState>(0, '15')(state);
    expect(next.otherField).toBe('keep');
    expect(next.items?.[1]).toBe(b); // untouched item is the same reference
  });

  test('preserves user-entered cost when item unitType is days', () => {
    const state: FormState = { items: [baseItem({ unitType: 'days', productCost: 0 })] };
    const next = makeCostUpdater<FormState>(0, '80')(state);
    expect(next.items?.[0].productCost).toBe(80);
    expect(next.items?.[0].productMolPercentage).toBe(20);
  });

  test('keeps hourly storage when editing a legacy product-backed day cost', () => {
    const state: FormState = {
      items: [
        baseItem({
          unitType: 'days',
          productCost: 50,
          pricingSemanticsVersion: 1,
        }),
      ],
    };

    const next = makeCostUpdater<FormState>(0, '480')(state);

    expect(next.items?.[0].productCost).toBe(60);
    expect(next.items?.[0].productMolPercentage).toBe(-380);
  });

  test("writes supplierQuoteUnitPrice in the LINE's unit when item is linked to a quote", () => {
    const state: FormState = {
      items: [
        baseItem({
          supplierQuoteItemId: 'q1',
          supplierQuoteUnitPrice: 5,
          productCost: undefined,
        }),
      ],
    };
    const next = makeCostUpdater<FormState>(0, '8')(state);
    expect(next.items?.[0].supplierQuoteUnitPrice).toBe(8);
    // productCost should be untouched on quote-linked items
    expect(next.items?.[0].productCost).toBeUndefined();
  });

  test('preserves a supplier-sourced days cost on edit', () => {
    const state: FormState = {
      items: [
        baseItem({
          supplierQuoteItemId: 'q1',
          supplierQuoteUnitPrice: 70,
          unitType: 'days',
          pricingSemanticsVersion: 1,
          productCost: undefined,
        }),
      ],
    };
    const next = makeCostUpdater<FormState>(0, '80')(state);
    expect(next.items?.[0].supplierQuoteUnitPrice).toBe(80);
    expect(next.items?.[0].unitPrice).toBe(100);
    expect(next.items?.[0].productMolPercentage).toBe(20);
  });

  test('keeps a cleared cost unfilled and clears MOL without overwriting the sale price', () => {
    const state: FormState = { items: [baseItem({ productCost: 50, productMolPercentage: 25 })] };
    const next = makeCostUpdater<FormState>(0, '')(state);
    expect(next.items?.[0].productCost).toBeUndefined();
    expect(next.items?.[0].unitPrice).toBe(100);
    expect(next.items?.[0].productMolPercentage).toBeNull();
  });
});

describe('makeUnitPriceUpdater', () => {
  test('updates sale price and automatically derives MOL from the current cost', () => {
    const state: FormState = { items: [baseItem({ productCost: 60, productMolPercentage: 0 })] };
    const next = makeUnitPriceUpdater<FormState>(0, '80')(state);
    expect(next.items?.[0].unitPrice).toBe(80);
    expect(next.items?.[0].productMolPercentage).toBe(25);
  });

  test('does not convert cost for a day-labelled product', () => {
    const state: FormState = {
      items: [baseItem({ productCost: 10, productMolPercentage: 0, unitType: 'days' })],
    };
    const next = makeUnitPriceUpdater<FormState>(0, '120')(state);
    expect(next.items?.[0].productMolPercentage).toBe(91.67);
  });

  test('shows a negative MOL when the sale price is below cost', () => {
    const state: FormState = { items: [baseItem({ productCost: 120 })] };
    const next = makeUnitPriceUpdater<FormState>(0, '80')(state);
    expect(next.items?.[0].productMolPercentage).toBe(-50);
  });

  test('clears the MOL when the sale price is cleared', () => {
    const state: FormState = { items: [baseItem({ productMolPercentage: 50 })] };
    const next = makeUnitPriceUpdater<FormState>(0, '')(state);
    expect(next.items?.[0].unitPrice).toBeUndefined();
    expect(next.items?.[0].productMolPercentage).toBeNull();
  });
});

describe('makeRevenueUpdater', () => {
  test('back-solves net revenue through quantity, duration, and line discount', () => {
    const state: FormState = {
      items: [
        baseItem({
          productCost: 60,
          productMolPercentage: 40,
          quantity: 2,
          durationMonths: 3,
          discount: 20,
        }),
      ],
    };

    const next = makeRevenueUpdater<FormState>(0, '720')(state);
    const updated = next.items?.[0];
    expect(updated?.unitPrice).toBeCloseTo(150, 10);
    expect(updated?.productMolPercentage).toBe(60);
    expect(updated?.productCost).toBe(60);
  });

  test('preserves a supplier-quote cost while deriving the sale price and MOL', () => {
    const state: FormState = {
      items: [
        baseItem({
          supplierQuoteItemId: 'supplier-item-1',
          supplierQuoteUnitPrice: 80,
          productCost: undefined,
          quantity: 2,
        }),
      ],
    };

    const next = makeRevenueUpdater<FormState>(0, '240')(state);
    const updated = next.items?.[0];
    expect(updated?.unitPrice).toBe(120);
    expect(updated?.productMolPercentage).toBe(33.33);
    expect(updated?.supplierQuoteUnitPrice).toBe(80);
    expect(updated?.productCost).toBeUndefined();
  });

  test('uses the neutral duration multiplier for N/A lines', () => {
    const state: FormState = {
      items: [baseItem({ quantity: 2, durationMonths: 24, durationUnit: 'na' })],
    };
    const next = makeRevenueUpdater<FormState>(0, '200')(state);
    expect(next.items?.[0].unitPrice).toBe(100);
  });

  test('back-solves revenue using the displayed years multiplier', () => {
    const state: FormState = {
      items: [
        baseItem({
          productCost: 60,
          unitPrice: 80,
          quantity: 2,
          durationMonths: 12,
          durationUnit: 'years',
          discount: 20,
        }),
      ],
    };

    const next = makeRevenueUpdater<FormState>(0, '160')(state);
    expect(next.items?.[0].unitPrice).toBe(100);
    expect(next.items?.[0].productMolPercentage).toBe(40);
  });

  test.each([
    [6, 1, 0, '7000', 7000],
    [12, 1, 0, '7100', 7100],
    [3, 1, 0, '100', 100],
    [2.75, 12, 17.25, '1.234,56', 1234.56],
    [1000000, 24, 0, '0,01', 0.01],
    [1.25, 3, 99.99, '52,15', 52.15],
    [6, 1, 0, '12,345', 12.35],
  ] as const)(
    'retains the entered cents for quantity %s, months %s, discount %s and revenue %s',
    (quantity, durationMonths, discount, value, expected) => {
      const state = { items: [baseItem({ quantity, durationMonths, discount, productCost: 10 })] };
      const [item] = makeRevenueUpdater<typeof state>(0, value)(state).items;
      expect(roundCurrency(getItemPricingContext(item).netRevenue)).toBe(expected);
      expect(calculatePricingTotals([item], 0)).toMatchObject({
        subtotal: expected,
        total: expected,
        margin: roundCurrency(expected - quantity * durationMonths * 10),
      });
    },
  );

  test.each([
    [12, 1],
    [1, 12],
  ])(
    'keeps the discounted 7000 revenue and 5944 margin for quantity %i and %i months',
    (quantity, durationMonths) => {
      const state = {
        items: [
          baseItem({ quantity, durationMonths, discount: 10, productCost: 88, unitPrice: 648.15 }),
        ],
      };
      expect(calculatePricingTotals(state.items, 0).total).toBe(7000.02);
      const { items } = makeRevenueUpdater<typeof state>(0, '7000')(state);
      expect(items[0].unitPrice).toBe(7000 / (12 * 0.9));
      expect(items[0].productMolPercentage).toBe(86.42);
      expect(calculatePricingTotals(items, 0)).toMatchObject({
        grossSubtotal: 7777.78,
        totalDiscountAmount: 777.78,
        totalCost: 1056,
        total: 7000,
        margin: 5944,
        marginPercentage: 84.91,
      });
    },
  );

  test('resolves a cent-exact inverse before a global half-cent tie, but keeps real sub-cent lines', () => {
    const state = { items: [baseItem({ quantity: 3 })] };
    const { items } = makeRevenueUpdater<typeof state>(0, '123,45')(state);
    expect(getItemPricingContext(items[0]).netRevenue).toBe(123.45);
    expect(calculatePricingTotals(items, 10).total).toBe(111.11);
    const small = makeRevenueUpdater<typeof state>(0, '2,05')(state);
    expect(calculatePricingTotals(small.items, 10)).toMatchObject({
      discountAmount: 0.21,
      totalDiscountAmount: 0.21,
      total: 1.85,
    });
    const third = makeRevenueUpdater<typeof state>(0, '100')(state).items[0];
    const partial = { ...third, quantity: 1 };
    expect(calculatePricingTotals([partial, partial, partial], 0).total).toBe(100);
  });

  test('keeps the gross price accurate at the highest reversible line discount', () => {
    const state = { items: [baseItem({ quantity: 1, discount: 99.99 })] };
    const { items } = makeRevenueUpdater<typeof state>(0, '8999999,99')(state);
    expect(calculatePricingTotals(items, 0)).toMatchObject({
      grossSubtotal: 89_999_999_900,
      total: 8_999_999.99,
    });
  });

  test('uses the unrounded price when repricing, without locking revenue to the previous entry', () => {
    const state = { items: [baseItem({ quantity: 6, productCost: 800 })] };
    const edited = makeRevenueUpdater<typeof state>(0, '7000')(state);
    expect(edited.items[0].productMolPercentage).toBe(31.43);
    expect(calculatePricingTotals(edited.items, 2).total).toBe(6860);
    expect(calculatePricingTotals(edited.items, 25.56, 'currency').total).toBe(6974.44);
    const changed = makeCostUpdater<typeof state>(0, '700')(edited);
    expect(calculatePricingTotals(changed.items, 0).total).toBe(7000);
    expect(calculatePricingTotals([{ ...changed.items[0], quantity: 3 }], 0).total).toBe(3500);
    const manual = makeUnitPriceUpdater<typeof state>(0, '1166,67')(changed);
    expect(calculatePricingTotals(manual.items, 0).total).toBe(7000.02);
  });

  test('clears sale price and MOL when revenue is cleared', () => {
    const state: FormState = { items: [baseItem({ productMolPercentage: 50 })] };
    const next = makeRevenueUpdater<FormState>(0, '')(state);
    expect(next.items?.[0].unitPrice).toBeUndefined();
    expect(next.items?.[0].productMolPercentage).toBeNull();
  });

  test('does not update when quantity is not positive', () => {
    const state: FormState = { items: [baseItem({ quantity: 0 })] };
    expect(makeRevenueUpdater<FormState>(0, '100')(state)).toBe(state);
  });

  test('does not update when a 100% line discount makes net revenue non-invertible', () => {
    const state: FormState = { items: [baseItem({ discount: 100 })] };
    expect(makeRevenueUpdater<FormState>(0, '100')(state)).toBe(state);
  });
});

describe('makeMolUpdater', () => {
  test.each([
    ['98', 40000],
    ['99', 80000],
    ['99,99', 8000000],
  ] as const)('derives a stable sale price at %s percent MOL', (mol, expected) => {
    const state = { items: [baseItem({ quantity: 10000, productCost: 800 })] };
    const { items } = makeMolUpdater<typeof state>(0, mol)(state);
    expect(items[0].unitPrice).toBe(expected);
    expect(calculatePricingTotals(items, 0).total).toBe(expected * 10000);
  });

  test('updates productMolPercentage and recalculates unitPrice from existing cost', () => {
    const state: FormState = { items: [baseItem({ productCost: 100, productMolPercentage: 0 })] };
    const next = makeMolUpdater<FormState>(0, '25')(state);
    const updated = next.items?.[0];
    expect(updated?.productMolPercentage).toBe(25);
    expect(updated?.unitPrice).toBeCloseTo(calcProductSalePrice(100, 25), 5);
  });

  test('returns the same reference when MOL is unchanged', () => {
    const state: FormState = { items: [baseItem({ productMolPercentage: 25 })] };
    const next = makeMolUpdater<FormState>(0, '25')(state);
    expect(next).toBe(state);
  });

  test('returns the same reference when index is out of range', () => {
    const state: FormState = { items: [baseItem()] };
    const next = makeMolUpdater<FormState>(99, '50')(state);
    expect(next).toBe(state);
  });

  test('clamps MOL at 99.99 and recalculates price instead of silently resetting margin', () => {
    const state: FormState = { items: [baseItem({ productCost: 50, productMolPercentage: 0 })] };
    const next = makeMolUpdater<FormState>(0, '118')(state);
    expect(next.items?.[0].productMolPercentage).toBe(99.99);
    expect(next.items?.[0].unitPrice).toBeCloseTo(calcProductSalePrice(50, 99.99), 5);
  });

  test('preserves other items when updating one', () => {
    const a = baseItem({ productMolPercentage: 0 });
    const b = baseItem({ productMolPercentage: 50 });
    const state: FormState = { items: [a, b] };
    const next = makeMolUpdater<FormState>(0, '20')(state);
    expect(next.items?.[1]).toBe(b);
  });

  test('keeps a cleared MOL unfilled while recalculating with the neutral percentage', () => {
    const state: FormState = { items: [baseItem({ productCost: 50, productMolPercentage: 25 })] };
    const next = makeMolUpdater<FormState>(0, '')(state);
    expect(next.items?.[0].productMolPercentage).toBeNull();
    expect(next.items?.[0].unitPrice).toBe(50);
  });
});
