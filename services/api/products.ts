import type { Product } from '../../types';
import { fetchApi } from './client';
import { normalizeProduct } from './normalizers';

export interface InternalProductType {
  version?: string;
  id: string;
  name: string;
  costUnit: Product['costUnit'];
  createdAt?: number;
  updatedAt?: number;
  productCount: number;
  categoryCount: number;
}

export interface InternalProductCategory {
  version?: string;
  id: string;
  name: string;
  type: string;
  createdAt?: number;
  updatedAt?: number;
  productCount: number;
  costUnit: Product['costUnit'];
  hasLinkedProducts: boolean;
}

export interface InternalProductSubcategory {
  version?: string;
  name: string;
  productCount: number;
  hasLinkedProducts: boolean;
}

export type CatalogIntent = { key: string; expectedVersion?: string };
function write<T>(path: string, intent: CatalogIntent | undefined, options: RequestInit) {
  if (intent?.expectedVersion)
    path +=
      (path.includes('?') ? '&' : '?') +
      'expectedVersion=' +
      encodeURIComponent(intent.expectedVersion);
  return fetchApi<T>(
    path,
    intent ? { ...options, headers: { 'Idempotency-Key': intent.key } } : options,
  );
}

export const productsApi = {
  list: (): Promise<Product[]> =>
    fetchApi<Product[]>('/products').then((products) => products.map(normalizeProduct)),

  create: (productData: Partial<Product>, intent?: CatalogIntent): Promise<Product> =>
    write<Product>('/products', intent, {
      method: 'POST',
      body: JSON.stringify(productData),
    }).then(normalizeProduct),

  update: (id: string, updates: Partial<Product>, intent?: CatalogIntent): Promise<Product> =>
    write<Product>(`/products/${id}`, intent, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeProduct),

  delete: (id: string, intent?: CatalogIntent): Promise<void> =>
    write(`/products/${id}`, intent, { method: 'DELETE' }),

  // Product Types (User-Managed)
  listProductTypes: (): Promise<InternalProductType[]> =>
    fetchApi<InternalProductType[]>('/products/internal-types'),

  createProductType: (
    typeData: {
      name: string;
      costUnit: Product['costUnit'];
    },
    intent?: CatalogIntent,
  ): Promise<InternalProductType> =>
    write<InternalProductType>('/products/internal-types', intent, {
      method: 'POST',
      body: JSON.stringify(typeData),
    }),

  updateProductType: (
    id: string,
    updates: Partial<{ name: string; costUnit: Product['costUnit'] }>,
    intent?: CatalogIntent,
  ): Promise<InternalProductType> =>
    write<InternalProductType>(`/products/internal-types/${id}`, intent, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }),

  deleteProductType: (id: string, intent?: CatalogIntent): Promise<void> =>
    write(`/products/internal-types/${id}`, intent, { method: 'DELETE' }),

  // Internal Product Categories
  listInternalCategories: (type: string): Promise<InternalProductCategory[]> =>
    fetchApi<InternalProductCategory[]>(
      `/products/internal-categories?type=${encodeURIComponent(type)}`,
    ),

  createInternalCategory: (
    categoryData: {
      name: string;
      type: string;
    },
    intent?: CatalogIntent,
  ): Promise<InternalProductCategory> =>
    write<InternalProductCategory>('/products/internal-categories', intent, {
      method: 'POST',
      body: JSON.stringify(categoryData),
    }),

  updateInternalCategory: (
    id: string,
    updates: Partial<{ name: string }>,
    intent?: CatalogIntent,
  ): Promise<InternalProductCategory> =>
    write<InternalProductCategory>(`/products/internal-categories/${id}`, intent, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }),

  deleteInternalCategory: (id: string, intent?: CatalogIntent): Promise<void> =>
    write(`/products/internal-categories/${id}`, intent, { method: 'DELETE' }),

  // Internal Product Subcategories
  listInternalSubcategories: (
    type: string,
    category: string,
  ): Promise<InternalProductSubcategory[]> =>
    fetchApi<InternalProductSubcategory[]>(
      `/products/internal-subcategories?type=${encodeURIComponent(type)}&category=${encodeURIComponent(category)}`,
    ),

  createInternalSubcategory: (
    subcategoryData: {
      name: string;
      type: string;
      category: string;
    },
    intent?: CatalogIntent,
  ): Promise<InternalProductSubcategory> =>
    write<InternalProductSubcategory>('/products/internal-subcategories', intent, {
      method: 'POST',
      body: JSON.stringify(subcategoryData),
    }),

  renameInternalSubcategory: (
    oldName: string,
    newName: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ): Promise<InternalProductSubcategory> =>
    write<InternalProductSubcategory>(
      `/products/internal-subcategories/${encodeURIComponent(oldName)}`,
      intent,
      {
        method: 'PUT',
        body: JSON.stringify({ newName, type, category }),
      },
    ),

  deleteInternalSubcategory: (
    name: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ): Promise<void> =>
    write(
      `/products/internal-subcategories/${encodeURIComponent(name)}?type=${encodeURIComponent(type)}&category=${encodeURIComponent(category)}`,
      intent,
      { method: 'DELETE' },
    ),
};
