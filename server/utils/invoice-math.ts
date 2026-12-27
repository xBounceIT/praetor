import { Decimal } from 'decimal.js-light';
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
  // Keep the historical supplier rule, including how it rounded the net unit.
  if (item.legacyDiscountRounding)
    return quantity * roundCurrency(unitPrice * (1 - discount / 100)) * duration;
  const factor = customerDiscountFactor(discount);
  const net = quantity * (unitPrice * factor) * duration;
  if (!Number.isFinite(net)) return net;
  if (item.legacyDiscountRounding === undefined) {
    // Preserve the exact inverse of a manually entered customer revenue.
    const amount = Math.round(net * 100) / 100;
    if (net === amount) return net;
    if (amount !== 0) {
      const implied = amount / (quantity * duration * factor);
      if (implied === unitPrice) return amount;
      // Only tiny unit prices can exceed the database writer's 20 decimal places.
      if (implied > 0 && implied < 0.001 && Number(numericForDb(implied)) === unitPrice)
        return amount;
    }
  }
  // Decimal multiplication keeps ties such as 101.85 × 90% at exactly 91.665.
  return new Money(unitPrice)
    .times(quantity)
    .times(duration)
    .times(new Money(100).minus(discount))
    .div(100)
    .toNumber();
};

// Sum before currency rounding. Binary addition can move a half-cent tie when rows move.
export function sumAmounts<T>(items: readonly T[], amount: (item: T) => number) {
  let sum = new Money(0);
  for (const item of items) {
    const value = amount(item);
    if (!Number.isFinite(value)) return value;
    sum = sum.plus(value);
  }
  return sum.toNumber();
}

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
  if (discount <= 0 || !Number.isFinite(subtotal) || !Number.isFinite(discount)) {
    const discountAmount = getDocumentDiscountAmount(subtotal, discount, discountType);
    return { discountAmount, total: subtotal - discountAmount };
  }
  // A line discount can leave fractional cents. Apply both kinds of document
  // discount in decimal before the caller rounds the final amount.
  const net = new Money(subtotal);
  const amount =
    discountType === 'currency'
      ? new Money(Math.min(discount, subtotal))
      : net.times(Math.min(discount, 100)).div(100);
  return { discountAmount: amount.toNumber(), total: net.minus(amount).toNumber() };
};

// Keep fractional cents until the document boundary. The extra precision covers
// stored prices (20 decimal places), both rates, quantity and duration.
const Money = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
const currency = (amount: Decimal) => amount.toDecimalPlaces(2).toNumber();

// Match a numericForDb write to NUMERIC(..., 2) without an intermediate binary scale shift.
export const storedCurrencyAmount = (value: number) => currency(new Money(numericForDb(value)));

const durationOf = (item: ItemMath) =>
  effectiveDurationMultiplier(item.durationUnit, item.durationMonths, item.pricingSemanticsVersion);

// Row IDs are regenerated on replacement. Compare the multiset of economic
// inputs so reordering or renaming even duplicate lines never reprices a draft.
const pricingKey = (item: ItemMath) =>
  [
    item.quantity,
    item.unitPrice,
    item.discount ?? 0,
    item.taxRate ?? 0,
    durationOf(item),
    item.legacyDiscountRounding,
  ].join(':');

export const sameInvoicePricing = (items: ItemMath[], stored: ItemMath[]) => {
  if (items.length !== stored.length) return false;
  const counts = new Map<string, number>();
  for (const item of stored) {
    const key = pricingKey(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return items.every((item) => {
    const key = pricingKey(item);
    const count = counts.get(key);
    if (!count) return false;
    counts.set(key, count - 1);
    return true;
  });
};

// Use the same unrounded line subtotal and document discount as the supplier order.
export const getSupplierInvoiceTotal = (
  items: ItemMath[],
  orderDiscount = 0,
  orderDiscountType: 'percentage' | 'currency' = 'percentage',
  stored?: { items: ItemMath[]; total: number },
) => {
  const subtotal = sumAmounts(items, getDiscountedLineTotal);
  const total = roundCurrency(
    getCustomerDocumentAmounts(subtotal, orderDiscount, orderDiscountType).total,
  );
  // Keep a previous half-cent result only for unchanged pricing on a stored invoice.
  if (!stored || stored.total === total || !sameInvoicePricing(items, stored.items)) return total;
  // Precise lines were also saved with a floating-point document discount
  // when the subtotal contained fractional cents.
  if (subtotal !== roundCurrency(subtotal)) {
    const prior = subtotal - getDocumentDiscountAmount(subtotal, orderDiscount, orderDiscountType);
    if (roundCurrency(prior) === stored.total) return stored.total;
  }
  const previous = stored.items.reduce((sum, item) => {
    const unit = (item.unitPrice ?? 0) * (1 - (item.discount ?? 0) / 100);
    const price = item.legacyDiscountRounding ? roundCurrency(unit) : unit;
    return sum + (item.quantity ?? 0) * price * durationOf(item);
  }, 0);
  const previousTotal =
    previous - getDocumentDiscountAmount(previous, orderDiscount, orderDiscountType);
  return roundCurrency(previousTotal) === stored.total ? stored.total : total;
};

export const invoiceSummary = (items: ItemMath[]) => {
  let gross = new Money(0);
  let net = new Money(0);
  let tax = new Money(0);
  for (const item of items) {
    const quantity = roundCurrency(Number(item.quantity) || 0);
    const discount = roundCurrency(Math.min(100, Math.max(0, Number(item.discount) || 0)));
    const unitPrice = Number(numericForDb(Number(item.unitPrice) || 0));
    const grossLine = new Money(unitPrice).times(quantity).times(durationOf(item));
    // Keep cent-exact prices recovered from a derived order price and the
    // supplier compatibility rules. Otherwise multiply in decimal throughout.
    const recovered = getDiscountedLineTotal({ ...item, quantity, unitPrice, discount });
    const taxable =
      item.legacyDiscountRounding !== undefined || recovered === roundCurrency(recovered)
        ? new Money(recovered)
        : grossLine.times(10000 - Math.round(discount * 100)).div(10000);
    gross = gross.plus(grossLine);
    net = net.plus(taxable);
    tax = tax.plus(taxable.times(roundCurrency(item.taxRate ?? 0)).div(100));
  }
  const subtotal = currency(net);
  const taxTotal = currency(tax);
  const total = roundCurrency(subtotal + taxTotal);
  return { grossSubtotal: currency(gross), subtotal, taxTotal, total };
};

export const computeInvoiceTotals = (items: ItemMath[]) => {
  const { subtotal, taxTotal, total } = invoiceSummary(items);
  return { subtotal, taxTotal, total };
};
