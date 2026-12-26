import { ApiError } from '@/services/api/client';
import type { Asset, AssetDirectory, InventoryPage, Subscription } from '@/services/api/inventory';
import { addDaysToDateOnly, getLocalDateString } from './date';
import { roundCurrency } from './numbers';

const expiryCutoff = (today: string) => addDaysToDateOnly(today, 30);

export function expiryBucket(date: string | null, today = getLocalDateString(), cutoff?: string) {
  if (!date) return 'none';
  if (date < today) return 'expired';
  return date <= (cutoff ?? expiryCutoff(today)) ? 'soon' : 'later';
}

export function assetMetrics(
  assets: readonly Pick<Asset, 'userId' | 'placement' | 'warrantyUntil'>[],
  personal: boolean,
  today = getLocalDateString(),
) {
  const cutoff = expiryCutoff(today);
  let placementCount = 0;
  let soon = 0;
  let expired = 0;
  for (const asset of assets) {
    if (personal ? !asset.userId : asset.placement === 'transferred') placementCount++;
    const bucket = expiryBucket(asset.warrantyUntil, today, cutoff);
    if (bucket === 'soon') soon++;
    if (bucket === 'expired') expired++;
  }
  return { placementCount, soon, expired };
}

// Keep billed amounts in their original cadence. Unknown is not zero.
export function subscriptionCosts(rows: Subscription[]) {
  const totals: Record<Subscription['billingFrequency'], number | null> = {
    one_time: null,
    monthly: null,
    quarterly: null,
    annual: null,
  };
  for (const { active, billingFrequency, amount } of rows) {
    if (active && amount !== null)
      totals[billingFrequency] = roundCurrency((totals[billingFrequency] ?? 0) + amount);
  }
  return totals;
}

export function saveError(error: unknown) {
  const code = error instanceof ApiError ? error.errorCode : undefined;
  return code === 'typeInUse' || code === 'duplicate' || code === 'ineligible' || code === 'stale'
    ? code
    : 'saveError';
}

const blank = {
  id: '',
  version: 0,
  supplier: '',
  purchasedOn: null,
  invoiceNumber: null,
  amount: null,
  notes: null,
};
export function newItem(view: InventoryPage, directory: AssetDirectory): Asset | Subscription {
  if (view === 'inventory/subscriptions')
    return {
      ...blank,
      product: '',
      type: 'ongoing',
      billingFrequency: 'monthly',
      expiresOn: null,
      active: true,
    };
  const personal = view === 'inventory/personal';
  const types = directory.catalog.filter(
    (o) => o.kind === 'type' && o.scope === (personal ? 'personal' : 'internal') && o.active,
  );
  const type = types.find((o) => o.id === (personal ? 'pc' : 'server')) ?? types[0];
  return {
    ...blank,
    code: '',
    type: type?.id ?? '',
    brand: null,
    model: null,
    serial: null,
    equipment: null,
    hasOsLicense: null,
    hasOfficeLicense: null,
    warrantyUntil: null,
    placement: personal ? 'personal' : 'internal',
    userId: null,
    recipientId: null,
    destination: null,
    effectiveOn: getLocalDateString(),
  };
}
