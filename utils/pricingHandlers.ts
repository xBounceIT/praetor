import {
  negotiatedPrice,
  previousSaleBasis,
  salePriceForUnit,
} from '../server/utils/client-line-pricing.ts';
import {
  hasLegacyHourlyCost,
  HOURS_PER_DAY,
  isTimeCostUnit,
  normalizeCostOverride,
} from '../server/utils/cost-unit.ts';
import { LEGACY_PRICING_SEMANTICS_VERSION } from '../server/utils/pricing-semantics.ts';
import type { Product, SupplierUnitType } from '../types';
import {
  calcProductSalePriceForItem,
  calcProductMolPercentage,
  calcProductSalePrice,
  getEffectiveMol,
  getEffectiveUnitCost,
  getItemPricingContext,
  MAX_MOL_PERCENTAGE,
  MIN_MOL_PERCENTAGE,
  type PricingItem,
  parseOptionalNumberInputValue,
  roundCurrency,
  roundToDecimalPlaces,
} from './numbers';

// Selecting a time-based product starts in its native unit. A later unit change
// recomputes both rates from the snapshot without overwriting the native cost.
export function catalogProductPricing(product: Product, item: PricingItem) {
  const preserveLegacyDay =
    item.pricingSemanticsVersion === LEGACY_PRICING_SEMANTICS_VERSION && item.unitType === 'days';
  const unitType =
    isTimeCostUnit(product.costUnit) && !preserveLegacyDay ? product.costUnit : item.unitType;
  const productCostUnit = product.costUnit;
  const productCost = Number(product.costo);
  const mol = Number(product.molPercentage || 0);
  return {
    unitType,
    productCostUnit,
    productCost,
    unitCostOverride: null,
    productMolPercentage: product.molPercentage,
    saleBasis: isTimeCostUnit(productCostUnit) ? { kind: 'mol' as const, value: mol } : undefined,
    unitPrice: calcProductSalePriceForItem(
      { unitType, productCostUnit, pricingSemanticsVersion: item.pricingSemanticsVersion },
      productCost,
      mol,
    ),
  };
}

const tracksSaleBasis = (item: PricingItem) =>
  !item.supplierQuoteItemId && (isTimeCostUnit(item.productCostUnit) || hasLegacyHourlyCost(item));

export const makeUnitTypeUpdater =
  <T extends { items?: PricingItem[] }>(index: number, unitType: SupplierUnitType) =>
  (prev: T): T => {
    const items = [...(prev.items ?? [])];
    const current = items[index];
    if (!current || (current.unitType ?? 'hours') === unitType) return prev;
    const next = { ...current, unitType };
    if (tracksSaleBasis(current)) {
      next.unitCostOverride = null;
      if (current.unitPrice != null && Number.isFinite(current.unitPrice)) {
        next.saleBasis = previousSaleBasis(current);
        next.unitPrice = salePriceForUnit(next, next.saleBasis);
        next.productMolPercentage =
          next.saleBasis.kind === 'mol'
            ? next.saleBasis.value
            : calcProductMolPercentage(getEffectiveUnitCost(next), next.unitPrice);
      }
    }
    items[index] = next;
    return { ...prev, items };
  };

// Use the stored quantity and discount scale before solving for the price.
export const parsePricingFactor = (value: string): number | undefined => {
  const parsed = parseOptionalNumberInputValue(value);
  return parsed === undefined ? undefined : roundToDecimalPlaces(parsed, 2);
};

export const makeCostUpdater =
  <T extends { items?: PricingItem[] }>(index: number, value: string) =>
  (prev: T): T => {
    const items = prev.items || [];
    const cur = items[index];
    if (!cur) return prev;
    const newCost = parseOptionalNumberInputValue(value);
    const curUnitCost = getEffectiveUnitCost(cur);
    if (newCost === curUnitCost && value !== '') return prev;
    if (!cur.supplierQuoteItemId && isTimeCostUnit(cur.productCostUnit)) {
      const updated = [...items];
      const next = {
        ...cur,
        unitCostOverride: normalizeCostOverride(
          newCost,
          cur.productCost ?? 0,
          cur.productCostUnit,
          cur.unitType,
        ),
      };
      next.productMolPercentage = calcProductMolPercentage(
        getEffectiveUnitCost(next),
        Number(cur.unitPrice ?? 0),
      );
      updated[index] = next;
      return { ...prev, items: updated };
    }
    const newMol =
      newCost === undefined ? null : calcProductMolPercentage(newCost, Number(cur.unitPrice ?? 0));
    const storedProductCost =
      newCost !== undefined &&
      cur.productCostUnit == null &&
      cur.unitType === 'days' &&
      cur.pricingSemanticsVersion === LEGACY_PRICING_SEMANTICS_VERSION
        ? newCost / HOURS_PER_DAY
        : newCost;
    const updated = [...items];
    updated[index] = {
      ...cur,
      productMolPercentage: newMol,
      ...(cur.supplierQuoteItemId
        ? { supplierQuoteUnitPrice: newCost ?? null }
        : { productCost: storedProductCost }),
    };
    return { ...prev, items: updated };
  };

export const makeMolUpdater =
  <T extends { items?: PricingItem[] }>(index: number, value: string) =>
  (prev: T): T => {
    const items = prev.items || [];
    const cur = items[index];
    if (!cur) return prev;
    const parsedMol = parseOptionalNumberInputValue(value);
    const newMol =
      parsedMol === undefined
        ? undefined
        : Math.min(MAX_MOL_PERCENTAGE, Math.max(MIN_MOL_PERCENTAGE, roundCurrency(parsedMol)));
    const curMol = getEffectiveMol(cur);
    if (newMol === curMol && value !== '') return prev;
    const curCost = getEffectiveUnitCost(cur);
    const newUnitPrice = calcProductSalePrice(curCost, newMol ?? 0);
    const updated = [...items];
    updated[index] = {
      ...cur,
      unitPrice: newUnitPrice,
      productMolPercentage: newMol ?? null,
      ...(tracksSaleBasis(cur) ? { saleBasis: { kind: 'mol' as const, value: newMol ?? 0 } } : {}),
    };
    return { ...prev, items: updated };
  };

export const makeUnitPriceUpdater =
  <T extends { items?: PricingItem[] }>(index: number, value: string) =>
  (prev: T): T => {
    const items = prev.items || [];
    const cur = items[index];
    if (!cur) return prev;
    const newUnitPrice = parseOptionalNumberInputValue(value);
    if (newUnitPrice === cur.unitPrice && value !== '') return prev;
    const unitCost = getEffectiveUnitCost(cur);
    const updated = [...items];
    updated[index] = {
      ...cur,
      unitPrice: newUnitPrice,
      ...(tracksSaleBasis(cur)
        ? { saleBasis: newUnitPrice == null ? undefined : negotiatedPrice(cur, newUnitPrice) }
        : {}),
      productMolPercentage:
        newUnitPrice === undefined ? null : calcProductMolPercentage(unitCost, newUnitPrice),
    };
    return { ...prev, items: updated };
  };

export const makeRevenueUpdater =
  <T extends { items?: PricingItem[] }>(index: number, value: string) =>
  (prev: T): T => {
    const items = prev.items || [];
    const cur = items[index];
    if (!cur) return prev;

    const newRevenue = parseOptionalNumberInputValue(value);
    if (newRevenue === undefined) {
      const updated = [...items];
      updated[index] = {
        ...cur,
        unitPrice: undefined,
        ...(tracksSaleBasis(cur) ? { saleBasis: undefined } : {}),
        productMolPercentage: null,
      };
      return { ...prev, items: updated };
    }

    const { netRevenue, revenueMultiplier, unitCost } = getItemPricingContext(cur);
    if (!Number.isFinite(revenueMultiplier) || revenueMultiplier <= 0) return prev;
    if (Number.isFinite(cur.unitPrice) && newRevenue === netRevenue) return prev;

    // The entered amount is in cents, but the implied unit price need not be.
    // Rounding 7000 / 6 to 1166.67 would charge 7000.02 after multiplication.
    const newUnitPrice = roundCurrency(newRevenue) / revenueMultiplier;
    const updated = [...items];
    updated[index] = {
      ...cur,
      unitPrice: newUnitPrice,
      productMolPercentage: calcProductMolPercentage(unitCost, newUnitPrice),
      ...(tracksSaleBasis(cur) ? { saleBasis: negotiatedPrice(cur, newUnitPrice) } : {}),
    };
    return { ...prev, items: updated };
  };
