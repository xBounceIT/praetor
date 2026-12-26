import type { ResaleBillingFrequency } from '@/types';
import { fetchApi } from './client';

export const placements = ['personal', 'internal', 'transferred'] as const;
export const terms = ['term', 'ongoing', 'perpetual'] as const;
export type AssetScope = 'personal' | 'internal';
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
export type OwnAsset = Pick<
  Asset,
  'id' | 'code' | 'type' | 'brand' | 'model' | 'serial' | 'effectiveOn' | 'warrantyUntil'
> & { typeName: string };
export type OwnInventory = {
  assets: OwnAsset[];
  flags: Pick<CatalogOption, 'id' | 'name' | 'active'>[];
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
  scope?: AssetScope | null;
  name: string;
  active: boolean;
};
export type Person = {
  id: string;
  name: string;
  flagIds: string[];
  flagVersions?: Record<string, number>;
  enabled: boolean;
};
export type AssetDirectory = {
  fullVisibility?: boolean;
  assets: Asset[];
  people: Person[];
  catalog: CatalogOption[];
};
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

function save(
  path: string,
  { id, version, ...data }: Asset | Subscription | CatalogOption,
  key: string,
) {
  return fetchApi<{ id: string }>(`/inventory/${path}${id ? '/' + encodeURIComponent(id) : ''}`, {
    headers: { 'Idempotency-Key': key },
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(id ? { ...data, version } : data),
  });
}

export type ArchiveRow = {
  code: string;
  employee: string | null;
  effectiveOn: string | null;
  returnedOn: string | null;
};
export type ArchivedAsset = ArchiveRow & { id: string; recordedAt: string };
export const inventoryApi = {
  archive: (search: string, offset: number, signal: AbortSignal) => {
    const params = new URLSearchParams({ offset: String(offset), limit: '25' });
    if (search) params.set('search', search);
    return fetchApi<{ items: ArchivedAsset[]; nextOffset: number | null }>(
      '/inventory/archive?' + params,
      { signal },
    );
  },
  importArchive: (rows: ArchiveRow[], key: string) =>
    fetchApi<{ inserted: number; duplicates: number }>('/inventory/archive', {
      headers: { 'Idempotency-Key': key },
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),
  async ownAssets(signal: AbortSignal): Promise<OwnInventory> {
    const assets: OwnAsset[] = [];
    let offset = 0;
    // StandardTable filters and paginates the whole set of personal assignments.
    for (;;) {
      const page = await fetchApi<OwnInventory & { nextOffset: number | null }>(
        '/inventory/me/assets?offset=' + offset,
        { signal },
      );
      assets.push(...page.assets);
      if (page.nextOffset === null) return { assets, flags: page.flags };
      offset = page.nextOffset;
    }
  },
  assets: (scope: AssetScope, signal?: AbortSignal) =>
    fetchApi<AssetDirectory>('/inventory/assets?scope=' + scope, { signal }),
  types: (scope: AssetScope, limit: number, offset: number, signal: AbortSignal, search = '') =>
    fetchApi<{ items: CatalogOption[]; total: number }>(
      `/inventory/types?scope=${scope}&limit=${limit}&offset=${offset}${search ? '&search=' + encodeURIComponent(search) : ''}`,
      { signal },
    ),
  deleteType: (scope: AssetScope, { id, version }: CatalogOption, key: string) =>
    fetchApi<{ id: string }>(`/inventory/options/${encodeURIComponent(id)}`, {
      headers: { 'Idempotency-Key': key },
      method: 'DELETE',
      body: JSON.stringify({ scope, version }),
    }),
  subscriptions: (signal?: AbortSignal) =>
    fetchApi<Subscription[]>('/inventory/subscriptions', { signal }),
  history: (id: string, signal?: AbortSignal) =>
    fetchApi<PlacementEvent[]>(`/inventory/assets/${encodeURIComponent(id)}/history`, { signal }),
  saveAsset: (asset: Asset, key: string) => save('assets', asset, key),
  saveSubscription: (sub: Subscription, key: string) => save('subscriptions', sub, key),
  saveOption: (option: CatalogOption, key: string) =>
    save('options', { ...option, scope: option.scope ?? undefined }, key),
  setFlag: (userId: string, flagId: string, enabled: boolean, version: number, key: string) =>
    fetchApi<{ enabled: boolean }>(
      `/inventory/people/${encodeURIComponent(userId)}/flags/${encodeURIComponent(flagId)}`,
      {
        headers: { 'Idempotency-Key': key },
        method: 'PUT',
        body: JSON.stringify({ enabled, version }),
      },
    ),
};
