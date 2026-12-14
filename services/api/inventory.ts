import type { ResaleBillingFrequency } from '@/types';
import { fetchApi } from './client';

export const placements = ['personal', 'internal', 'transferred'] as const;
export const terms = ['term', 'ongoing', 'perpetual'] as const;
export type InventoryPage = 'inventory/personal' | 'inventory/internal' | 'inventory/subscriptions';
type RecordIdentity = { id: string; version: number };
export type Purchase = {
  supplier: string | null;
  amount: number | null;
  purchasedOn: string | null;
  invoiceNumber: string | null;
  notes: string | null;
};
export type Asset = RecordIdentity &
  Purchase & {
    code: string;
    type: string;
    model: string | null;
    brand: string | null;
    serial: string | null;
    equipment: string | null;
    hasOsLicense: boolean | null;
    hasOfficeLicense: boolean | null;
    warrantyUntil: string | null;
    placement: (typeof placements)[number];
    userId: string | null;
    recipientId: string | null;
    destination: string | null;
    effectiveOn: string;
  };
export type Subscription = RecordIdentity &
  Purchase & {
    product: string;
    supplier: string;
    type: (typeof terms)[number];
    billingFrequency: ResaleBillingFrequency;
    expiresOn: string | null;
    active: boolean;
  };
export type CatalogOption = RecordIdentity & {
  kind: 'flag' | 'recipient' | 'type';
  name: string;
  active: boolean;
};
export type Person = { id: string; name: string; flagIds: string[]; enabled: boolean };
export type AssetDirectory = { assets: Asset[]; people: Person[]; catalog: CatalogOption[] };
export type PlacementEvent = Pick<
  Asset,
  'placement' | 'destination' | 'version' | 'effectiveOn'
> & {
  userName: string | null;
  assigned: boolean;
  actorName: string | null;
  automatic: boolean;
  recordedAt: string;
};

function save(path: string, { id, version, ...data }: Asset | Subscription | CatalogOption) {
  return fetchApi<{ id: string }>(`/inventory/${path}${id ? '/' + encodeURIComponent(id) : ''}`, {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(id ? { ...data, version } : data),
  });
}

export const inventoryApi = {
  assets: (signal?: AbortSignal) => fetchApi<AssetDirectory>('/inventory/assets', { signal }),
  subscriptions: (signal?: AbortSignal) =>
    fetchApi<Subscription[]>('/inventory/subscriptions', { signal }),
  history: (id: string, signal?: AbortSignal) =>
    fetchApi<PlacementEvent[]>(`/inventory/assets/${encodeURIComponent(id)}/history`, { signal }),
  saveAsset: (asset: Asset) => save('assets', asset),
  saveSubscription: (sub: Subscription) => save('subscriptions', sub),
  saveOption: (option: CatalogOption) => save('options', option),
  setFlag: (userId: string, flagId: string, enabled: boolean) =>
    fetchApi<{ enabled: boolean }>(
      `/inventory/people/${encodeURIComponent(userId)}/flags/${encodeURIComponent(flagId)}`,
      { method: 'PUT', body: JSON.stringify({ enabled }) },
    ),
};
