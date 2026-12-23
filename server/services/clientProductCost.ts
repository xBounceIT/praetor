import * as productsRepo from '../repositories/productsRepo.ts';
import {
  isTimeCostUnit,
  normalizeCostOverride,
  type ProductCostSnapshot,
} from '../utils/cost-unit.ts';
import type { UnitType } from '../utils/unit-type.ts';

export type CostSource = ProductCostSnapshot & {
  id?: string | null;
  productId?: string | null;
  supplierQuoteItemId?: string | null;
  unitType?: UnitType;
  productCost: number;
};

// A retained row owns its catalog snapshot even when its original unit is unknown.
// Reading today's catalog for a historical item would silently change its margin.
export function resolveProductCost(
  item: Omit<CostSource, 'productCost'>,
  source?: CostSource,
  product?: productsRepo.ProductSnapshot,
) {
  if (item.supplierQuoteItemId) return { unitCostOverride: undefined };
  const retained =
    source && !source.supplierQuoteItemId && source.productId === item.productId
      ? source
      : undefined;
  const base = retained ?? product;
  if (!base?.productCostUnit) return { unitCostOverride: undefined };
  if (!isTimeCostUnit(base.productCostUnit))
    return { productCostUnit: base.productCostUnit, unitCostOverride: undefined };
  const sameUnit = retained && retained.unitType === item.unitType;
  let override = item.unitCostOverride;
  if (override === undefined) override = sameUnit ? retained.unitCostOverride : null;
  if (retained && !sameUnit && override === retained.unitCostOverride) override = null;
  return {
    productCostUnit: base.productCostUnit,
    productCost: base.productCost,
    unitCostOverride: normalizeCostOverride(
      override,
      base.productCost,
      base.productCostUnit,
      item.unitType,
    ),
  };
}

// Offer and order edits can both add new lines and retain snapshots from another document.
// Fetch only new products in a single batch, and consume each original line at most once.
export async function resolveProductCosts<T extends CostSource>(
  items: T[],
  sources: readonly CostSource[],
  canReadProducts: boolean,
) {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const ids = new Set<string>();
  const retained = items.map((item) => {
    if (item.supplierQuoteItemId) return undefined;
    const source = item.id ? byId.get(item.id) : undefined;
    if (source && source.productId === item.productId && !source.supplierQuoteItemId) {
      byId.delete(item.id);
      return source;
    }
    if (item.productId) ids.add(item.productId);
    return undefined;
  });
  const products =
    canReadProducts && ids.size ? await productsRepo.getSnapshots([...ids]) : undefined;
  return items.map((item, index) => ({
    ...item,
    ...resolveProductCost(item, retained[index], products?.get(item.productId ?? '')),
  }));
}
