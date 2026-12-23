import { type ProductCostSnapshot, productUnitCost } from './cost-unit.ts';
import { roundCurrency } from './invoice-math.ts';
import { parseNullableDbNumber } from './parse.ts';
import type { PricingSemanticsVersion } from './pricing-semantics.ts';
import type { UnitType } from './unit-type.ts';
export const MIN_CLIENT_LINE_MOL_PERCENTAGE = -999.99;
export const MAX_CLIENT_LINE_MOL_PERCENTAGE = 99.99;

// Omit the new keys on historical rows so an unchanged save keeps the same revision.
export const readProductCostSnapshot = (row: {
  productCostUnit: ProductCostSnapshot['productCostUnit'];
  unitCostOverride: string | null;
}): ProductCostSnapshot =>
  row.productCostUnit
    ? {
        productCostUnit: row.productCostUnit,
        unitCostOverride: parseNullableDbNumber(row.unitCostOverride),
      }
    : {};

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

  if (!Number.isFinite(unitCost) || !Number.isFinite(salePrice) || unitCost < 0 || salePrice < 0) {
    return null;
  }
  if (salePrice === 0) return unitCost === 0 ? 0 : null;

  const mol = roundCurrency(((salePrice - unitCost) / salePrice) * 100);
  return Math.min(MAX_CLIENT_LINE_MOL_PERCENTAGE, Math.max(MIN_CLIENT_LINE_MOL_PERCENTAGE, mol));
};

export const withCalculatedClientLineMol = <T extends ClientLinePricingInput>(
  item: T,
): Omit<T, 'productMolPercentage'> & { productMolPercentage: number | null } => ({
  ...item,
  productMolPercentage: calculateClientLineMol(item),
});
