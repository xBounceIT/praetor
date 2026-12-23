import { effectiveDurationMultiplier } from './duration-unit.ts';
import { numericForDb } from './parse.ts';
import type { PricingSemanticsVersion } from './pricing-semantics.ts';

type ItemMath = {
  quantity?: number;
  unitPrice?: number;
  discount?: number;
  legacyDiscountRounding?: boolean;
  // Per-item Italian VAT (IVA) rate in percent. Optional so pre-tax-feature data still computes.
  taxRate?: number;
  // Months the line's service runs (issue #757). Multiplies the taxable amount alongside
  // quantity. Absent/invalid → 1, so pre-duration rows keep their totals.
  durationMonths?: number;
  // Display unit for the duration; 'na' (N/A) marks a line where duration does not apply and
  // never multiplies, regardless of `durationMonths` (issue #775).
  durationUnit?: string;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

const CURRENCY_DECIMAL_PLACES = 2;

const shiftDecimal = (value: number, decimalPlaces: number): number => {
  const [coefficient, exponent = '0'] = value.toString().split('e');
  return Number(`${coefficient}e${Number(exponent) + decimalPlaces}`);
};

// Shared with the frontend via utils/numbers.ts. Round a finite value to an explicit scale.
export const roundToDecimalPlaces = (value: number, decimalPlaces: number): number => {
  if (!Number.isFinite(value)) return value;

  const sign = Math.sign(value);
  if (sign === 0) return 0;

  const scaled = Math.round(shiftDecimal(Math.abs(value), decimalPlaces));
  if (scaled === 0) return 0;

  return sign * shiftDecimal(scaled, -decimalPlaces);
};

// Match the NUMERIC(_, 2) precision used by currency-total columns in PostgreSQL.
export const roundCurrency = (value: number): number =>
  roundToDecimalPlaces(value, CURRENCY_DECIMAL_PLACES);

// Subtract stored percentages as integer basis points. A tiny error in
// 1 - 99.99 / 100 is magnified when solving for a price from a net amount.
export const remainingBasisPoints = (percentage: number) => {
  const basisPoints = Math.round(percentage * 100);
  // Preserve finer percentages supplied by callers before persistence.
  return percentage === basisPoints / 100 ? 10_000 - basisPoints : (1 - percentage / 100) * 10_000;
};

export const customerDiscountFactor = (discount: number) => remainingBasisPoints(discount) / 10_000;

// Preserve fractional cents until every line multiplier has been applied. Currency rounding is a
// document-boundary operation; doing it at unit level compounds the error for large quantities.
export const getDiscountedLineTotal = (item: ItemMath): number => {
  const quantity = Number(item.quantity) || 0;
  const unitPrice = Number(item.unitPrice) || 0;
  const discount = Math.min(100, Math.max(0, Number(item.discount) || 0));
  const duration = effectiveDurationMultiplier(
    item.durationUnit,
    item.durationMonths,
    item.pricingSemanticsVersion,
  );
  const factor =
    item.legacyDiscountRounding === undefined
      ? customerDiscountFactor(discount)
      : 1 - discount / 100;
  const discountedUnitPrice = unitPrice * factor;
  // Supplier lines explicitly select one of the two historical discount rules.
  if (item.legacyDiscountRounding) return quantity * roundCurrency(discountedUnitPrice) * duration;
  const net = quantity * discountedUnitPrice * duration;
  if (item.legacyDiscountRounding === false || !Number.isFinite(net)) return net;

  // Recover a whole-cent input only when dividing it back gives this very same
  // unit price. E.g. 41.15 * 3 is 123.44999999999999, which flips a half-cent
  // VAT or discount tie. Never round a genuinely fractional line before summing.
  const amount = Math.round(net * 100) / 100;
  if (net === amount || amount === 0) return net;
  const implied = amount / (quantity * duration * factor);
  if (implied === unitPrice) return amount;
  // Only tiny unit prices can exceed the database writer's 20 decimal places.
  if (implied > 0 && implied < 0.001 && Number(numericForDb(implied)) === unitPrice) return amount;
  return net;
};

export const getDocumentDiscountAmount = (
  subtotal: number,
  discount: number,
  discountType: 'percentage' | 'currency' = 'percentage',
): number => {
  const nonNegativeDiscount = Math.max(discount, 0);
  return discountType === 'currency'
    ? Math.min(nonNegativeDiscount, subtotal)
    : subtotal * (Math.min(nonNegativeDiscount, 100) / 100);
};

export const getCustomerDocumentAmounts = (
  subtotal: number,
  discount: number,
  discountType: 'percentage' | 'currency' = 'percentage',
) => {
  // For whole-cent inputs, apply the percentage in basis points. Subtracting
  // 10% from 2.05 in floating point yields 1.844999... instead of 1.845.
  if (discountType === 'percentage' && discount > 0 && discount < 100) {
    const cents = Math.round(subtotal * 100);
    const basisPoints = Math.round(discount * 100);
    if (subtotal === cents / 100 && discount === basisPoints / 100) {
      return {
        discountAmount: (cents * basisPoints) / 1_000_000,
        total: (cents * (10_000 - basisPoints)) / 1_000_000,
      };
    }
  }
  const discountAmount = getDocumentDiscountAmount(subtotal, discount, discountType);
  return { discountAmount, total: subtotal - discountAmount };
};

export const computeInvoiceTotals = (
  items: ItemMath[],
): { subtotal: number; taxTotal: number; total: number } => {
  let subtotalRaw = 0;
  let taxTotalRaw = 0;
  for (const item of items) {
    const taxableAmount = getDiscountedLineTotal(item);
    const taxRate = item.taxRate ?? 0;
    subtotalRaw += taxableAmount;
    taxTotalRaw += (taxableAmount * taxRate) / 100;
  }
  const subtotal = roundCurrency(subtotalRaw);
  const taxTotal = roundCurrency(taxTotalRaw);
  // Compute total from the rounded components so the displayed parts always sum to the total.
  const total = roundCurrency(subtotal + taxTotal);
  return { subtotal, taxTotal, total };
};
