import { roundCurrency } from './invoice-math.ts';
import { LEGACY_PRICING_SEMANTICS_VERSION } from './pricing-semantics.ts';

export const COST_UNITS = ['unit', 'hours', 'days'] as const;
export type CostUnit = (typeof COST_UNITS)[number];

// A negotiated rate is always expressed in the catalog's native unit, including
// the fractional cents implied by a manually entered net revenue.
export type SaleBasis = { kind: 'mol' | 'price'; value: number };

export type ProductCostSnapshot = {
  // Null on pre-upgrade rows. Never infer their original unit from today's catalog.
  productCostUnit?: CostUnit | null;
  unitCostOverride?: number | null;
  saleBasis?: SaleBasis | null;
};

export const isTimeCostUnit = (unit?: CostUnit | null) => unit === 'hours' || unit === 'days';

export const HOURS_PER_DAY = 8;

export const hasLegacyHourlyCost = (
  item: ProductCostSnapshot & { pricingSemanticsVersion?: unknown },
) =>
  item.productCostUnit == null && item.pricingSemanticsVersion === LEGACY_PRICING_SEMANTICS_VERSION;

export function timeRateFactor(
  item: ProductCostSnapshot & { unitType?: CostUnit; pricingSemanticsVersion?: unknown },
) {
  if ((item.productCostUnit === 'hours' || hasLegacyHourlyCost(item)) && item.unitType === 'days')
    return HOURS_PER_DAY;
  if (item.productCostUnit === 'days' && item.unitType === 'hours') return 1 / HOURS_PER_DAY;
  return 1;
}

export function productUnitCost(
  base: number,
  item: ProductCostSnapshot & { unitType?: CostUnit; pricingSemanticsVersion?: unknown },
) {
  if (item.productCostUnit == null) return base * timeRateFactor(item);
  if (!isTimeCostUnit(item.productCostUnit)) return base;
  if (item.unitCostOverride != null) return item.unitCostOverride;
  // Catalog rates are NUMERIC(15, 2). Recover integer cents before converting
  // so half-cent ties (e.g. 8.04 / 8) round up before quantity and duration.
  const factor = timeRateFactor(item);
  if (factor === 1) return base;
  return Math.round(Math.round(base * 100) * factor) / 100;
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
