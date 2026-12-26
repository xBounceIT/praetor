import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { toastMock } from '../helpers/toastMock';

const apiMocks = {
  entriesCreate: mock((data: unknown): Promise<unknown> =>
    Promise.resolve({ id: 'e-new', createdAt: 1000, ...(data as object) }),
  ),
  entriesUpdate: mock((id: string, updates: unknown): Promise<unknown> =>
    Promise.resolve({ id, ...(updates as object) }),
  ),
  entriesDelete: mock((_id: string): Promise<void> => Promise.resolve()),
};

const toastErrorMock = mock((_message: string) => {});

mock.module('../../utils/toast', () =>
  toastMock({
    toastError: (message: string) => toastErrorMock(message),
  }),
);

mock.module('../../services/api', () => ({
  default: {
    entries: {
      create: (data: unknown) => apiMocks.entriesCreate(data),
      update: (id: string, updates: unknown) => apiMocks.entriesUpdate(id, updates),
      delete: (id: string) => apiMocks.entriesDelete(id),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const { makeEntryHandlers } = await import('../../hooks/handlers/entryHandlers');

type EntryLike = {
  id: string;
  createdAt: number;
  userId?: string;
  hourlyCost?: number;
  task?: string;
};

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
  const originalError = console.error;
  console.error = mock(() => {}) as unknown as typeof console.error;
  toastErrorMock.mockClear();
  return () => {
    console.error = originalError;
  };
};

describe('makeEntryHandlers', () => {
  beforeEach(() => {
    for (const m of Object.values(apiMocks)) m.mockClear();
  });

  afterEach(() => {
    for (const m of Object.values(apiMocks)) m.mockReset();
  });

  test('add returns early when no current user', async () => {
    const entries = makeStubSetter<EntryLike>([]);
    const handlers = makeEntryHandlers({
      currentUser: null,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    await handlers.add({ task: 'no-op' } as never);
    expect(apiMocks.entriesCreate).not.toHaveBeenCalled();
    expect(entries.get()).toEqual([]);
  });

  test('add prepends created entry using viewingUserId override without client-side cost', async () => {
    apiMocks.entriesCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'e-new', createdAt: 1000, ...(data as object) }),
    );
    const entries = makeStubSetter<EntryLike>([{ id: 'e1', createdAt: 500 }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u-current', costPerHour: 50 } as never,
      viewingUserId: 'u-viewing',
      setEntries: entries.setter,
    });

    await handlers.add({ task: 'work' } as never);

    const callArg = apiMocks.entriesCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.userId).toBe('u-viewing');
    expect(callArg).not.toHaveProperty('hourlyCost');
    expect(callArg.task).toBe('work');
    expect(entries.get()).toHaveLength(2);
    expect(entries.get()[0].id).toBe('e-new');
  });

  test('add falls back to currentUser id when viewingUserId is empty', async () => {
    apiMocks.entriesCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'e-new', createdAt: 1, ...(data as object) }),
    );
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u-current', costPerHour: 0 } as never,
      viewingUserId: '',
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({ task: 'work' } as never);
    const callArg = apiMocks.entriesCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.userId).toBe('u-current');
    expect(callArg).not.toHaveProperty('hourlyCost');
  });

  test('add swallows errors and surfaces via toast', async () => {
    apiMocks.entriesCreate.mockImplementation(() => Promise.reject(new Error('boom')));
    const entries = makeStubSetter<EntryLike>([{ id: 'e1', createdAt: 1 }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u', costPerHour: 10 } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    const restore = silenceConsole();
    try {
      await handlers.add({ task: 'fail' } as never);
      expect(entries.get()).toEqual([{ id: 'e1', createdAt: 1 }]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect((toastErrorMock.mock.calls[0]?.[0] as string) ?? '').toContain(
        'Failed to add time entry',
      );
    } finally {
      restore();
    }
  });

  test('add replaces an existing local entry when create returns the same id', async () => {
    apiMocks.entriesCreate.mockImplementation((data: unknown) =>
      Promise.resolve({
        id: 'e-ph',
        createdAt: 200,
        isPlaceholder: false,
        ...(data as object),
      }),
    );
    const entries = makeStubSetter<EntryLike>([
      { id: 'e-ph', createdAt: 50, task: 'stub' },
      { id: 'e-other', createdAt: 40, task: 'other' },
    ]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u1' } as never,
      viewingUserId: 'u1',
      setEntries: entries.setter,
    });

    await handlers.add({ task: 'updated' } as never);

    expect(entries.get()).toEqual([
      expect.objectContaining({ id: 'e-ph', task: 'updated', createdAt: 200 }),
      { id: 'e-other', createdAt: 40, task: 'other' },
    ]);
  });

  test('addBulk returns early when no current user', async () => {
    const entries = makeStubSetter<EntryLike>([]);
    const handlers = makeEntryHandlers({
      currentUser: null,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    await handlers.addBulk([{ task: 'a' } as never]);
    expect(apiMocks.entriesCreate).not.toHaveBeenCalled();
  });

  test('addBulk creates entries sequentially to avoid server serialization conflicts', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    apiMocks.entriesCreate.mockImplementation(async (data: unknown) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return { id: `e-new-${maxInFlight}`, createdAt: 1, ...(data as object) };
    });
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u1', costPerHour: 25 } as never,
      viewingUserId: 'u2',
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.addBulk([
      { task: 'a' } as never,
      { task: 'b' } as never,
      { task: 'c' } as never,
    ]);

    expect(maxInFlight).toBe(1);
    expect(apiMocks.entriesCreate).toHaveBeenCalledTimes(3);
  });

  test('addBulk creates and prepends sorted by createdAt desc', async () => {
    let counter = 0;
    apiMocks.entriesCreate.mockImplementation((data: unknown) => {
      counter += 1;
      return Promise.resolve({
        id: `e-new-${counter}`,
        createdAt: counter * 100,
        ...(data as object),
      });
    });
    const entries = makeStubSetter<EntryLike>([{ id: 'e0', createdAt: 50 }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u1', costPerHour: 25 } as never,
      viewingUserId: 'u2',
      setEntries: entries.setter,
    });

    await handlers.addBulk([{ task: 'a' } as never, { task: 'b' } as never]);

    expect(apiMocks.entriesCreate).toHaveBeenCalledTimes(2);
    for (const call of apiMocks.entriesCreate.mock.calls) {
      expect(call[0] as Record<string, unknown>).not.toHaveProperty('hourlyCost');
    }
    const result = entries.get();
    expect(result.map((e) => e.createdAt)).toEqual([200, 100, 50]);
  });

  test('addBulk swallows errors', async () => {
    apiMocks.entriesCreate.mockImplementation(() => Promise.reject(new Error('boom')));
    const entries = makeStubSetter<EntryLike>([]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u', costPerHour: 0 } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    const restore = silenceConsole();
    try {
      await handlers.addBulk([{ task: 'a' } as never]);
      expect(entries.get()).toEqual([]);
    } finally {
      restore();
    }
  });

  test('addBulk merges successfully created entries even if some fail', async () => {
    let counter = 0;
    apiMocks.entriesCreate.mockImplementation((_data: unknown) => {
      counter += 1;
      if (counter === 2) return Promise.reject(new Error('boom'));
      return Promise.resolve({ id: `e-new-${counter}`, createdAt: counter * 100 });
    });
    const entries = makeStubSetter<EntryLike>([{ id: 'e0', createdAt: 50 }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u1', costPerHour: 25 } as never,
      viewingUserId: 'u2',
      setEntries: entries.setter,
    });

    const restore = silenceConsole();
    try {
      await handlers.addBulk([
        { task: 'a' } as never,
        { task: 'b' } as never,
        { task: 'c' } as never,
      ]);
      expect(apiMocks.entriesCreate).toHaveBeenCalledTimes(3);
      const ids = entries.get().map((e) => e.id);
      expect(ids).toContain('e-new-1');
      expect(ids).toContain('e-new-3');
      expect(ids).toContain('e0');
      expect(ids).not.toContain('e-new-2');
    } finally {
      restore();
    }
  });

  test('addBulk replaces an existing local entry when create returns the same id', async () => {
    apiMocks.entriesCreate.mockImplementation((data: unknown) =>
      Promise.resolve({
        id: 'e-ph',
        createdAt: 200,
        isPlaceholder: false,
        ...(data as object),
      }),
    );
    const entries = makeStubSetter<EntryLike>([
      { id: 'e-ph', createdAt: 50, task: 'stub' },
      { id: 'e-other', createdAt: 40, task: 'other' },
    ]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u1' } as never,
      viewingUserId: 'u1',
      setEntries: entries.setter,
    });

    await handlers.addBulk([{ task: 'updated' } as never]);

    expect(entries.get()).toEqual([
      expect.objectContaining({ id: 'e-ph', task: 'updated', createdAt: 200 }),
      { id: 'e-other', createdAt: 40, task: 'other' },
    ]);
  });

  test('addBulk console.errors create failures even when silent', async () => {
    apiMocks.entriesCreate.mockImplementation(() =>
      Promise.reject(new ApiErrorStub('create failed', 500)),
    );
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u' } as never,
      viewingUserId: '',
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    const errorSpy = mock(() => {});
    const originalError = console.error;
    console.error = errorSpy as unknown as typeof console.error;
    try {
      const result = await handlers.addBulk([{ task: 'a' } as never], { silent: true });
      expect(result.failed).toHaveLength(1);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      console.error = originalError;
    }
  });

  test('delete removes matching entry', async () => {
    apiMocks.entriesDelete.mockImplementation(() => Promise.resolve());
    const entries = makeStubSetter<EntryLike>([
      { id: 'e1', createdAt: 1 },
      { id: 'e2', createdAt: 2 },
    ]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u' } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    await handlers.delete('e1');
    expect(apiMocks.entriesDelete).toHaveBeenCalledWith('e1');
    expect(entries.get()).toEqual([{ id: 'e2', createdAt: 2 }]);
  });

  test('delete propagates errors without removing the entry', async () => {
    apiMocks.entriesDelete.mockImplementation(() => Promise.reject(new Error('nope')));
    const entries = makeStubSetter<EntryLike>([{ id: 'e1', createdAt: 1 }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u' } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    const restore = silenceConsole();
    try {
      await expect(handlers.delete('e1')).rejects.toThrow('nope');
      expect(entries.get()).toEqual([{ id: 'e1', createdAt: 1 }]);
    } finally {
      restore();
    }
  });

  test('update replaces matching entry', async () => {
    apiMocks.entriesUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, createdAt: 5, ...(updates as object) }),
    );
    const entries = makeStubSetter<EntryLike>([
      { id: 'e1', createdAt: 1, task: 'A' },
      { id: 'e2', createdAt: 2, task: 'B' },
    ]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u' } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    await handlers.update('e1', { task: 'A2' } as never);
    expect(entries.get()[0]).toEqual({ id: 'e1', createdAt: 5, task: 'A2' });
    expect(entries.get()[1]).toEqual({ id: 'e2', createdAt: 2, task: 'B' });
  });

  test('update rethrows errors after logging so callers can react', async () => {
    apiMocks.entriesUpdate.mockImplementation(() => Promise.reject(new Error('boom')));
    const entries = makeStubSetter<EntryLike>([{ id: 'e1', createdAt: 1, task: 'A' }]);
    const handlers = makeEntryHandlers({
      currentUser: { id: 'u' } as never,
      viewingUserId: '',
      setEntries: entries.setter,
    });

    const restore = silenceConsole();
    try {
      await expect(handlers.update('e1', { task: 'A2' } as never)).rejects.toThrow('boom');
      expect(entries.get()).toEqual([{ id: 'e1', createdAt: 1, task: 'A' }]);
    } finally {
      restore();
    }
  });
});
