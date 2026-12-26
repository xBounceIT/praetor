import type { DbExecutor } from '../db/drizzle.ts';
import * as productsRepo from '../repositories/productsRepo.ts';
import { clientUnitPriceSchema } from '../schemas/clientUnitPrice.ts';
import {
  negotiatedPrice,
  previousSaleBasis,
  salePriceForUnit,
  MIN_CLIENT_LINE_MOL_PERCENTAGE,
  MAX_CLIENT_LINE_MOL_PERCENTAGE,
} from '../utils/client-line-pricing.ts';
import {
  hasLegacyHourlyCost,
  isTimeCostUnit,
  normalizeCostOverride,
  type ProductCostSnapshot,
} from '../utils/cost-unit.ts';
import { roundCurrency } from '../utils/invoice-math.ts';
import type { UnitType } from '../utils/unit-type.ts';

export type CostSource = ProductCostSnapshot & {
  id?: string | null;
  productId?: string | null;
  supplierQuoteItemId?: string | null;
  unitType?: UnitType;
  productCost: number;
  unitPrice?: number;
  pricingSemanticsVersion?: unknown;
};

function resolveSale(item: CostSource, retained?: CostSource) {
  if (item.unitPrice == null) return {};
  const basis = item.saleBasis ?? retained?.saleBasis;
  const valid =
    basis &&
    (basis.kind === 'price'
      ? basis.value >= 0
      : basis.value >= MIN_CLIENT_LINE_MOL_PERCENTAGE &&
        basis.value <= MAX_CLIENT_LINE_MOL_PERCENTAGE &&
        basis.value === roundCurrency(basis.value));
  // An API caller may change only the unit, or change the price in the same
  // request. Respect an explicit edit, including an override equal to the old rate.
  if (
    valid &&
    (salePriceForUnit(item, basis) === item.unitPrice ||
      (item.unitCostOverride != null &&
        salePriceForUnit({ ...item, unitCostOverride: null }, basis) === item.unitPrice))
  )
    return { saleBasis: basis };
  if (retained && item.unitPrice === retained.unitPrice) {
    if (retained.unitType === item.unitType) return { saleBasis: retained.saleBasis };
    const saleBasis = previousSaleBasis(retained);
    const unitPrice = salePriceForUnit(item, saleBasis);
    if (unitPrice > clientUnitPriceSchema.maximum)
      throw Object.assign(new Error('Converted unit price exceeds the supported range'), {
        statusCode: 400,
      });
    return { saleBasis, unitPrice };
  }
  return { saleBasis: negotiatedPrice(item, item.unitPrice) };
}

// A retained row owns its catalog snapshot even when its original unit is unknown.
// Reading today's catalog for a historical item would silently change its margin.
export function resolveProductCost(
  item: Omit<CostSource, 'productCost'>,
  source?: CostSource,
  product?: productsRepo.ProductSnapshot,
) {
  if (item.supplierQuoteItemId) return { unitCostOverride: undefined, saleBasis: undefined };
  const retained =
    source && !source.supplierQuoteItemId && source.productId === item.productId
      ? source
      : undefined;
  if (retained && hasLegacyHourlyCost(retained)) {
    const legacy = {
      ...retained,
      unitType: item.unitType,
      unitPrice: item.unitPrice,
      saleBasis: item.saleBasis,
    };
    return { unitCostOverride: undefined, ...resolveSale(legacy, retained) };
  }
  const base = retained ?? product;
  if (!base?.productCostUnit) return { unitCostOverride: undefined, saleBasis: undefined };
  if (!isTimeCostUnit(base.productCostUnit))
    return {
      productCostUnit: base.productCostUnit,
      unitCostOverride: undefined,
      saleBasis: undefined,
    };
  const sameUnit = retained && retained.unitType === item.unitType;
  let override = item.unitCostOverride;
  if (override === undefined) override = sameUnit ? retained.unitCostOverride : null;
  if (retained && !sameUnit && override === retained.unitCostOverride) override = null;
  const snapshot = {
    productCostUnit: base.productCostUnit,
    productCost: base.productCost,
    unitCostOverride: normalizeCostOverride(
      override,
      base.productCost,
      base.productCostUnit,
      item.unitType,
    ),
  };
  // Older API clients may create a line without the editor's basis. Only
  // accept the catalog target when it reproduces their exact submitted price.
  const saleBasis =
    item.saleBasis ??
    (!retained && product
      ? { kind: 'mol' as const, value: product.productMolPercentage ?? 0 }
      : undefined);
  return { ...snapshot, ...resolveSale({ ...item, ...snapshot, saleBasis }, retained) };
}

// Offer and order edits can both add new lines and retain snapshots from another document.
// Fetch only new products in a single batch, and consume each original line at most once.
export async function resolveProductCosts<T extends CostSource>(
  items: T[],
  sources: readonly CostSource[],
  canReadProducts: boolean,
  scope?: DbExecutor,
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
    canReadProducts && ids.size ? await productsRepo.getSnapshots([...ids], scope) : undefined;
  return items.map((item, index) => ({
    ...item,
    ...resolveProductCost(item, retained[index], products?.get(item.productId ?? '')),
  }));
}
