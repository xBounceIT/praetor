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

  // PUT returns a full row without a revision. Order writes for the same
  // supplier in this app so an older response cannot replace a newer snapshot.
  let pending = new Map<string, Promise<Supplier>>();
  const resetUpdates = () => {
    pending = new Map();
  };

  const update = async (id: string, updates: Partial<Supplier>) => {
    const queue = pending;
    const previous = queue.get(id);
    const save = async () => {
      if (queue !== pending) throw new Error('Supplier update cancelled');
      const updated = await api.suppliers.update(id, updates);
      if (queue === pending) {
        setSuppliers((prev) => prev.map((s) => (s.id === id ? updated : s)));
      }
      return updated;
    };
    // Each intent retains its own expected values, even if the prior save failed.
    const request = previous ? previous.then(save, save) : save();
    queue.set(id, request);
    try {
      return await request;
    } catch (err) {
      if (queue === pending) console.error('Failed to update supplier:', err);
      throw err;
    } finally {
      if (queue.get(id) === request) queue.delete(id);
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

  return { add, addBulk, update, resetUpdates, delete: remove };
};
