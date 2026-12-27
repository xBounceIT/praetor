import type React from 'react';
import api from '../../services/api';
import { type CustomerIntent } from '../../services/api/customerIntent';
import type { Invoice } from '../../types';

export type InvoiceHandlersDeps = {
  setInvoices: React.Dispatch<React.SetStateAction<Invoice[]>>;
};

export const makeInvoiceHandlers = (deps: InvoiceHandlersDeps) => {
  const { setInvoices } = deps;

  const add = async (invoiceData: Partial<Invoice>, intent?: CustomerIntent) => {
    try {
      const invoice = await api.invoices.create(invoiceData, intent);
      setInvoices((prev) => (prev.some((i) => i.id === invoice.id) ? prev : [...prev, invoice]));
      return invoice;
    } catch (err) {
      if (intent) throw err;
      console.error('Failed to add invoice:', err);
    }
  };

  const update = async (id: string, updates: Partial<Invoice>, intent?: CustomerIntent) => {
    try {
      const updated = await api.invoices.update(id, updates, intent);
      setInvoices((prev) =>
        prev.map((i) =>
          i.id === id && (!intent?.version || intent.version === i.version) ? updated : i,
        ),
      );
      return updated;
    } catch (err) {
      if (intent) throw err;
      console.error('Failed to update invoice:', err);
    }
  };

  const remove = async (id: string, intent?: CustomerIntent) => {
    try {
      await api.invoices.delete(id, intent);
      setInvoices((prev) =>
        prev.filter((i) => i.id !== id || (!!intent?.version && intent.version !== i.version)),
      );
    } catch (err) {
      if (intent) throw err;
      console.error('Failed to delete invoice:', err);
    }
  };

  return { add, update, delete: remove };
};
