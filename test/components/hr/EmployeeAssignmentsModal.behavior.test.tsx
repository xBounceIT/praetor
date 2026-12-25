import { beforeEach, describe, expect, mock } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../../../services/api/client';
import type { UserAssignments } from '../../../services/api/users';
import type { Client, Project, User } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup';
import { reactTest as test } from '../../helpers/reactTest';
import { renderWithActions } from '../../helpers/render';
const render = renderWithActions('projects.assignments.projects', 'projects.assignments.tasks');
import { toastMock } from '../../helpers/toastMock';

installI18nMock();

const usersApiMock = {
  getAssignments: mock(async (): Promise<UserAssignments> => ({
    clientIds: [],
    projectIds: [],
    taskIds: [],
  })),
  updateAssignments: mock(async () => {}),
};

mock.module('../../../services/api/users', () => ({ usersApi: usersApiMock }));
mock.module('../../../utils/toast', () =>
  toastMock({
    toastError: mock(() => {}),
  }),
);
clearSpyStateAfterAll();

const EmployeeAssignmentsModal = (await import('../../../components/HR/EmployeeAssignmentsModal'))
  .default;

const employee: User = {
  id: 'u1',
  name: 'Test User',
  role: 'user',
  avatarInitials: 'TU',
  username: 'test.user',
};

const clients: Client[] = Array.from({ length: 9 }, (_, index) => ({
  id: `c${index + 1}`,
  name: `Client ${String(index + 1).padStart(2, '0')}`,
}));

const projects: Project[] = Array.from({ length: 9 }, (_, index) => ({
  id: `p${index + 1}`,
  clientId: clients[0].id,
  name: `Project ${String(index + 1).padStart(2, '0')}`,
}));

const renderModal = () =>
  render(
    <EmployeeAssignmentsModal
      user={employee}
      clients={clients}
      projects={projects}
      tasks={[{ id: 't1', name: 'Task 01', projectId: 'p1' }]}
      isOpen
      onClose={mock(() => {})}
    />,
  );

describe('<EmployeeAssignmentsModal />', () => {
  beforeEach(() => {
    usersApiMock.getAssignments.mockClear();
    usersApiMock.updateAssignments.mockClear();
  });

  test('removing the last task only updates tasks and checks the full loaded snapshot', async () => {
    const initial = { clientIds: ['c1', 'c2'], projectIds: ['p1', 'p2'], taskIds: ['t1'] };
    usersApiMock.getAssignments.mockResolvedValueOnce(initial);
    const user = userEvent.setup();
    renderModal();
    await user.click(await screen.findByRole('checkbox', { name: 'Task 01' }));
    for (const name of ['Client 01', 'Client 02', 'Project 01', 'Project 02']) {
      expect(screen.getByRole('checkbox', { name })).toBeChecked();
    }
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u1',
      undefined,
      undefined,
      [],
      initial,
    );
  });

  test('undoing a new task keeps explicit selections without granting its parents', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(await screen.findByRole('checkbox', { name: 'Client 02' }));
    const task = screen.getByRole('checkbox', { name: 'Task 01' });
    await user.click(task);
    await user.click(task);
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u1',
      ['c2'],
      undefined,
      undefined,
      { clientIds: [], projectIds: [], taskIds: [] },
    );
  });

  test('a stale client edit requires reload before saving against the new snapshot', async () => {
    const latest = { clientIds: ['c1'], projectIds: ['p1'], taskIds: ['t1'] };
    usersApiMock.getAssignments
      .mockResolvedValueOnce({ clientIds: [], projectIds: [], taskIds: [] })
      .mockResolvedValueOnce(latest);
    usersApiMock.updateAssignments.mockRejectedValueOnce(
      new ApiError('Conflict', 409, false, 'stale_assignments'),
    );
    const user = userEvent.setup();
    renderModal();
    await user.click(await screen.findByRole('checkbox', { name: 'Client 02' }));
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(await screen.findByRole('alert')).toHaveTextContent('hr:workforce.staleAssignments');
    expect(screen.queryByText('hr:workforce.saveAssignments')).not.toBeInTheDocument();
    await user.click(screen.getByText('hr:workforce.reloadAssignments'));
    expect(await screen.findByRole('checkbox', { name: 'Task 01' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Client 02' }));
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(usersApiMock.updateAssignments).toHaveBeenLastCalledWith(
      'u1',
      ['c1', 'c2'],
      undefined,
      undefined,
      latest,
    );
  });

  test('keeps hidden IDs, omits reordered groups and allows correction after a scope denial', async () => {
    const initial = { clientIds: ['c1', 'hidden'], projectIds: ['p1', 'p2'], taskIds: ['t1'] };
    usersApiMock.getAssignments.mockResolvedValueOnce(initial);
    usersApiMock.updateAssignments.mockRejectedValueOnce(new ApiError('Forbidden', 403));
    const user = userEvent.setup();
    renderModal();
    const project = await screen.findByRole('checkbox', { name: 'Project 01' });
    await user.click(project);
    await user.click(project);
    const save = screen.getByText('hr:workforce.saveAssignments');
    expect(save).toBeDisabled();
    const client = screen.getByRole('checkbox', { name: 'Client 02' });
    await user.click(client);
    await user.click(save);
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u1',
      ['c1', 'hidden', 'c2'],
      undefined,
      undefined,
      initial,
    );
    expect(client).toBeChecked();
    await user.click(client);
    await user.click(screen.getByRole('checkbox', { name: 'Project 03' }));
    await user.click(save);
    expect(usersApiMock.updateAssignments).toHaveBeenLastCalledWith(
      'u1',
      undefined,
      ['p2', 'p1', 'p3'],
      undefined,
      initial,
    );
  });

  test('only clears a project-derived client when its last project is removed', async () => {
    const initial = { clientIds: ['c1', 'c2'], projectIds: ['p1', 'p2'], taskIds: [] };
    usersApiMock.getAssignments.mockResolvedValueOnce({ ...initial, cascadeClientIds: ['c1'] });
    const user = userEvent.setup();
    renderModal();
    const first = await screen.findByRole('checkbox', { name: 'Project 01' });
    const second = screen.getByRole('checkbox', { name: 'Project 02' });
    const client = screen.getByRole('checkbox', { name: 'Client 01' });
    await user.click(first);
    expect(client).toBeChecked();
    await user.click(second);
    expect(client).not.toBeChecked();
    expect(client).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Client 02' })).toBeChecked();
    await user.click(first);
    expect(client).toBeChecked();
    await user.click(first);
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u1',
      undefined,
      [],
      undefined,
      initial,
    );
  });

  test('retains a direct client when its last project is removed', async () => {
    const initial = { clientIds: ['c1'], projectIds: ['p1'], taskIds: [] };
    usersApiMock.getAssignments.mockResolvedValueOnce({ ...initial, cascadeClientIds: [] });
    const user = userEvent.setup();
    renderModal();
    await user.click(await screen.findByRole('checkbox', { name: 'Project 01' }));
    expect(screen.getByRole('checkbox', { name: 'Client 01' })).toBeChecked();
    await user.click(screen.getByText('hr:workforce.saveAssignments'));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u1',
      undefined,
      [],
      undefined,
      initial,
    );
  });

  test('keeps columns independent, preserves selections, and resets pages on search', async () => {
    const user = userEvent.setup();
    renderModal();

    await waitFor(() =>
      expect(usersApiMock.getAssignments).toHaveBeenCalledWith('u1', 'clientSources'),
    );
    await screen.findByRole('checkbox', { name: 'Client 01' });

    const clientsPagination = screen.getByRole('navigation', {
      name: 'hr:workforce.clients: common:pagination.page',
    });
    const projectsPagination = screen.getByRole('navigation', {
      name: 'hr:workforce.projects: common:pagination.page',
    });
    const nextClients = within(clientsPagination).getByRole('button', {
      name: 'common:buttons.next: hr:workforce.clients',
    });
    const nextProjects = within(projectsPagination).getByRole('button', {
      name: 'common:buttons.next: hr:workforce.projects',
    });

    await user.click(nextClients);
    expect(screen.queryByRole('checkbox', { name: 'Client 01' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Client 08' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Project 01' })).toBeInTheDocument();

    await user.click(screen.getByText('Client 08'));
    expect(screen.getByRole('checkbox', { name: 'Client 08' })).toBeChecked();

    await user.click(nextProjects);
    expect(screen.getByRole('checkbox', { name: 'Project 08' })).toBeInTheDocument();

    await user.type(
      screen.getByRole('searchbox', { name: 'hr:workforce.searchClients' }),
      ' Client 01 ',
    );
    expect(screen.getByRole('checkbox', { name: 'Client 01' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Project 01' })).toBeInTheDocument();
    expect(
      within(clientsPagination).getByRole('button', {
        name: 'common:buttons.previous: hr:workforce.clients',
      }),
    ).toBeDisabled();
    expect(
      within(projectsPagination).getByRole('button', {
        name: 'common:buttons.previous: hr:workforce.projects',
      }),
    ).toBeDisabled();
  });

  test('does not reload or discard edits when the same user object is refreshed', async () => {
    const user = userEvent.setup();
    const { rerender } = renderModal();

    await screen.findByRole('checkbox', { name: 'Client 01' });
    await user.click(screen.getByRole('checkbox', { name: 'Client 01' }));
    expect(screen.getByRole('checkbox', { name: 'Client 01' })).toBeChecked();

    rerender(
      <EmployeeAssignmentsModal
        user={{ ...employee, name: 'Renamed Test User' }}
        clients={clients}
        projects={projects}
        tasks={[{ id: 't1', name: 'Task 01', projectId: 'p1' }]}
        isOpen
        onClose={mock(() => {})}
      />,
    );

    await waitFor(() => expect(usersApiMock.getAssignments).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('checkbox', { name: 'Client 01' })).toBeChecked();
  });
});
