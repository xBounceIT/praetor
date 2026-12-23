import type { ProductPackage } from '../../types';
import { fetchApi } from './client';
import { encodePathSegment } from './path';

const path = '/v2/product-packages';
export const productPackagesApi = {
  list: () => fetchApi<ProductPackage[]>(path),
  save: ({ id, name, packageCode, notes, items }: ProductPackage) =>
    fetchApi<ProductPackage>(id ? `${path}/${encodePathSegment(id)}` : path, {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({ name, packageCode: packageCode?.trim() || undefined, notes, items }),
    }),
  delete: (id: string) => fetchApi<void>(`${path}/${encodePathSegment(id)}`, { method: 'DELETE' }),
};
