import type React from 'react';
import api from '../../services/api';
import type { BulkSupplierCreateInput, BulkSupplierCreateResponse, Supplier } from '../../types';

export type SupplierHandlersDeps = {
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
};

export const makeSupplierHandlers = (deps: SupplierHandlersDeps) => {
  const { setSuppliers } = deps;

  const add = async (supplierData: Partial<Supplier>) => {
    try {
      const supplier = await api.suppliers.create(supplierData);
      setSuppliers((prev) => [...prev, supplier]);
      return supplier;
    } catch (err) {
      console.error('Failed to add supplier:', err);
      throw err;
    }
  };

  const addBulk = async (
    suppliersToCreate: BulkSupplierCreateInput[],
  ): Promise<BulkSupplierCreateResponse> => {
    try {
      const response = await api.suppliers.createBulk(suppliersToCreate);
      const created = response.results.flatMap((result) =>
        result.success ? [result.supplier] : [],
      );
      if (created.length > 0) {
        setSuppliers((prev) => [...prev, ...created]);
      }
      return response;
    } catch (err) {
      console.error('Failed to add suppliers in bulk:', err);
      throw err;
    }
  };

  let sequence = 0;
  const pendingUpdates = new Set<{
    id: string;
    order: number;
    updates: Partial<Supplier>;
    acknowledged: Partial<Supplier>;
  }>();

  const update = async (id: string, updates: Partial<Supplier>) => {
    const request = { id, order: ++sequence, updates, acknowledged: {} };
    pendingUpdates.add(request);
    try {
      const updated = await api.suppliers.update(id, updates);
      // A delayed response can predate edits already confirmed in another
      // editor. Carry those fields forward, including server normalization.
      const current = { ...updated, ...request.acknowledged };
      for (const other of pendingUpdates) {
        if (other === request || other.id !== id) continue;
        for (const field of Object.keys(updates)) {
          if (field === 'expected' || Object.hasOwn(request.acknowledged, field)) continue;
          // A newer request that writes this field must use its own result.
          if (other.order > request.order && Object.hasOwn(other.updates, field)) continue;
          Object.assign(other.acknowledged, { [field]: current[field as keyof Supplier] });
        }
      }
      setSuppliers((prev) => prev.map((s) => (s.id === id ? current : s)));
      return current;
    } catch (err) {
      console.error('Failed to update supplier:', err);
      throw err;
    } finally {
      pendingUpdates.delete(request);
    }
  };

  const remove = async (id: string) => {
    try {
      await api.suppliers.delete(id);
      setSuppliers((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      console.error('Failed to delete supplier:', err);
      throw err;
    }
  };

  return { add, addBulk, update, delete: remove };
};
