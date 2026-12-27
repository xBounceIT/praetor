import { roundCurrency } from './invoice-math.ts';

export const STORED_BILLING_TYPES = ['retainer', 'time_and_materials'] as const;
export const BILLING_TYPES = [...STORED_BILLING_TYPES, 'mixed'] as const;
export const BILLING_FREQUENCIES = ['monthly', 'one_time'] as const;

export type StoredBillingType = (typeof STORED_BILLING_TYPES)[number];
export type BillingType = (typeof BILLING_TYPES)[number];
export type BillingFrequency = (typeof BILLING_FREQUENCIES)[number];

export const DEFAULT_BILLING_TYPE: StoredBillingType = 'time_and_materials';
export const DEFAULT_BILLING_FREQUENCY: BillingFrequency = 'monthly';

// Billing frequency is independent of billing type: both "A misura" (time_and_materials)
// and "Canone" (retainer) tasks/projects may bill monthly or one-time. This only coalesces
// a missing value to the default.
export const normalizeBillingFrequency = (
  frequency: BillingFrequency | null | undefined,
): BillingFrequency => frequency ?? DEFAULT_BILLING_FREQUENCY;

export const normalizeStoredBillingType = (
  billingType: BillingType | null | undefined,
): StoredBillingType => (billingType === 'retainer' ? 'retainer' : DEFAULT_BILLING_TYPE);

// Match NUMERIC(..., 2) on both inputs, including unsaved task drafts.
// The product in hundredths of a cent can exceed Number.MAX_SAFE_INTEGER.
const hundredths = (value: number) => {
  const scaled = Math.round(roundCurrency(value) * 100);
  return Number.isSafeInteger(scaled) ? BigInt(scaled) : 0n;
};

export const computeDurationAmount = (duration: number, rate: number): number => {
  const product = hundredths(duration) * hundredths(rate);
  return Number((product + (product < 0n ? -50n : 50n)) / 100n) / 100;
};

// Compute the cost of a single time entry as `duration * hourlyCost`, rounded to the
// invoice currency precision so totals line up with what the UI renders. Used by
// `entriesRepo.mapBuilderRow` / `mapRawRow` to surface `cost` on read instead of storing
// it - hourly_cost can move retroactively (HR cost changes) but historical entries should
// keep showing the cost at the time the entry was logged, which is what we already store
// per row in `time_entries.hourly_cost`.
export const computeEntryCost = (durationHours: number, hourlyCost: number): number => {
  // Preserve finer inputs supplied by callers before persistence.
  if (
    hourlyCost !== Math.round(hourlyCost * 100) / 100 ||
    durationHours !== Math.round(durationHours * 100) / 100
  ) {
    return roundCurrency(durationHours * hourlyCost);
  }
  return computeDurationAmount(durationHours, hourlyCost);
};
