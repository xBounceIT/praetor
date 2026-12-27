import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';

const apiMocks = {
  suppliersCreate: mock((data: unknown): Promise<unknown> =>
    Promise.resolve({ id: 's-new', ...(data as object) }),
  ),
  suppliersCreateBulk: mock((_data: unknown): Promise<unknown> =>
    Promise.resolve({ summary: { total: 0, succeeded: 0, failed: 0 }, results: [] }),
  ),
  suppliersUpdate: mock((id: string, updates: unknown): Promise<unknown> =>
    Promise.resolve({ id, ...(updates as object) }),
  ),
  suppliersDelete: mock((_id: string): Promise<void> => Promise.resolve()),
};

mock.module('../../services/api', () => ({
  default: {
    suppliers: {
      create: (data: unknown) => apiMocks.suppliersCreate(data),
      createBulk: (data: unknown) => apiMocks.suppliersCreateBulk(data),
      update: (id: string, updates: unknown) => apiMocks.suppliersUpdate(id, updates),
      delete: (id: string) => apiMocks.suppliersDelete(id),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const { makeSupplierHandlers } = await import('../../hooks/handlers/supplierHandlers');

type SupplierLike = { id: string; name?: string };

const makeStubSetter = <T>(initial: T[]) => {
  let value = initial;
  const setter = (updater: T[] | ((prev: T[]) => T[])) => {
    value = typeof updater === 'function' ? (updater as (prev: T[]) => T[])(value) : updater;
  };
  return {
    setter: setter as never,
    get: () => value,
  };
};

const silenceConsole = () => {
  const original = console.error;
  console.error = mock(() => {}) as unknown as typeof console.error;
  return () => {
    console.error = original;
  };
};

describe('makeSupplierHandlers', () => {
  beforeEach(() => {
    for (const m of Object.values(apiMocks)) m.mockClear();
  });

  afterEach(() => {
    for (const m of Object.values(apiMocks)) m.mockReset();
  });

  test('add appends supplier to list', async () => {
    apiMocks.suppliersCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 's-new', ...(data as object) }),
    );
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const created = await handlers.add({ name: 'Acme' });
    expect(created).toEqual({ id: 's-new', name: 'Acme' });
    expect(apiMocks.suppliersCreate).toHaveBeenCalledWith({ name: 'Acme' });
    expect(suppliers.get()).toEqual([{ id: 's1' }, { id: 's-new', name: 'Acme' }]);
  });

  test('add rethrows api error and keeps suppliers list unchanged', async () => {
    apiMocks.suppliersCreate.mockImplementation(() => Promise.reject(new Error('boom')));
    const suppliers = makeStubSetter<SupplierLike>([]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const restore = silenceConsole();
    try {
      await expect(handlers.add({ name: 'Acme' } as never)).rejects.toThrow('boom');
      expect(suppliers.get()).toEqual([]);
    } finally {
      restore();
    }
  });

  test('addBulk appends successful suppliers and preserves ordered per-row results', async () => {
    apiMocks.suppliersCreateBulk.mockResolvedValue({
      summary: { total: 3, succeeded: 2, failed: 1 },
      results: [
        { index: 0, success: true, supplier: { id: 's2', name: 'Alpha' } },
        { index: 1, success: false, errors: [{ code: 'duplicate', message: 'Duplicate' }] },
        { index: 2, success: true, supplier: { id: 's3', name: 'Gamma' } },
      ],
    });
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1', name: 'Existing' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const response = await handlers.addBulk([
      { supplierCode: 'SUP-1', name: 'Alpha', vatNumber: 'IT1' },
      { supplierCode: 'SUP-2', name: 'Beta', vatNumber: 'IT2' },
      { supplierCode: 'SUP-3', name: 'Gamma', vatNumber: 'IT3' },
    ]);

    expect(apiMocks.suppliersCreateBulk).toHaveBeenCalledTimes(1);
    expect(response.results.map((result) => result.index)).toEqual([0, 1, 2]);
    expect(suppliers.get()).toEqual([
      { id: 's1', name: 'Existing' },
      { id: 's2', name: 'Alpha' },
      { id: 's3', name: 'Gamma' },
    ]);
  });

  test('update replaces matching supplier', async () => {
    apiMocks.suppliersUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, ...(updates as object) }),
    );
    const suppliers = makeStubSetter<SupplierLike>([
      { id: 's1', name: 'Old' },
      { id: 's2', name: 'B' },
    ]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const updated = await handlers.update('s1', { name: 'New' });
    expect(updated).toEqual({ id: 's1', name: 'New' });
    expect(suppliers.get()[0]).toEqual({ id: 's1', name: 'New' });
    expect(suppliers.get()[1]).toEqual({ id: 's2', name: 'B' });
  });

  test('keeps a newer server snapshot after another tab edits a previously saved field', async () => {
    const original = {
      id: 's1',
      name: 'Synthetic',
      supplierCode: 'OLD/04',
      notes: 'old',
      paymentTerms: '30',
    };
    const suppliers = makeStubSetter([original]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });
    const first = Promise.withResolvers<typeof original>();
    const latest = { ...original, notes: 'first', paymentTerms: '90' };
    apiMocks.suppliersUpdate.mockReturnValueOnce(first.promise).mockResolvedValueOnce(latest);
    const pending = handlers.update(original.id, { paymentTerms: '60' });
    const edit = { notes: 'first ', expected: { notes: 'old' } };
    const next = handlers.update(original.id, edit);
    first.resolve({ ...original, paymentTerms: '60' });
    await pending;
    expect(await next).toEqual(latest);
    expect(suppliers.get()).toEqual([latest]);
    expect(apiMocks.suppliersUpdate).toHaveBeenLastCalledWith(original.id, edit);
  });

  test('orders three saves per supplier without delaying a different row', async () => {
    const original = { id: 's1', name: 'Synthetic', notes: 'old', paymentTerms: '30' };
    const other = { ...original, id: 's2' };
    const suppliers = makeStubSetter([original, other]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });
    const first = Promise.withResolvers<typeof original>();
    const second = { ...original, notes: 'first', paymentTerms: '60' };
    const third = { ...second, notes: 'third' };
    const independent = { ...other, notes: 'other' };
    apiMocks.suppliersUpdate
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(independent)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(third);
    const pending = handlers.update(original.id, { notes: 'first' });
    const next = handlers.update(original.id, { paymentTerms: '60' });
    const last = handlers.update(original.id, { notes: 'third' });
    expect(apiMocks.suppliersUpdate).toHaveBeenCalledTimes(1);
    expect(await handlers.update(other.id, { notes: 'other' })).toEqual(independent);
    first.resolve({ ...original, notes: 'first' });
    await pending;
    expect(await next).toEqual(second);
    expect(await last).toEqual(third);
    expect(suppliers.get()).toEqual([third, independent]);
  });

  test('a rejected save does not swallow or retry a separate queued intent', async () => {
    const handlers = makeSupplierHandlers({
      setSuppliers: makeStubSetter<SupplierLike>([]).setter,
    });
    const first = Promise.withResolvers<unknown>();
    const accepted = { id: 's1', name: 'Synthetic', notes: 'later' };
    apiMocks.suppliersUpdate.mockReturnValueOnce(first.promise).mockResolvedValueOnce(accepted);
    const restore = silenceConsole();
    try {
      const failed = handlers.update('s1', { name: 'stale' });
      const next = handlers.update('s1', { notes: 'later' });
      first.reject(new Error('Conflict'));
      await expect(failed).rejects.toThrow('Conflict');
      expect(await next).toEqual(accepted);
      expect(apiMocks.suppliersUpdate).toHaveBeenCalledTimes(2);
      expect(apiMocks.suppliersUpdate).toHaveBeenLastCalledWith('s1', { notes: 'later' });
    } finally {
      restore();
    }
  });

  test('reset discards pending results and cancels unsent updates', async () => {
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });
    const first = Promise.withResolvers<unknown>();
    apiMocks.suppliersUpdate.mockReturnValueOnce(first.promise);
    const pending = handlers.update('s1', { notes: 'old' });
    const queued = handlers.update('s1', { paymentTerms: '60' });
    handlers.resetUpdates();
    first.resolve({ id: 's1', notes: 'old' });
    await pending;
    await expect(queued).rejects.toThrow('cancelled');
    expect(suppliers.get()).toEqual([{ id: 's1' }]);
    expect(apiMocks.suppliersUpdate).toHaveBeenCalledTimes(1);
  });

  test('update rethrows api error and keeps supplier unchanged', async () => {
    apiMocks.suppliersUpdate.mockImplementation(() => Promise.reject(new Error('nope')));
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1', name: 'Old' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const restore = silenceConsole();
    try {
      await expect(handlers.update('s1', { name: 'X' } as never)).rejects.toThrow('nope');
      expect(suppliers.get()).toEqual([{ id: 's1', name: 'Old' }]);
    } finally {
      restore();
    }
  });

  test('delete removes matching supplier', async () => {
    apiMocks.suppliersDelete.mockImplementation(() => Promise.resolve());
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1' }, { id: 's2' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    await handlers.delete('s1');
    expect(apiMocks.suppliersDelete).toHaveBeenCalledWith('s1');
    expect(suppliers.get()).toEqual([{ id: 's2' }]);
  });

  test('delete rethrows api error and keeps supplier in list', async () => {
    apiMocks.suppliersDelete.mockImplementation(() => Promise.reject(new Error('fail')));
    const suppliers = makeStubSetter<SupplierLike>([{ id: 's1' }]);
    const handlers = makeSupplierHandlers({ setSuppliers: suppliers.setter });

    const restore = silenceConsole();
    try {
      await expect(handlers.delete('s1')).rejects.toThrow('fail');
      expect(suppliers.get()).toEqual([{ id: 's1' }]);
    } finally {
      restore();
    }
  });
});
