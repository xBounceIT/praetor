import type { ProductPackage } from '../../types';
import { fetchApi } from './client';
import { encodePathSegment } from './path';

const path = '/v2/product-packages';
const target = ({ id, version }: ProductPackage) =>
  `${path}/${encodePathSegment(id)}?expectedVersion=${encodeURIComponent(version ?? '')}`;
export const productPackagesApi = {
  list: (withVersion = false) =>
    fetchApi<ProductPackage[]>(withVersion ? path + '?withVersion=true' : path),
  save: (draft: ProductPackage, key: string) => {
    const { id, name, packageCode, notes, items } = draft;
    return fetchApi<ProductPackage>(id ? target(draft) : path, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ name, packageCode: packageCode?.trim() || undefined, notes, items }),
    });
  },
  delete: (row: ProductPackage, key: string) =>
    fetchApi<void>(target(row), { method: 'DELETE', headers: { 'Idempotency-Key': key } }),
};
