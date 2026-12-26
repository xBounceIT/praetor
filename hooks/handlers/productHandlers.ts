import type React from 'react';
import api from '../../services/api';
import type { CatalogIntent } from '../../services/api/products';
import type { Product } from '../../types';

export type ProductHandlersDeps = {
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
};

export const makeProductHandlers = (deps: ProductHandlersDeps) => {
  const { setProducts } = deps;

  const add = async (productData: Partial<Product>, intent?: CatalogIntent) => {
    try {
      const product = await api.products.create(productData, ...(intent ? [intent] : []));
      setProducts((prev) => (prev.some((p) => p.id === product.id) ? prev : [...prev, product]));
    } catch (err) {
      console.error('Failed to add product:', err);
      throw err;
    }
  };

  const update = async (id: string, updates: Partial<Product>, intent?: CatalogIntent) => {
    try {
      const updated = await api.products.update(id, updates, ...(intent ? [intent] : []));
      setProducts((prev) => prev.map((p) => (p.id === id ? updated : p)));
    } catch (err) {
      console.error('Failed to update product:', err);
      throw err;
    }
  };

  const remove = async (id: string, intent?: CatalogIntent) => {
    try {
      await api.products.delete(id, ...(intent ? [intent] : []));
      setProducts((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      console.error('Failed to delete product:', err);
      throw err;
    }
  };

  const createInternalCategory = async (
    categoryData: { name: string; type: string },
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.createInternalCategory(categoryData, ...(intent ? [intent] : []));
    } catch (err) {
      console.error('Failed to create internal category:', err);
      throw err;
    }
  };

  const updateInternalCategory = async (
    id: string,
    updates: Partial<{ name: string }>,
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.updateInternalCategory(id, updates, ...(intent ? [intent] : []));
      const updatedProducts = await api.products.list();
      setProducts(updatedProducts);
    } catch (err) {
      console.error('Failed to update internal category:', err);
      throw err;
    }
  };

  const deleteInternalCategory = async (id: string, intent?: CatalogIntent) => {
    try {
      await api.products.deleteInternalCategory(id, ...(intent ? [intent] : []));
      const updatedProducts = await api.products.list();
      setProducts(updatedProducts);
    } catch (err) {
      console.error('Failed to delete internal category:', err);
      throw err;
    }
  };

  const createInternalSubcategory = async (
    subcategoryData: {
      name: string;
      type: string;
      category: string;
    },
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.createInternalSubcategory(subcategoryData, ...(intent ? [intent] : []));
    } catch (err) {
      console.error('Failed to create internal subcategory:', err);
      throw err;
    }
  };

  const renameInternalSubcategory = async (
    oldName: string,
    newName: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.renameInternalSubcategory(
        oldName,
        newName,
        type,
        category,
        ...(intent ? [intent] : []),
      );
      const updatedProducts = await api.products.list();
      setProducts(updatedProducts);
    } catch (err) {
      console.error('Failed to rename internal subcategory:', err);
      throw err;
    }
  };

  const deleteInternalSubcategory = async (
    name: string,
    type: string,
    category: string,
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.deleteInternalSubcategory(
        name,
        type,
        category,
        ...(intent ? [intent] : []),
      );
      const updatedProducts = await api.products.list();
      setProducts(updatedProducts);
    } catch (err) {
      console.error('Failed to delete internal subcategory:', err);
      throw err;
    }
  };

  const createProductType = async (
    typeData: { name: string; costUnit: Product['costUnit'] },
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.createProductType(typeData, ...(intent ? [intent] : []));
    } catch (err) {
      console.error('Failed to create product type:', err);
      throw err;
    }
  };

  const updateProductType = async (
    id: string,
    updates: Partial<{ name: string; costUnit: Product['costUnit'] }>,
    intent?: CatalogIntent,
  ) => {
    try {
      await api.products.updateProductType(id, updates, ...(intent ? [intent] : []));
      const updatedProducts = await api.products.list();
      setProducts(updatedProducts);
    } catch (err) {
      console.error('Failed to update product type:', err);
      throw err;
    }
  };

  const deleteProductType = async (id: string, intent?: CatalogIntent) => {
    try {
      await api.products.deleteProductType(id, ...(intent ? [intent] : []));
    } catch (err) {
      console.error('Failed to delete product type:', err);
      throw err;
    }
  };

  return {
    add,
    update,
    delete: remove,
    createInternalCategory,
    updateInternalCategory,
    deleteInternalCategory,
    createInternalSubcategory,
    renameInternalSubcategory,
    deleteInternalSubcategory,
    createProductType,
    updateProductType,
    deleteProductType,
  };
};
