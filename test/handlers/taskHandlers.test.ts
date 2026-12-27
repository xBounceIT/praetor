import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';

const apiMocks = {
  tasksList: mock(async (): Promise<unknown[]> => []),
  tasksUpdate: mock((id: string, updates: unknown, _key?: string): Promise<unknown> =>
    Promise.resolve({ id, name: 'task', projectId: 'p1', ...(updates as object) }),
  ),
  stopRecurring: mock((..._args: unknown[]) => Promise.resolve()),
  entriesBulkDelete: mock((..._args: unknown[]): Promise<void> => Promise.resolve()),
};

mock.module('../../services/api', () => ({
  default: {
    tasks: {
      list: () => apiMocks.tasksList(),
      update: (...args: Parameters<typeof apiMocks.tasksUpdate>) => apiMocks.tasksUpdate(...args),
    },
    entries: {
      stopRecurring: apiMocks.stopRecurring,
      bulkDelete: (...args: unknown[]) => apiMocks.entriesBulkDelete(...args),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const { createTaskUpdateQueueState, makeTaskHandlers } =
  await import('../../hooks/handlers/taskHandlers');

type TaskLike = {
  id: string;
  name: string;
  projectId: string;
  expectedEffort?: number;
  revenue?: number;
  isRecurring?: boolean;
  recurrencePattern?: string;
  recurrenceStart?: string;
  recurrenceEnd?: string;
  recurrenceDuration?: number;
};
type EntryLike = {
  id: string;
  projectId: string;
  task: string;
  isPlaceholder?: boolean;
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

const deferValue = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  Object.values(apiMocks).forEach((m) => {
    m.mockClear();
  });
});

afterEach(() => {
  Object.values(apiMocks).forEach((m) => {
    m.mockReset();
  });
});

describe('makeTaskHandlers.update', () => {
  test('chains confirmed inline edits, coalesces repeats and preserves the form snapshot', async () => {
    const tasks = makeStubSetter([{ id: 't1', name: 'A', projectId: 'p1', version: 'v1' }]);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: () => {},
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });
    let seq = 1;
    apiMocks.tasksUpdate.mockImplementation(async () => ({
      ...tasks.get()[0],
      version: 'v' + ++seq,
    }));
    await Promise.all([
      handlers.update('t1', { name: 'B' }),
      handlers.update('t1', { name: 'B' }),
      handlers.update('t1', { revenue: 1 }),
      handlers.update('t1', { description: 'C', version: 'v1' }, 'form'),
    ]);
    expect(apiMocks.tasksUpdate.mock.calls.map(([, patch]) => patch)).toEqual([
      { name: 'B', version: 'v1' },
      { revenue: 1, version: 'v2' },
      { description: 'C', version: 'v1' },
    ]);
    expect(new Set(apiMocks.tasksUpdate.mock.calls.map((call) => call[2])).size).toBe(3);
  });

  test('serializes same-task revenue edits so the latest value wins locally and on the server', async () => {
    const requests: Array<{
      id: string;
      updates: Partial<TaskLike>;
      deferred: ReturnType<typeof deferValue<TaskLike>>;
    }> = [];
    apiMocks.tasksUpdate.mockImplementation((id: string, updates: unknown) => {
      const deferred = deferValue<TaskLike>();
      requests.push({ id, updates: updates as Partial<TaskLike>, deferred });
      return deferred.promise;
    });
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', revenue: 10 },
    ]);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: mock(() => Promise.resolve()),
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    const firstUpdate = handlers.update('t1', { revenue: 100 });
    const secondUpdate = handlers.update('t1', { revenue: 250 });
    await Promise.resolve();

    expect(requests).toHaveLength(1);
    expect(requests[0].updates).toEqual({ revenue: 100 });

    requests[0].deferred.resolve({ id: 't1', name: 'task-A', projectId: 'p1', revenue: 100 });
    await firstUpdate;
    await Promise.resolve();

    expect(tasks.get()[0].revenue).toBe(100);
    expect(requests).toHaveLength(2);
    expect(requests[1].updates).toEqual({ revenue: 250 });

    requests[1].deferred.resolve({ id: 't1', name: 'task-A', projectId: 'p1', revenue: 250 });
    await secondUpdate;

    expect(tasks.get()[0].revenue).toBe(250);
  });

  test('keeps the last committed task value when a newer queued edit fails', async () => {
    const requests: Array<{
      updates: Partial<TaskLike>;
      deferred: ReturnType<typeof deferValue<TaskLike>>;
    }> = [];
    apiMocks.tasksUpdate.mockImplementation((_id: string, updates: unknown) => {
      const deferred = deferValue<TaskLike>();
      requests.push({ updates: updates as Partial<TaskLike>, deferred });
      return deferred.promise;
    });
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', revenue: 10 },
    ]);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: mock(() => Promise.resolve()),
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    const originalError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      const firstUpdate = handlers.update('t1', { revenue: 100 });
      const secondUpdate = handlers.update('t1', { revenue: 250 });
      await Promise.resolve();

      requests[0].deferred.resolve({ id: 't1', name: 'task-A', projectId: 'p1', revenue: 100 });
      await firstUpdate;
      await Promise.resolve();

      expect(tasks.get()[0].revenue).toBe(100);
      expect(requests).toHaveLength(2);
      expect(requests[1].updates).toEqual({ revenue: 250 });

      requests[1].deferred.reject(new Error('validation failed'));
      await secondUpdate;

      expect(tasks.get()[0].revenue).toBe(100);
    } finally {
      console.error = originalError;
    }
  });

  test('preserves queued edits for different fields on the same task', async () => {
    const requests: Array<{
      updates: Partial<TaskLike>;
      deferred: ReturnType<typeof deferValue<TaskLike>>;
    }> = [];
    apiMocks.tasksUpdate.mockImplementation((_id: string, updates: unknown) => {
      const deferred = deferValue<TaskLike>();
      requests.push({ updates: updates as Partial<TaskLike>, deferred });
      return deferred.promise;
    });
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', expectedEffort: 1, revenue: 10 },
    ]);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: mock(() => Promise.resolve()),
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    const firstUpdate = handlers.update('t1', { name: 'task-renamed' });
    const secondUpdate = handlers.update('t1', { revenue: 250 });
    const thirdUpdate = handlers.update('t1', { expectedEffort: 8 });
    await Promise.resolve();

    expect(requests).toHaveLength(1);
    expect(requests[0].updates).toEqual({ name: 'task-renamed' });

    requests[0].deferred.resolve({
      id: 't1',
      name: 'task-renamed',
      projectId: 'p1',
      expectedEffort: 1,
      revenue: 10,
    });
    await firstUpdate;
    await Promise.resolve();

    expect(requests).toHaveLength(2);
    expect(requests[1].updates).toEqual({ revenue: 250 });

    requests[1].deferred.resolve({
      id: 't1',
      name: 'task-renamed',
      projectId: 'p1',
      expectedEffort: 1,
      revenue: 250,
    });
    await secondUpdate;
    await Promise.resolve();

    expect(requests).toHaveLength(3);
    expect(requests[2].updates).toEqual({ expectedEffort: 8 });

    requests[2].deferred.resolve({
      id: 't1',
      name: 'task-renamed',
      projectId: 'p1',
      expectedEffort: 8,
      revenue: 250,
    });
    await thirdUpdate;

    expect(tasks.get()[0]).toMatchObject({
      name: 'task-renamed',
      expectedEffort: 8,
      revenue: 250,
    });
  });
});

describe('makeTaskHandlers.makeRecurring', () => {
  test('clearing only the end extends the schedule without replacing existing placeholders', async () => {
    const task = {
      id: 't1',
      name: 'task-A',
      projectId: 'p1',
      isRecurring: true,
      recurrencePattern: 'daily',
      recurrenceStart: '2026-12-28',
      recurrenceEnd: '2026-12-30',
      recurrenceDuration: 2,
    };
    apiMocks.tasksUpdate.mockResolvedValueOnce({ ...task, recurrenceEnd: undefined });
    const generate = mock(async (_taskId?: string) => true);
    const handlers = makeTaskHandlers({
      projectTasks: [task] as never,
      setProjectTasks: makeStubSetter<TaskLike>([task]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: generate,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });
    expect(await handlers.makeRecurring('t1', 'daily', '2026-12-28', undefined, 2)).toBe(true);
    expect(apiMocks.tasksUpdate).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ recurrenceEnd: null }),
    );
    expect(generate).toHaveBeenCalledWith(undefined, expect.any(Number));
  });

  test('first-time recurring: skips placeholder cleanup, updates task, regenerates', async () => {
    apiMocks.tasksUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, name: 'task-A', projectId: 'p1', ...(updates as object) }),
    );
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', isRecurring: false },
    ]);
    const entries = makeStubSetter<EntryLike>([]);
    const generateSpy = mock((_tasks?: unknown) => Promise.resolve());
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: entries.setter,
      generateRecurringEntries: generateSpy as never,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    await handlers.makeRecurring('t1', 'weekly', '2026-05-01', '2026-12-01', 8);

    expect(apiMocks.entriesBulkDelete).not.toHaveBeenCalled();
    expect(apiMocks.tasksUpdate).toHaveBeenCalledTimes(1);
    const [, updates] = apiMocks.tasksUpdate.mock.calls[0] as [string, Record<string, unknown>];
    expect(updates.isRecurring).toBe(true);
    expect(updates.recurrencePattern).toBe('weekly');
    expect(updates.recurrenceStart).toBe('2026-05-01');
    expect(updates.recurrenceEnd).toBe('2026-12-01');
    expect(updates.recurrenceDuration).toBe(8);
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  test('regenerates synchronously without a setTimeout race', async () => {
    // This test fails on the legacy `setTimeout(() => void generateRecurringEntries(), 100)`
    // implementation because the generator runs asynchronously after makeRecurring resolves.
    // After the fix, generateRecurringEntries is awaited inline.
    apiMocks.tasksUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, name: 'task-A', projectId: 'p1', ...(updates as object) }),
    );
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', isRecurring: false },
    ]);
    const generateSpy = mock((_tasks?: unknown) => Promise.resolve());
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: generateSpy as never,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    await handlers.makeRecurring('t1', 'daily', '2026-05-01');

    // After the awaited makeRecurring resolves, regeneration must have already fired.
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  test('does not clobber a concurrent task add that lands during the api update await', async () => {
    // Regression: building the next list from a closed-over snapshot of
    // projectTasks would overwrite any task added/edited while the
    // api.tasks.update await was in flight. Functional updater fixes this.
    let resolveUpdate: (value: TaskLike) => void = () => {};
    apiMocks.tasksUpdate.mockImplementation(
      () =>
        new Promise<TaskLike>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'orig', projectId: 'p1', isRecurring: false },
    ]);
    const setTasks = tasks.setter as unknown as (
      updater: TaskLike[] | ((prev: TaskLike[]) => TaskLike[]),
    ) => void;
    const generateSpy = mock((_tasks?: unknown) => Promise.resolve());
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: generateSpy as never,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    const makeRecurringPromise = handlers.makeRecurring('t1', 'weekly', '2026-05-01');

    // Simulate another flow (e.g. user adds a new task) while the api call
    // is in flight. Using the functional updater is the only safe way for the
    // handler to merge updates with this concurrent change.
    setTasks((prev) => [
      ...prev,
      { id: 't2', name: 'added-concurrently', projectId: 'p1', isRecurring: false },
    ]);

    resolveUpdate({
      id: 't1',
      name: 'orig',
      projectId: 'p1',
      isRecurring: true,
      recurrencePattern: 'weekly',
    });
    await makeRecurringPromise;

    // The concurrent task must still be present; the recurring update is applied.
    const finalTasks = tasks.get();
    expect(finalTasks.length).toBe(2);
    expect(finalTasks.find((t) => t.id === 't1')?.isRecurring).toBe(true);
    expect(finalTasks.find((t) => t.id === 't2')?.name).toBe('added-concurrently');

    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  test('a rejected task update leaves existing placeholders intact', async () => {
    apiMocks.tasksUpdate.mockRejectedValueOnce(new Error('403'));
    const entries = makeStubSetter<EntryLike>([
      { id: 'e1', projectId: 'p1', task: 'A', isPlaceholder: true },
    ]);
    const generate = mock(() => Promise.resolve());
    const handlers = makeTaskHandlers({
      projectTasks: [{ id: 't1', projectId: 'p1', name: 'A', isRecurring: true }],
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: entries.setter,
      generateRecurringEntries: generate,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });
    const result = await handlers.makeRecurring('t1', 'weekly');
    expect(apiMocks.entriesBulkDelete).not.toHaveBeenCalled();
    expect(entries.get()).toHaveLength(1);
    expect(generate).not.toHaveBeenCalled();
    expect(result).toBe(false);
  });

  test('editing already-recurring task: requests atomic refresh and reports failure after update', async () => {
    apiMocks.tasksUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, name: 'task-A', projectId: 'p1', ...(updates as object) }),
    );
    const tasks = makeStubSetter<TaskLike>([
      {
        id: 't1',
        name: 'task-A',
        projectId: 'p1',
        isRecurring: true,
        recurrencePattern: 'weekly',
        recurrenceEnd: '2026-12-30',
      },
    ]);
    const generate = mock(async (_taskId?: string) => false);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: generate,
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    expect(await handlers.makeRecurring('t1', 'monthly', '2026-05-01', undefined, 4)).toBe(false);
    expect(apiMocks.entriesBulkDelete).not.toHaveBeenCalled();
    expect(apiMocks.tasksUpdate).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ recurrenceEnd: null }),
    );
    expect(generate).toHaveBeenCalledWith('t1', expect.any(Number));
    expect(tasks.get()[0].recurrencePattern).toBe('monthly');
  });

  test('falsy duration is forwarded as-is (undefined stays undefined)', async () => {
    apiMocks.tasksUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, name: 'task-A', projectId: 'p1', ...(updates as object) }),
    );
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', name: 'task-A', projectId: 'p1', isRecurring: false },
    ]);
    const handlers = makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: mock(() => Promise.resolve()),
      taskUpdateQueueState: createTaskUpdateQueueState(),
    });

    await handlers.makeRecurring('t1', 'daily');

    const [, updates] = apiMocks.tasksUpdate.mock.calls[0] as [string, Record<string, unknown>];
    expect(updates.recurrenceDuration).toBeUndefined();
    expect(updates.recurrenceEnd).toBeUndefined();
    // recurrenceStart defaults to today (YYYY-MM-DD shape) when omitted.
    expect(updates.recurrenceStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

test('stopping a schedule reconciles legacy entries with the server and preserves ID siblings', async () => {
  const task = { id: 't2', projectId: 'p1', name: 'Dev', isRecurring: true };
  const base = { projectId: 'p1', task: 'Dev', isPlaceholder: true };
  const entries = makeStubSetter([
    { ...base, id: 'legacy', taskId: null },
    { ...base, id: 'sibling', taskId: 't1' },
    { ...base, id: 'target', taskId: 't2' },
  ]);
  const reconcileLegacyEntries = mock(() => {});
  const handlers = makeTaskHandlers({
    projectTasks: [task] as never,
    setProjectTasks: makeStubSetter([task]).setter,
    setEntries: entries.setter,
    generateRecurringEntries: mock(() => {}),
    taskUpdateQueueState: createTaskUpdateQueueState(),
    reconcileLegacyEntries,
  });
  apiMocks.stopRecurring.mockRejectedValueOnce(new Error('Denied'));
  expect(await handlers.recurringAction('t2', 'stop', 'revision', 'key')).toBe(false);
  expect(reconcileLegacyEntries).not.toHaveBeenCalled();
  expect(await handlers.recurringAction('t2', 'stop', 'revision', 'key')).toBe(true);
  expect(apiMocks.stopRecurring).toHaveBeenCalledWith('t2', 'stop', 'revision', 'key');
  expect(entries.get().map((entry) => entry.id)).toEqual(['legacy', 'sibling', 'target']);
  expect(reconcileLegacyEntries).toHaveBeenCalledTimes(1);
});

test('inline queue follows its intermediate render but never rebases an unrelated revision', async () => {
  const tasks = makeStubSetter([{ id: 't1', name: 'A', projectId: 'p1', version: 'v1' }]);
  const queue = createTaskUpdateQueueState();
  const render = () =>
    makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: () => {},
      taskUpdateQueueState: queue,
    });
  const deferred = deferValue<unknown>();
  const task = tasks.get()[0];
  let seq = 1;
  apiMocks.tasksUpdate.mockImplementation(async () =>
    ++seq === 3 ? deferred.promise : { ...task, version: 'v' + seq },
  );
  const handlers = render();
  const one = handlers.update('t1', { name: 'B' });
  const two = handlers.update('t1', { duration: 2 });
  await one;
  expect(tasks.get()[0].version).toBe('v2');
  const three = render().update('t1', { monthlyEffort: 1 });
  const stale = render().update('t1', { version: 'unrelated', revenue: 100 });
  deferred.resolve({ ...task, version: 'v3' });
  await Promise.all([two, three, stale]);
  expect(
    apiMocks.tasksUpdate.mock.calls.map(([, patch]) => (patch as { version: string }).version),
  ).toEqual(['v1', 'v2', 'v3', 'unrelated']);
});

test('a stop receipt invalidates the catalog without synthesizing the next task revision', async () => {
  const task = {
    id: 't1',
    name: 'A',
    projectId: 'p1',
    version: 'v1',
    deleteVersion: 'd1',
    isRecurring: true,
  };
  const tasks = makeStubSetter([task]);
  const reconcileLegacyEntries = mock(() => {});
  const handlers = makeTaskHandlers({
    projectTasks: tasks.get() as never,
    reconcileLegacyEntries,
    setProjectTasks: tasks.setter,
    setEntries: makeStubSetter<EntryLike>([]).setter,
    generateRecurringEntries: () => {},
    taskUpdateQueueState: createTaskUpdateQueueState(),
  });
  await handlers.recurringAction('t1', 'stop', 'revision', 'key');
  expect(reconcileLegacyEntries).toHaveBeenCalledTimes(1);
  expect(tasks.get()[0]).toEqual(task);
});

test('a draft opened during a completed request advances only across locally confirmed unrelated edits', async () => {
  const task = { id: 't1', name: 'A', projectId: 'p1', version: 'v1', deleteVersion: 'd1' };
  const tasks = makeStubSetter([task]);
  const queue = createTaskUpdateQueueState();
  const render = () =>
    makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      generateRecurringEntries: () => {},
      taskUpdateQueueState: queue,
    });
  let seq = 1;
  apiMocks.tasksUpdate.mockImplementation(async () => ({ ...task, version: 'v' + ++seq }));
  await render().update('t1', { name: 'new name', version: 'v1' });
  await render().update('t1', { notes: 'note', version: 'v1' });
  await render().update('t1', { name: 'stale', version: 'v1' });
  expect(
    apiMocks.tasksUpdate.mock.calls.map(([, patch]) => (patch as { version: string }).version),
  ).toEqual(['v1', 'v2', 'v1']);
});

test('assignment refresh updates only the deletion snapshot on the original task revision', async () => {
  const task = { id: 't1', name: 'A', projectId: 'p1', version: 'v1', deleteVersion: 'd1' };
  const tasks = makeStubSetter([task]);
  const handlers = makeTaskHandlers({
    projectTasks: tasks.get() as never,
    setProjectTasks: tasks.setter,
    setEntries: makeStubSetter<EntryLike>([]).setter,
    generateRecurringEntries: () => {},
    taskUpdateQueueState: createTaskUpdateQueueState(),
  });
  apiMocks.tasksList.mockImplementation(async () => [{ ...task, deleteVersion: 'd2' }]);
  await handlers.refreshAssignments('t1');
  expect(tasks.get()[0].deleteVersion).toBe('d2');
  apiMocks.tasksList.mockImplementation(async () => [
    { ...task, version: 'v3', deleteVersion: 'd3' },
  ]);
  await handlers.refreshAssignments('t1');
  expect(tasks.get()[0].deleteVersion).toBe('d2');
});

test('unchanged recurring rules preserve existing manual corrections without refreshing', async () => {
  const task = {
    id: 't1',
    projectId: 'p1',
    name: 'Dev',
    isRecurring: true,
    recurrencePattern: 'daily',
    recurrenceStart: '2026-10-07',
    recurrenceDuration: 2,
  };
  const generate = mock(async () => true);
  const handlers = makeTaskHandlers({
    projectTasks: [task] as never,
    setProjectTasks: makeStubSetter([task]).setter,
    setEntries: makeStubSetter<EntryLike>([]).setter,
    generateRecurringEntries: generate,
    taskUpdateQueueState: createTaskUpdateQueueState(),
  });
  expect(await handlers.makeRecurring('t1', 'daily', '2026-10-07', undefined, 2)).toBe(true);
  expect(await handlers.makeRecurring('t1', 'daily', '2026-10-07')).toBe(true);
  expect(apiMocks.tasksUpdate).not.toHaveBeenCalled();
  expect(generate).not.toHaveBeenCalled();
});

test('only the failed refresh of the same saved rule reuses its intent', async () => {
  const task = { id: 't1', projectId: 'p1', name: 'Dev', isRecurring: true };
  const state = createTaskUpdateQueueState();
  const tasks = makeStubSetter([task]);
  const generate = mock(async () => false);
  apiMocks.tasksUpdate.mockImplementation((_id: string, patch: unknown) =>
    Promise.resolve({ ...task, ...(patch as object) }),
  );
  const save = (duration: number) =>
    makeTaskHandlers({
      projectTasks: tasks.get() as never,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
      taskUpdateQueueState: state,
      generateRecurringEntries: generate,
    }).makeRecurring('t1', 'daily', '2026-10-07', undefined, duration);
  await save(2);
  await save(2);
  await save(4);
  const [first, retry, changed] = generate.mock.calls;
  expect(retry).toEqual(first);
  expect(changed).not.toEqual(first);
});

test('retries the same recurring update with the modal revision and initial key', async () => {
  const task = { id: 't1', projectId: 'p1', name: 'A', version: 'v1' };
  const updated = {
    ...task,
    isRecurring: true,
    recurrencePattern: 'daily',
    recurrenceStart: '2026-10-07',
    recurrenceDuration: 2,
    version: 'v2',
  };
  apiMocks.tasksUpdate.mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce(updated);
  const state = createTaskUpdateQueueState();
  const handlers = makeTaskHandlers({
    projectTasks: [task] as never,
    setProjectTasks: makeStubSetter([task]).setter,
    setEntries: makeStubSetter<EntryLike>([]).setter,
    generateRecurringEntries: mock(async () => true),
    taskUpdateQueueState: state,
  });
  const save = () => handlers.makeRecurring('t1', 'daily', '2026-10-07', undefined, 2, 'v1');
  expect(await save()).toBe(false);
  expect(await save()).toBe(true);
  const [first, retry] = apiMocks.tasksUpdate.mock.calls;
  expect(first[1]).toMatchObject({ version: 'v1' });
  expect(first[2]).toBeTruthy();
  expect(retry).toEqual(first);
});

describe('recurring hours use the stored decimal scale', () => {
  for (const [input, stored] of [
    [0, 0],
    [24, 24],
    [1.125, 1.13],
    [1.235, 1.24],
    [1.005, 1.01],
    [0.004, 0],
    [23.999, 24],
  ]) {
    test(`saves ${input} as ${stored} and refreshes once across equivalent submissions`, async () => {
      const task = {
        id: 't1',
        projectId: 'p1',
        name: 'Dev',
        isRecurring: true,
        version: 'v1',
        recurrenceDuration: 2,
      };
      const tasks = makeStubSetter([task]);
      const state = createTaskUpdateQueueState();
      const generate = mock(async () => true);
      apiMocks.tasksUpdate.mockImplementation(async (_id, patch) => ({
        ...task,
        ...(patch as object),
        recurrenceDuration: stored,
        version: 'v2',
      }));
      const save = (hours: number) =>
        makeTaskHandlers({
          projectTasks: tasks.get() as never,
          setProjectTasks: tasks.setter,
          setEntries: makeStubSetter<EntryLike>([]).setter,
          taskUpdateQueueState: state,
          generateRecurringEntries: generate,
        }).makeRecurring('t1', 'daily', '2026-03-29', '2026-10-25', hours);
      expect(await save(input)).toBe(true);
      expect(await save(input)).toBe(true);
      expect(apiMocks.tasksUpdate).toHaveBeenCalledTimes(1);
      expect(apiMocks.tasksUpdate.mock.calls[0][1]).toMatchObject({ recurrenceDuration: stored });
      expect(tasks.get()[0].recurrenceDuration).toBe(stored);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(generate).toHaveBeenCalledWith('t1', expect.any(Number));
    });
  }
});

test('overlapping equivalent saves share the committed refresh and reject a conflicting edit', async () => {
  const task = { id: 't1', projectId: 'p1', name: 'Dev', isRecurring: true, version: 'v1' };
  const generate = mock(async () => true);
  const handlers = makeTaskHandlers({
    projectTasks: [task] as never,
    setProjectTasks: makeStubSetter([task]).setter,
    setEntries: makeStubSetter<EntryLike>([]).setter,
    taskUpdateQueueState: createTaskUpdateQueueState(),
    generateRecurringEntries: generate,
  });
  apiMocks.tasksUpdate.mockImplementation(async (_id, patch) => ({
    ...task,
    ...(patch as object),
    version: 'v2',
  }));
  const save = (duration: number) =>
    handlers.makeRecurring('t1', 'daily', '2026-03-29', undefined, duration);
  for (const invalid of [-0.001, 24.001, Infinity, NaN]) expect(await save(invalid)).toBe(false);
  expect(await Promise.all([save(1.125), save(1.13), save(1.235)])).toEqual([true, true, false]);
  expect(apiMocks.tasksUpdate).toHaveBeenCalledTimes(1);
  expect(generate).toHaveBeenCalledTimes(1);
});
