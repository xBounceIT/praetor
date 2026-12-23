import type { ProductPackage } from '../../types';
import { fetchApi } from './client';
import { encodePathSegment } from './path';

const path = '/product-packages';
export const productPackagesApi = {
  list: () => fetchApi<ProductPackage[]>(path),
  save: ({ id, name, items }: ProductPackage) =>
    fetchApi<ProductPackage>(id ? `${path}/${encodePathSegment(id)}` : path, {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({ name, items }),
    }),
  delete: (id: string) => fetchApi<void>(`${path}/${encodePathSegment(id)}`, { method: 'DELETE' }),
};
