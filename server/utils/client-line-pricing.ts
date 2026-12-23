import {
  type ProductCostSnapshot,
  productUnitCost,
  type SaleBasis,
  timeRateFactor,
  hasLegacyHourlyCost,
} from './cost-unit.ts';
import { remainingBasisPoints, roundCurrency } from './invoice-math.ts';
import { parseNullableDbNumber } from './parse.ts';
import type { PricingSemanticsVersion } from './pricing-semantics.ts';
import type { UnitType } from './unit-type.ts';
export const MIN_CLIENT_LINE_MOL_PERCENTAGE = -999.99;
export const MAX_CLIENT_LINE_MOL_PERCENTAGE = 99.99;

// Omit the new keys on historical rows so an unchanged save keeps the same revision.
export const readProductCostSnapshot = (row: {
  productCostUnit: ProductCostSnapshot['productCostUnit'];
  unitCostOverride: string | null;
  saleBasis?: SaleBasis | null;
}): ProductCostSnapshot => ({
  ...(row.productCostUnit
    ? {
        productCostUnit: row.productCostUnit,
        unitCostOverride: parseNullableDbNumber(row.unitCostOverride),
      }
    : {}),
  ...(row.saleBasis ? { saleBasis: row.saleBasis } : {}),
});

export type ClientLinePricingInput = ProductCostSnapshot & {
  unitPrice: number;
  productCost: number | null;
  productMolPercentage: number | null;
  supplierQuoteItemId?: string | null;
  supplierQuoteUnitPrice?: number | null;
  unitType?: UnitType;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

export const calculateClientLineMol = (item: ClientLinePricingInput): number | null => {
  const unitCost = item.supplierQuoteItemId
    ? Number(item.supplierQuoteUnitPrice ?? 0)
    : productUnitCost(Number(item.productCost ?? 0), item);
  const salePrice = Number(item.unitPrice);

  // The target survives a tiny daily cost rounding to zero per hour.
  if (
    !item.supplierQuoteItemId &&
    unitCost === 0 &&
    salePrice === 0 &&
    item.saleBasis?.kind === 'mol'
  )
    return item.saleBasis.value;
  return calcProductMolPercentage(unitCost, salePrice);
};

export function calcProductMolPercentage(unitCost: number, salePrice: number) {
  if (!Number.isFinite(unitCost) || !Number.isFinite(salePrice) || unitCost < 0 || salePrice < 0) {
    return null;
  }
  if (salePrice === 0) return unitCost === 0 ? 0 : null;

  const mol = roundCurrency(((salePrice - unitCost) / salePrice) * 100);
  return Math.min(MAX_CLIENT_LINE_MOL_PERCENTAGE, Math.max(MIN_CLIENT_LINE_MOL_PERCENTAGE, mol));
}

export function calcProductSalePrice(cost: number, molPercentage: number) {
  const remaining = remainingBasisPoints(molPercentage);
  if (remaining <= 0) return cost;
  // Avoid amplifying a binary rounding error on cent costs at high MOL.
  const cents = Math.round(cost * 100);
  return cents / 100 === cost ? (cents * 100) / remaining : (cost * 10_000) / remaining;
}

type TimeLine = ProductCostSnapshot & {
  unitType?: UnitType;
  productCost?: number | null;
  unitPrice?: number;
  pricingSemanticsVersion?: unknown;
};

export function negotiatedPrice(item: TimeLine, price: number): SaleBasis {
  return { kind: 'price', value: price / timeRateFactor(item) };
}

export function salePriceForUnit(item: TimeLine, basis: SaleBasis) {
  return basis.kind === 'mol'
    ? calcProductSalePrice(productUnitCost(item.productCost ?? 0, item), basis.value)
    : basis.value * timeRateFactor(item);
}

// 0.15.0 switched the cost alone. Recover an original catalog MOL only if
// it reproduces the saved price at full precision. Never look up today's product.
export function previousSaleBasis(item: TimeLine): SaleBasis {
  if (item.saleBasis) return item.saleBasis;
  const price = item.unitPrice ?? 0;
  if (hasLegacyHourlyCost(item) || item.unitCostOverride != null)
    return negotiatedPrice(item, price);
  const cost = item.productCost ?? 0;
  const mol = calcProductMolPercentage(cost, price);
  if (
    mol != null &&
    cost > 0 &&
    (calcProductSalePrice(cost, mol) === price ||
      (cost * 10_000) / remainingBasisPoints(mol) === price)
  ) {
    return { kind: 'mol', value: mol };
  }
  return negotiatedPrice(item, price);
}

export const withCalculatedClientLineMol = <T extends ClientLinePricingInput>(
  item: T,
): Omit<T, 'productMolPercentage'> & { productMolPercentage: number | null } => ({
  ...item,
  productMolPercentage: calculateClientLineMol(item),
});
