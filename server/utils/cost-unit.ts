import { roundCurrency } from './invoice-math.ts';
import { LEGACY_PRICING_SEMANTICS_VERSION } from './pricing-semantics.ts';

export const COST_UNITS = ['unit', 'hours', 'days'] as const;
export type CostUnit = (typeof COST_UNITS)[number];

export type ProductCostSnapshot = {
  // Null on pre-upgrade rows. Never infer their original unit from today's catalog.
  productCostUnit?: CostUnit | null;
  unitCostOverride?: number | null;
};

export const isTimeCostUnit = (unit?: CostUnit | null) => unit === 'hours' || unit === 'days';

export const HOURS_PER_DAY = 8;

export function productUnitCost(
  base: number,
  item: ProductCostSnapshot & { unitType?: CostUnit; pricingSemanticsVersion?: number },
) {
  if (item.productCostUnit == null) {
    return item.pricingSemanticsVersion === LEGACY_PRICING_SEMANTICS_VERSION &&
      item.unitType === 'days'
      ? base * HOURS_PER_DAY
      : base;
  }
  if (!isTimeCostUnit(item.productCostUnit)) return base;
  if (item.unitCostOverride != null) return item.unitCostOverride;
  // Catalog rates are NUMERIC(15, 2). Recover integer cents before converting
  // so half-cent ties (e.g. 8.04 / 8) round up before quantity and duration.
  const cents = Math.round(base * 100);
  if (item.productCostUnit === 'hours' && item.unitType === 'days')
    return (cents * HOURS_PER_DAY) / 100;
  if (item.productCostUnit === 'days' && item.unitType === 'hours')
    return Math.round(cents / HOURS_PER_DAY) / 100;
  return base;
}

// Compare at the same precision that the cost input and the database use.
export function normalizeCostOverride(
  value: number | null | undefined,
  productCost: number,
  productCostUnit: CostUnit | null | undefined,
  unitType?: CostUnit,
) {
  if (value == null) return null;
  const rounded = roundCurrency(value);
  return rounded === productUnitCost(productCost, { productCostUnit, unitType }) ? null : rounded;
}
