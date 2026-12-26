import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { toastMock } from '../helpers/toastMock';

const apiMocks = {
  projectsCreate: mock((data: unknown, _key?: string): Promise<unknown> =>
    Promise.resolve({ id: 'proj-new', ...(data as object) }),
  ),
  projectsUpdate: mock((id: string, updates: unknown, _key?: string): Promise<unknown> =>
    Promise.resolve({ id, ...(updates as object) }),
  ),
  projectsDelete: mock((_id: string, _version: string, _key: string): Promise<void> =>
    Promise.resolve(),
  ),
  tasksCreate: mock((..._args: unknown[]): Promise<unknown> =>
    Promise.resolve({ id: 'task-new', name: 'task' }),
  ),
};

const toastErrorMock = mock((_message: string) => {});

mock.module('../../utils/toast', () =>
  toastMock({
    toastError: (message: string) => toastErrorMock(message),
  }),
);

mock.module('../../services/api', () => ({
  default: {
    projects: {
      create: (data: unknown, key?: string) => apiMocks.projectsCreate(data, key),
      update: (id: string, updates: unknown, key?: string) =>
        apiMocks.projectsUpdate(id, updates, key),
      delete: (id: string, version: string, key: string) =>
        apiMocks.projectsDelete(id, version, key),
    },
    tasks: {
      list: async () => [
        { id: 'a', projectId: 'proj-new' },
        { id: 'b', projectId: 'proj-new' },
        { id: 'c', projectId: 'another' },
      ],
      create: (...args: unknown[]) => apiMocks.tasksCreate(...args),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const { makeProjectHandlers } = await import('../../hooks/handlers/projectHandlers');

type ProjectLike = { id: string; clientId: string; name?: string };
type TaskLike = { id: string; projectId: string };
type EntryLike = { id: string; projectId: string };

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

describe('makeProjectHandlers', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((m) => {
      m.mockClear();
    });
    toastErrorMock.mockClear();
  });

  afterEach(() => {
    Object.values(apiMocks).forEach((m) => {
      m.mockReset();
    });
  });

  test('add creates project with provided client and order', async () => {
    apiMocks.projectsCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'proj-new', ...(data as object) }),
    );
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({
      name: 'Project Alpha',
      clientId: 'client-A',
      orderId: 'order-1',
      offerId: 'of-1',
      tipo: 'attivo',
      status: 'da_fare',
    });
    expect(apiMocks.projectsCreate).toHaveBeenCalled();
    const callArg = apiMocks.projectsCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.name).toBe('Project Alpha');
    expect(callArg.clientId).toBe('client-A');
    expect(callArg.orderId).toBe('order-1');
    expect(callArg.offerId).toBe('of-1');
    expect(projects.get()).toHaveLength(1);
  });

  test('add creates project without offerId when none provided', async () => {
    apiMocks.projectsCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'proj-new', ...(data as object) }),
    );
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({
      name: 'Project Beta',
      clientId: 'client-B',
      orderId: 'order-1',
      tipo: 'attivo',
      status: 'da_fare',
    });
    expect(apiMocks.projectsCreate).toHaveBeenCalled();
    const callArg = apiMocks.projectsCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.clientId).toBe('client-B');
    expect(callArg.orderId).toBe('order-1');
    expect(callArg.offerId).toBeNull();
    expect(projects.get()).toHaveLength(1);
  });

  test('add creates an internal project without commercial links', async () => {
    apiMocks.projectsCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'proj-internal', ...(data as object) }),
    );
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({
      name: 'Internal Research',
      orderId: 'stale-order',
      offerId: 'stale-offer',
      tipo: 'interno',
      status: 'da_fare',
    });

    expect(apiMocks.projectsCreate).toHaveBeenCalledTimes(1);
    expect(apiMocks.projectsCreate.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        clientId: undefined,
        tipo: 'interno',
        orderId: null,
        offerId: null,
      }),
    );
    expect(projects.get()).toHaveLength(1);
  });

  test('add forwards new lifecycle fields', async () => {
    apiMocks.projectsCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'proj-new', ...(data as object) }),
    );
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({
      name: 'P',
      clientId: 'client-A',
      orderId: 'order-1',
      offerId: 'of-1',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      revenue: 5000,
      tipo: 'passivo',
      status: 'in_pausa',
    });
    const callArg = apiMocks.projectsCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.startDate).toBe('2026-01-01');
    expect(callArg.endDate).toBe('2026-12-31');
    expect(callArg.revenue).toBe(5000);
    expect(callArg.offerId).toBe('of-1');
    // tipo (issue #784) is forwarded to the create API.
    expect(callArg.tipo).toBe('passivo');
    expect(callArg.status).toBe('in_pausa');
  });

  test('one draft retries an uncertain submit and a new draft uses a new key', async () => {
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });
    apiMocks.projectsCreate
      .mockRejectedValueOnce(new Error('lost'))
      .mockResolvedValueOnce({ id: 'p1' })
      .mockResolvedValueOnce({ id: 'p2' });
    const input = { name: 'repeat', tipo: 'interno', status: 'da_fare', draft: Symbol() } as const;
    await Promise.all([handlers.add(input), handlers.add(input)]);
    expect(projects.get()).toHaveLength(0);
    await handlers.add(input);
    await handlers.add({ ...input, draft: Symbol() });
    const keys = apiMocks.projectsCreate.mock.calls.map((c) => c[1]);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBeString();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(projects.get()).toHaveLength(2);
  });

  test('add with draftTasks creates tasks too', async () => {
    apiMocks.projectsCreate.mockImplementation(() =>
      Promise.resolve({ id: 'proj-new', clientId: 'c1' }),
    );
    const projects = makeStubSetter<ProjectLike>([]);
    const tasks = makeStubSetter<TaskLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.add({
      name: 'Project',
      clientId: 'c1',
      orderId: 'order-1',
      offerId: 'of-1',
      tipo: 'attivo',
      status: 'da_fare',
      draftTasks: [
        { name: 'task-A', duration: 3 },
        { name: 'task-B', duration: 1 },
      ] as never,
    });

    expect(apiMocks.tasksCreate).not.toHaveBeenCalled();
    expect(apiMocks.projectsCreate.mock.calls[0][0]).toMatchObject({
      draftTasks: [
        { name: 'task-A', duration: 3 },
        { name: 'task-B', duration: 1 },
      ],
    });
    expect(tasks.get()).toHaveLength(2);
  });

  test('add surfaces error to user via toast when clientId is missing', async () => {
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    const originalError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      await handlers.add({
        name: 'P',
        clientId: '',
        orderId: 'order-1',
        offerId: 'of-1',
        tipo: 'attivo',
        status: 'da_fare',
      });
      expect(apiMocks.projectsCreate).not.toHaveBeenCalled();
      expect(projects.get()).toEqual([]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect((toastErrorMock.mock.calls[0]?.[0] as string) ?? '').toContain('Client is required');
    } finally {
      console.error = originalError;
    }
  });

  test('add surfaces error to user via toast when orderId is missing', async () => {
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    const originalError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      await handlers.add({ name: 'P', clientId: 'c1', offerId: 'of-1', tipo: 'attivo' } as never);
      expect(apiMocks.projectsCreate).not.toHaveBeenCalled();
      expect(projects.get()).toEqual([]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect((toastErrorMock.mock.calls[0]?.[0] as string) ?? '').toContain('Order is required');
    } finally {
      console.error = originalError;
    }
  });

  test('add surfaces api error to user via toast', async () => {
    apiMocks.projectsCreate.mockImplementation(() => Promise.reject(new Error('api down')));
    const projects = makeStubSetter<ProjectLike>([]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    const originalError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      await handlers.add({
        name: 'P',
        clientId: 'c1',
        orderId: 'order-1',
        offerId: 'of-1',
        tipo: 'attivo',
        status: 'da_fare',
      });
      expect(projects.get()).toEqual([]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect((toastErrorMock.mock.calls[0]?.[0] as string) ?? '').toContain('api down');
    } finally {
      console.error = originalError;
    }
  });

  test('addTask creates task and appends', async () => {
    apiMocks.tasksCreate.mockImplementation(() =>
      Promise.resolve({ id: 't-new', projectId: 'p1', name: 'New' }),
    );
    const tasks = makeStubSetter<TaskLike>([{ id: 't1', projectId: 'p1' }]);
    const handlers = makeProjectHandlers({
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: tasks.setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.addTask('New', 'p1', undefined, undefined, { duration: 2 } as never);
    expect(apiMocks.tasksCreate.mock.calls[0]?.[10]).toBe(2);
    expect(tasks.get()).toHaveLength(2);
  });

  test('coalesces double submit, keeps the edit key on retry and rotates after success', async () => {
    apiMocks.projectsUpdate
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValue({ id: 'p1', name: 'green' });
    const handlers = makeProjectHandlers({
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });
    const submit = () => handlers.update('p1', { version: 'original', name: 'green' });
    await Promise.all([submit(), submit()]);
    expect(apiMocks.projectsUpdate).toHaveBeenCalledTimes(1);
    await submit();
    await submit();
    const [first, retry, newIntent] = apiMocks.projectsUpdate.mock.calls.map((call) => call[2]);
    expect(first).toBeString();
    expect(retry).toBe(first);
    expect(newIntent).not.toBe(first);
  });

  test('discarding an uncertain edit starts a new intent for the same patch', async () => {
    const handlers = makeProjectHandlers({
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });
    apiMocks.projectsUpdate.mockRejectedValueOnce(new Error('response lost'));
    const patch = { version: 'original', name: 'green' };
    await handlers.update('p1', patch, Symbol());
    await handlers.update('p1', patch, Symbol());
    expect(apiMocks.projectsUpdate.mock.calls[1][2]).not.toBe(
      apiMocks.projectsUpdate.mock.calls[0][2],
    );
  });

  test('a late response after account change cannot update the project list', async () => {
    const projects = makeStubSetter<ProjectLike>([{ id: 'p1', clientId: 'c1', name: 'original' }]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });
    apiMocks.projectsUpdate.mockResolvedValueOnce({ id: 'p1', name: 'late' });
    const save = handlers.update('p1', { name: 'late', version: 'old' });
    handlers.clearPendingEdits();
    expect(await save).toBeNull();
    expect(projects.get()[0].name).toBe('original');
  });

  test('update replaces matching project', async () => {
    apiMocks.projectsUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, ...(updates as object) }),
    );
    const projects = makeStubSetter<ProjectLike>([
      { id: 'p1', clientId: 'c1', name: 'red' },
      { id: 'p2', clientId: 'c2', name: 'blue' },
    ]);
    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
      setEntries: makeStubSetter<EntryLike>([]).setter,
    });

    await handlers.update('p1', { name: 'green' });
    expect(projects.get()[0].name).toBe('green');
    expect(projects.get()[1].name).toBe('blue');
  });

  test('delete cascades to tasks and entries', async () => {
    apiMocks.projectsDelete.mockImplementation(() => Promise.resolve());
    const projects = makeStubSetter<ProjectLike>([
      { id: 'p1', clientId: 'c1' },
      { id: 'p2', clientId: 'c1' },
    ]);
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', projectId: 'p1' },
      { id: 't2', projectId: 'p2' },
    ]);
    const entries = makeStubSetter<EntryLike>([
      { id: 'e1', projectId: 'p1' },
      { id: 'e2', projectId: 'p2' },
    ]);

    const handlers = makeProjectHandlers({
      setProjects: projects.setter,
      setProjectTasks: tasks.setter,
      setEntries: entries.setter,
    });

    apiMocks.projectsDelete.mockRejectedValueOnce(new Error('lost'));
    expect(await handlers.delete('p1', 'snapshot', 'intent')).toBe(false);
    expect(entries.get()).toHaveLength(2);
    expect(await handlers.delete('p1', 'snapshot', 'intent')).toBe(true);
    expect(apiMocks.projectsDelete.mock.calls).toEqual([
      ['p1', 'snapshot', 'intent'],
      ['p1', 'snapshot', 'intent'],
    ]);

    expect(projects.get()).toEqual([{ id: 'p2', clientId: 'c1' }]);
    expect(tasks.get()).toEqual([{ id: 't2', projectId: 'p2' }]);
    expect(entries.get()).toEqual([{ id: 'e2', projectId: 'p2' }]);
  });
});
