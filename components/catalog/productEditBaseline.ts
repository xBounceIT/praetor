import type { Product } from '../../types';

// Adopt the refreshed version only for the exact post-image of the local
// classification writes. Otherwise keep the observed version for the server CAS.
export function productEditBaseline(
  original: Product,
  predicted: Product | null,
  products: Product[],
) {
  if (!predicted || predicted.id !== original.id) return original;
  const refreshed = products.find((row) => row.id === original.id);
  if (!refreshed?.version) return original;
  for (const field of Object.keys({ ...predicted, ...refreshed }) as (keyof Product)[]) {
    if (field !== 'version' && (predicted[field] ?? null) !== (refreshed[field] ?? null))
      return original;
  }
  return refreshed;
}
