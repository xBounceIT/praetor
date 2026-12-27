import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrentUserIdProvider } from '../../../contexts/CurrentUserContext';
import { listRequest, useModuleLoader } from '../../../hooks/useModuleLoader';
import { ApiError } from '../../../services/api/client';
import type { User, WorkUnit } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup.ts';
import { render } from '../../helpers/render';
import { toastMock } from '../../helpers/toastMock';

installI18nMock();

const getUsersMock = mock(async (_id: string, _signal?: AbortSignal) => ['u1']);
const updateUsersMock = mock(async (_id: string, _userIds: string[]) => {});
const toastWarningMock = mock((_message: string) => {});
const toastErrorMock = mock((_message: string) => {});

mock.module('../../../services/api/workUnits', () => ({
  workUnitsApi: {
    getUsers: getUsersMock,
    updateUsers: updateUsersMock,
  },
}));

mock.module('../../../utils/toast', () =>
  toastMock({
    toastWarning: toastWarningMock,
    toastError: toastErrorMock,
  }),
);

clearSpyStateAfterAll();

const WorkUnitsView = (await import('../../../components/WorkUnitsView')).default;

const USERS: User[] = [
  {
    id: 'u1',
    name: 'Alice',
    username: 'alice',
    role: 'admin',
    avatarInitials: 'AL',
  } as unknown as User,
  {
    id: 'u2',
    name: 'Bob',
    username: 'bob',
    role: 'user',
    avatarInitials: 'BO',
  } as unknown as User,
];

const UNIT: WorkUnit = {
  id: 'wu-1',
  name: 'Engineering',
  managers: [{ id: 'u1', name: 'Alice' }],
  description: 'eng',
  userCount: 1,
};

const PERMISSIONS = [
  'hr.work_units.create',
  'hr.work_units.update',
  'hr.work_units.assign',
  'hr.work_units.delete',
  'hr.work_units.view',
];

function renderUnit(
  onUpdate = async () => {},
  refresh: () => Promise<WorkUnit[] | void> = async () => {},
  unit = UNIT,
  users = USERS,
) {
  render(
    <CurrentUserIdProvider userId={USERS[0].id}>
      <WorkUnitsView
        workUnits={[unit]}
        users={users}
        permissions={PERMISSIONS}
        onAddWorkUnit={async () => {}}
        onUpdateWorkUnit={onUpdate}
        onDeleteWorkUnit={async () => {}}
        refreshWorkUnits={refresh}
      />
    </CurrentUserIdProvider>,
  );
}

describe('<WorkUnitsView /> member assignments', () => {
  test('uses a dedicated dialog and partial update for manager assignments', async () => {
    getUsersMock.mockClear();
    updateUsersMock.mockClear();
    const onUpdate = mock(() => Promise.resolve());
    const user = userEvent.setup();

    renderUnit(onUpdate);

    await user.click(
      screen.getByRole('button', {
        name: 'hr:competenceCenters.manageManagers: Engineering',
      }),
    );
    expect(
      screen.getByRole('heading', { name: 'hr:competenceCenters.manageManagers' }),
    ).toBeInTheDocument();

    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('assignment.availableUsers')).toHaveTextContent('(1)');
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(1)');
    await user.type(dialog.getByRole('textbox'), 'bob');
    expect(dialog.queryByText('Alice')).toBeNull();
    await user.click(dialog.getByText('Bob'));
    await user.click(dialog.getByRole('button', { name: /assignment.assignSelected/ }));
    await user.clear(dialog.getByRole('textbox'));
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(2)');
    await user.click(screen.getByRole('button', { name: 'hr:competenceCenters.saveManagers' }));

    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith(
        'wu-1',
        {
          managerIds: ['u1', 'u2'],
          expectedManagerIds: ['u1'],
          expectedUserIds: undefined,
        },
        expect.any(String),
      ),
    );
    expect(getUsersMock).not.toHaveBeenCalled();
    expect(updateUsersMock).not.toHaveBeenCalled();
  });

  test('keeps the manager dialog open and reports save failures', async () => {
    const onUpdate = mock(() => Promise.reject(new Error('save failed')));
    const user = userEvent.setup();
    toastErrorMock.mockClear();

    renderUnit(onUpdate);

    await user.click(
      screen.getByRole('button', {
        name: 'hr:competenceCenters.manageManagers: Engineering',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'hr:competenceCenters.saveManagers' }));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('hr:competenceCenters.failedToSaveManagers'),
    );
    expect(
      screen.getByRole('heading', { name: 'hr:competenceCenters.manageManagers' }),
    ).toBeInTheDocument();
  });

  test('retains the draft through a failed reload and retries against the refreshed member list', async () => {
    const stale = new ApiError('conflict', 409, false, 'stale_assignments');
    updateUsersMock.mockClear();
    toastErrorMock.mockClear();
    getUsersMock
      .mockResolvedValueOnce(['u1'])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);
    updateUsersMock.mockRejectedValueOnce(stale).mockRejectedValueOnce(stale);
    renderUnit();
    fireEvent.click(
      screen.getByRole('button', { name: 'hr:competenceCenters.manageMembers: Engineering' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.doubleClick(await dialog.findByText('Bob'));
    const save = dialog.getByRole('button', { name: 'hr:competenceCenters.saveAssignments' });
    fireEvent.click(save);
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('hr:competenceCenters.failedToSaveAssignments'),
    );
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(2)');
    fireEvent.click(save);
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('hr:competenceCenters.assignmentConflict'),
    );
    expect(updateUsersMock).toHaveBeenCalledTimes(2);
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(1)');
    fireEvent.click(save);
    await waitFor(() =>
      expect(updateUsersMock).toHaveBeenLastCalledWith('wu-1', ['u2'], [], expect.any(String)),
    );
  });

  test('keeps existing members removable when the HR directory did not load', async () => {
    updateUsersMock.mockClear();
    const unit = { ...UNIT, members: [{ id: 'u1', name: 'Alice' }] };
    const { result } = renderHook(useModuleLoader);
    const directory: User[] = [];
    const centers: WorkUnit[] = [];
    await act(async () => {
      const failures = await result.current.loadDatasets('hr', [
        listRequest(
          'users',
          true,
          async (): Promise<User[]> => {
            throw new Error('offline');
          },
          (rows) => directory.push(...rows),
        ),
        listRequest(
          'competence centers',
          true,
          async () => [unit],
          (rows) => centers.push(...rows),
        ),
      ]);
      expect(failures).toEqual(['users']);
    });
    expect(centers).toEqual([unit]);
    renderUnit(undefined, undefined, centers[0], directory);
    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText('assignment.assignedUsers')).toHaveTextContent('(1)');
    fireEvent.doubleClick(dialog.getByText('Alice'));
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(0)');
    fireEvent.click(dialog.getByRole('button', { name: /saveAssignments/ }));
    await waitFor(() =>
      expect(updateUsersMock).toHaveBeenCalledWith('wu-1', [], ['u1'], expect.any(String)),
    );
  });

  test('resolves a concurrent addition after conflict without offering stale roster rows', async () => {
    updateUsersMock.mockClear();
    getUsersMock.mockResolvedValueOnce(['u1']).mockResolvedValueOnce(['u1', 'u3']);
    updateUsersMock.mockRejectedValueOnce(
      new ApiError('conflict', 409, false, 'stale_assignments'),
    );
    const refresh = async () => [{ ...UNIT, members: [USERS[0], { id: 'u3', name: 'Carol' }] }];
    renderUnit(undefined, refresh, { ...UNIT, members: [USERS[0], { id: 'u4', name: 'Dan' }] });
    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.doubleClick(await dialog.findByText('Bob'));
    expect(dialog.queryByText('Dan')).toBeNull();
    const save = dialog.getByRole('button', { name: /saveAssignments/ });
    fireEvent.click(save);
    fireEvent.doubleClick(await dialog.findByText('Carol'));
    expect(dialog.getByText('assignment.assignedUsers')).toHaveTextContent('(2)');
    fireEvent.click(save);
    await waitFor(() =>
      expect(updateUsersMock).toHaveBeenLastCalledWith(
        'wu-1',
        ['u1', 'u2'],
        ['u1', 'u3'],
        expect.any(String),
      ),
    );
  });

  test('passes the dialog cancellation signal to the missing-name lookup', async () => {
    getUsersMock.mockResolvedValueOnce(['u3']);
    const pending = Promise.withResolvers<WorkUnit[]>();
    const refresh = mock((_options?: { signal?: AbortSignal }) => pending.promise);
    renderUnit(undefined, refresh);
    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('buttons.cancel'));
    pending.resolve([UNIT]);
    expect(refresh.mock.calls[0][0]?.signal?.aborted).toBe(true);
  });

  test('distinguishes a failed refresh from a failed member write', async () => {
    updateUsersMock.mockClear();
    toastWarningMock.mockClear();
    const refresh = mock(() => Promise.resolve());
    renderUnit(undefined, refresh, UNIT, [{ ...USERS[0], department: 'Engineering' }]);
    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.doubleClick(await dialog.findByText('Alice'));
    fireEvent.click(dialog.getByRole('button', { name: /saveAssignments/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateUsersMock).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith({ removedUserIds: ['u1'] });
    expect(toastWarningMock).toHaveBeenCalledWith('hr:competenceCenters.assignmentsRefreshFailed');
  });

  test('blocks saving when the refreshed roster cannot resolve an assigned ID', async () => {
    updateUsersMock.mockClear();
    toastErrorMock.mockClear();
    getUsersMock.mockResolvedValueOnce(['u3']);
    renderUnit(undefined, async () => [UNIT]);
    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('hr:competenceCenters.failedToLoadUnitUsers'),
    );
    expect(screen.getByRole('button', { name: /saveAssignments/ })).toBeDisabled();
    expect(updateUsersMock).not.toHaveBeenCalled();
  });

  test('renders the manage-members action as a native shadcn outline button', () => {
    renderUnit();

    const trigger = screen.getByRole('button', {
      name: 'hr:competenceCenters.manageMembers: Engineering',
    });
    // Native shadcn Button carries these data attributes; the old bespoke
    // <button> did not, so this fails on the pre-fix markup.
    expect(trigger.getAttribute('data-slot')).toBe('button');
    expect(trigger.getAttribute('data-variant')).toBe('outline');
    expect(trigger.getAttribute('data-size')).toBe('sm');
  });

  test('uses the shared user assignment modal for competence-center members', async () => {
    const refresh = mock(() => Promise.resolve());

    renderUnit(undefined, refresh);

    fireEvent.click(screen.getByText('hr:competenceCenters.manageMembers'));

    expect(
      await screen.findByRole('heading', { name: 'hr:competenceCenters.manageMembers' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('assignment.availableUsers')).toBeInTheDocument();
    expect(await screen.findByText('assignment.assignedUsers')).toBeInTheDocument();
    expect(getUsersMock.mock.calls[0][0]).toBe('wu-1');

    fireEvent.click(screen.getByText('Bob'));
    fireEvent.click(screen.getByRole('button', { name: /assignment.assignSelected/ }));
    fireEvent.click(screen.getByRole('button', { name: 'hr:competenceCenters.saveAssignments' }));

    await waitFor(() =>
      expect(updateUsersMock).toHaveBeenCalledWith(
        'wu-1',
        ['u1', 'u2'],
        ['u1'],
        expect.any(String),
      ),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
