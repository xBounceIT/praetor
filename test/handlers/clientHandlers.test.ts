import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { toastMock } from '../helpers/toastMock';

const apiMocks = {
  clientsCreate: mock((data: unknown): Promise<unknown> =>
    Promise.resolve({ id: 'c-new', ...(data as object) }),
  ),
  clientsCreateBulk: mock((_data: unknown): Promise<unknown> =>
    Promise.resolve({ summary: { total: 0, succeeded: 0, failed: 0 }, results: [] }),
  ),
  clientsUpdate: mock((id: string, updates: unknown): Promise<unknown> =>
    Promise.resolve({ id, ...(updates as object) }),
  ),
  clientsDelete: mock((_id: string): Promise<void> => Promise.resolve()),
  clientsList: mock((): Promise<unknown[]> => Promise.resolve([])),
  clientsCreateProfileOption: mock((..._args: unknown[]): Promise<unknown> =>
    Promise.resolve({ id: 'po-new', value: 'x' }),
  ),
  clientsUpdateProfileOption: mock((..._args: unknown[]): Promise<unknown> =>
    Promise.resolve({ id: 'po-1', value: 'updated' }),
  ),
  clientsDeleteProfileOption: mock((..._args: unknown[]): Promise<void> => Promise.resolve()),
};

const toastErrorMock = mock((_message: string) => {});

mock.module('../../utils/toast', () =>
  toastMock({
    toastError: (message: string) => toastErrorMock(message),
  }),
);

mock.module('../../services/api', () => ({
  default: {
    clients: {
      create: (data: unknown) => apiMocks.clientsCreate(data),
      createBulk: (data: unknown) => apiMocks.clientsCreateBulk(data),
      update: (id: string, updates: unknown) => apiMocks.clientsUpdate(id, updates),
      delete: (id: string) => apiMocks.clientsDelete(id),
      list: () => apiMocks.clientsList(),
      createProfileOption: (...args: unknown[]) => apiMocks.clientsCreateProfileOption(...args),
      updateProfileOption: (...args: unknown[]) => apiMocks.clientsUpdateProfileOption(...args),
      deleteProfileOption: (...args: unknown[]) => apiMocks.clientsDeleteProfileOption(...args),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const { makeClientHandlers } = await import('../../hooks/handlers/clientHandlers');

type ClientLike = { id: string; name?: string };
type ProjectLike = { id: string; clientId: string };
type TaskLike = { id: string; projectId: string };

const makeStubSetter = <T>(initial: T[]) => {
  let value = initial;
  const setter = mock((updater: T[] | ((prev: T[]) => T[])) => {
    value = typeof updater === 'function' ? (updater as (prev: T[]) => T[])(value) : updater;
  });
  return {
    setter: setter as never,
    get: () => value,
  };
};

describe('makeClientHandlers', () => {
  beforeEach(() => {
    apiMocks.clientsCreate.mockClear();
    apiMocks.clientsCreateBulk.mockClear();
    apiMocks.clientsUpdate.mockClear();
    apiMocks.clientsDelete.mockClear();
    apiMocks.clientsList.mockClear();
    apiMocks.clientsCreateProfileOption.mockClear();
    apiMocks.clientsUpdateProfileOption.mockClear();
    apiMocks.clientsDeleteProfileOption.mockClear();
    toastErrorMock.mockClear();
  });

  afterEach(() => {
    apiMocks.clientsList.mockReset();
    apiMocks.clientsCreate.mockReset();
    apiMocks.clientsCreateBulk.mockReset();
    apiMocks.clientsUpdate.mockReset();
    apiMocks.clientsDelete.mockReset();
  });

  test('add appends created client to list', async () => {
    apiMocks.clientsCreate.mockImplementation((data: unknown) =>
      Promise.resolve({ id: 'c-new', ...(data as object) }),
    );
    const clients = makeStubSetter<ClientLike>([{ id: 'c1' }]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    await handlers.add({ name: 'New' });
    expect(apiMocks.clientsCreate).toHaveBeenCalledWith({ name: 'New' });
    expect(clients.get()).toHaveLength(2);
    expect(clients.get()[1]).toEqual({ id: 'c-new', name: 'New' });
  });

  test('add rethrows on api error', async () => {
    apiMocks.clientsCreate.mockImplementation(() => Promise.reject(new Error('boom')));
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: makeStubSetter<ClientLike>([]).setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });
    await expect(handlers.add({ name: 'X' })).rejects.toThrow('boom');
  });

  test('addBulk appends all successful clients in one state update and preserves result indexes', async () => {
    apiMocks.clientsCreateBulk.mockResolvedValue({
      summary: { total: 3, succeeded: 2, failed: 1 },
      results: [
        { index: 0, success: true, client: { id: 'c2', name: 'Alpha' } },
        { index: 1, success: false, errors: [{ code: 'invalid', message: 'Invalid' }] },
        { index: 2, success: true, client: { id: 'c3', name: 'Gamma' } },
      ],
    });
    const clients = makeStubSetter<ClientLike>([{ id: 'c1', name: 'Existing' }]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    const response = await handlers.addBulk([
      { clientCode: 'CLI-1', name: 'Alpha', fiscalCode: 'IT1' },
      { clientCode: 'CLI-2', name: 'Beta', fiscalCode: 'IT2' },
      { clientCode: 'CLI-3', name: 'Gamma', fiscalCode: 'IT3' },
    ]);

    expect(response.results.map((result) => result.index)).toEqual([0, 1, 2]);
    expect(clients.setter).toHaveBeenCalledTimes(1);
    expect(clients.get()).toEqual([
      { id: 'c1', name: 'Existing' },
      { id: 'c2', name: 'Alpha' },
      { id: 'c3', name: 'Gamma' },
    ]);
  });

  test('preserves directory totals missing from the update, accepting an explicit zero', async () => {
    const original = { id: 'c1', name: 'Alpha', totalSentQuotes: 150, totalAcceptedOrders: 270 };
    const clients = makeStubSetter([original]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });
    apiMocks.clientsUpdate.mockResolvedValueOnce({ id: 'c1', name: 'Changed' });
    await handlers.update('c1', { name: 'Changed' });
    expect(clients.get()[0]).toEqual({ ...original, name: 'Changed' });
    apiMocks.clientsUpdate.mockResolvedValueOnce({ ...original, totalAcceptedOrders: 0 });
    await handlers.update('c1', { name: 'Alpha' });
    expect(clients.get()[0].totalAcceptedOrders).toBe(0);
  });

  test('update replaces matching client', async () => {
    apiMocks.clientsUpdate.mockImplementation((id: string, updates: unknown) =>
      Promise.resolve({ id, ...(updates as object) }),
    );
    const clients = makeStubSetter<ClientLike>([
      { id: 'c1', name: 'Alpha' },
      { id: 'c2', name: 'Beta' },
    ]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    await handlers.update('c1', { name: 'Alpha-renamed' });
    expect(clients.get()[0]).toEqual({ id: 'c1', name: 'Alpha-renamed' });
    expect(clients.get()[1]).toEqual({ id: 'c2', name: 'Beta' });
  });

  test.each([
    [409, 'crm:clients.deleteBlocked'],
    [500, 'common:messages.errorOccurred'],
  ] as const)('delete reports %i and preserves state', async (status, key) => {
    const translate = spyOn(i18next, 't').mockReturnValue('translated');
    apiMocks.clientsDelete.mockImplementation(() =>
      Promise.reject(new ApiErrorStub('boom', status)),
    );
    const clients = makeStubSetter<ClientLike>([{ id: 'c1' }]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    const originalError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      await handlers.delete('c1');
      expect(clients.get()).toEqual([{ id: 'c1' }]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect(translate).toHaveBeenCalledWith(key);
      expect(toastErrorMock).toHaveBeenCalledWith('translated');
    } finally {
      translate.mockRestore();
      console.error = originalError;
    }
  });

  test('delete cascades to projects and projectTasks', async () => {
    apiMocks.clientsDelete.mockImplementation(() => Promise.resolve());
    const clients = makeStubSetter<ClientLike>([{ id: 'c1' }, { id: 'c2' }]);
    const projects = makeStubSetter<ProjectLike>([
      { id: 'p1', clientId: 'c1' },
      { id: 'p2', clientId: 'c1' },
      { id: 'p3', clientId: 'c2' },
    ]);
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', projectId: 'p1' },
      { id: 't2', projectId: 'p3' },
      { id: 't3', projectId: 'p2' },
    ]);

    const handlers = makeClientHandlers({
      getProjects: (() => projects.get()) as never,
      setClients: clients.setter,
      setProjects: projects.setter,
      setProjectTasks: tasks.setter,
    });

    await handlers.delete('c1');

    expect(apiMocks.clientsDelete).toHaveBeenCalledWith('c1');
    expect(clients.get()).toEqual([{ id: 'c2' }]);
    expect(projects.get()).toEqual([{ id: 'p3', clientId: 'c2' }]);
    expect(tasks.get()).toEqual([{ id: 't2', projectId: 'p3' }]);
  });

  test('delete reads latest projects via getter (not capture-time snapshot)', async () => {
    // At factory creation, the user has one project; after the factory is
    // built they add a second one before clicking delete. The buggy version
    // captured the initial array and missed the second project's tasks.
    apiMocks.clientsDelete.mockImplementation(() => Promise.resolve());
    let projectsState: ProjectLike[] = [{ id: 'p1', clientId: 'c1' }];
    const clients = makeStubSetter<ClientLike>([{ id: 'c1' }, { id: 'c2' }]);
    const projectsSetter = makeStubSetter<ProjectLike>(projectsState);
    const tasks = makeStubSetter<TaskLike>([
      { id: 't1', projectId: 'p1' },
      { id: 't2', projectId: 'p2' }, // task for the late-added project
      { id: 't3', projectId: 'pX' }, // unrelated
    ]);
    const handlers = makeClientHandlers({
      // Getter reads the LATEST `projectsState` at invocation time.
      getProjects: (() => projectsState) as never,
      setClients: clients.setter,
      setProjects: projectsSetter.setter,
      setProjectTasks: tasks.setter,
    });

    // Second project for c1 added after factory creation.
    projectsState = [
      { id: 'p1', clientId: 'c1' },
      { id: 'p2', clientId: 'c1' },
    ];

    await handlers.delete('c1');

    // Both t1 (for p1) and t2 (for p2) must have been pruned — proof the
    // getter saw the post-factory project list.
    expect(tasks.get().map((t) => t.id)).toEqual(['t3']);
  });

  test('updateProfileOption refetches and replaces clients', async () => {
    apiMocks.clientsUpdateProfileOption.mockImplementation(() =>
      Promise.resolve({ id: 'po-1', value: 'updated' }),
    );
    apiMocks.clientsList.mockImplementation(() =>
      Promise.resolve([{ id: 'c-fresh', name: 'fresh' }]),
    );
    const clients = makeStubSetter<ClientLike>([{ id: 'c-old' }]);
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: clients.setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    const result = await handlers.updateProfileOption('industry' as never, 'po-1', {
      value: 'new value',
    });

    expect(result).toEqual({ id: 'po-1', value: 'updated' } as never);
    expect(apiMocks.clientsList).toHaveBeenCalled();
    expect(clients.get()).toEqual([{ id: 'c-fresh', name: 'fresh' }]);
  });

  test('createProfileOption rethrows on api error', async () => {
    apiMocks.clientsCreateProfileOption.mockImplementation(() => Promise.reject(new Error('nope')));
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: makeStubSetter<ClientLike>([]).setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });
    await expect(handlers.createProfileOption('industry' as never, 'value')).rejects.toThrow(
      'nope',
    );
  });

  test('deleteProfileOption awaits api call', async () => {
    apiMocks.clientsDeleteProfileOption.mockImplementation(() => Promise.resolve());
    const handlers = makeClientHandlers({
      getProjects: () => [],
      setClients: makeStubSetter<ClientLike>([]).setter,
      setProjects: makeStubSetter<ProjectLike>([]).setter,
      setProjectTasks: makeStubSetter<TaskLike>([]).setter,
    });

    await handlers.deleteProfileOption('industry' as never, 'po-2');
    expect(apiMocks.clientsDeleteProfileOption).toHaveBeenCalledWith('industry', 'po-2');
  });
});
