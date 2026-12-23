import { beforeEach, describe, expect, mock, spyOn } from 'bun:test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import type { UserAssignments } from '../../../services/api/users';
import { viewsApi } from '../../../services/api/views';
import type { Client, Project, ProjectTask, User } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup.ts';
import { reactTest as test } from '../../helpers/reactTest';
import { render } from '../../helpers/render';
import { toastMock } from '../../helpers/toastMock';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

installI18nMock();

const usersApiMock = {
  getAssignments: mock(async (): Promise<UserAssignments> => ({
    clientIds: [] as string[],
    projectIds: [] as string[],
    taskIds: [] as string[],
  })),
  getTrackerCatalogs: mock(async () => ({
    clients: [] as Client[],
    projects: [] as Project[],
    projectTasks: [] as ProjectTask[],
  })),
  getRoles: mock(async () => ({ roleIds: ['user'], primaryRoleId: 'user' })),
  updateAssignments: mock(async () => {}),
};

mock.module('../../../services/api/users', () => ({
  usersApi: usersApiMock,
}));

const toastErrorMock = mock(() => {});

mock.module('../../../utils/toast', () =>
  toastMock({
    toastError: toastErrorMock,
  }),
);

clearSpyStateAfterAll();
spyOn(viewsApi, 'list').mockResolvedValue([]);

const UserManagement = (await import('../../../components/administration/UserManagement')).default;

const updatePermission = 'administration.user_management.update';
const deletePermission = 'administration.user_management.delete';
const createPermission = 'administration.user_management.create';

const users: User[] = [
  {
    id: 'u1',
    name: 'Alice Admin',
    role: 'admin',
    avatarInitials: 'AA',
    username: 'alice.admin',
    email: 'alice@example.com',
    employeeType: 'app_user',
    authMethod: 'local',
  },
  {
    id: 'u2',
    name: 'Bob Brown',
    role: 'manager',
    avatarInitials: 'BB',
    username: 'bob.brown',
    employeeType: 'app_user',
    authMethod: 'local',
  },
];

const renderUserManagement = (overrides: Partial<ComponentProps<typeof UserManagement>> = {}) => {
  const props: ComponentProps<typeof UserManagement> = {
    users,
    clients: [],
    projects: [],
    tasks: [],
    onAddUser: mock(async () => ({ success: true })),
    onDeleteUser: mock(() => {}),
    onUpdateUser: mock(() => {}),
    onUpdateUserRoles: mock(async () => {}),
    currentUserId: 'u1',
    permissions: ['administration.user_management.assign', updatePermission, deletePermission],
    roles: [],
    ssoProviders: [{ id: 'sso-1', protocol: 'oidc', name: 'Test SSO' }],
    ...overrides,
  };

  render(<UserManagement {...props} />);
  return props;
};

const getRowFor = (text: string) => {
  const row = screen.getByText(text).closest('tr');
  if (!row) throw new Error(`Could not find row for ${text}`);
  return row;
};

describe('<UserManagement />', () => {
  beforeEach(() => {
    localStorage.clear();
    usersApiMock.getAssignments.mockClear();
    usersApiMock.getTrackerCatalogs.mockClear();
    usersApiMock.getRoles.mockClear();
    usersApiMock.updateAssignments.mockClear();
  });

  test('renders user details through StandardTable columns', () => {
    renderUserManagement();

    expect(screen.getByText('Alice Admin')).toBeInTheDocument();
    expect(screen.getByText('AA')).toHaveClass('size-6');
    expect(screen.getByText('alice.admin')).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('manager')).toBeInTheDocument();
    expect(screen.getByText('manager').closest('[data-status-badge]')).not.toBeNull();
    expect(screen.getByText('common:common.none')).toBeInTheDocument();
    expect(screen.getAllByText('common:common.active')).toHaveLength(2);
  });

  test('opens the task table over Users and saves a new task with the project it needs', async () => {
    const user = userEvent.setup();
    const clients = [{ id: 'c1', name: 'Customer' }];
    const projects = [
      { id: 'p1', name: 'Portal', clientId: 'c1' },
      { id: 'p2', name: 'Archive', clientId: 'c1' },
    ];
    const existing = { id: 't1', name: 'Existing task', projectId: 'p1' };
    const added = { id: 't2', name: 'New task', projectId: 'p2' };
    usersApiMock.getAssignments.mockResolvedValueOnce({
      clientIds: ['c1'],
      projectIds: ['p1'],
      taskIds: ['t1'],
      taskDetails: [
        {
          taskId: 't1',
          assignmentSource: 'manual',
          time: { loggedHours: 0, entryCount: 1, lastEntryDate: '2026-06-17' },
        },
      ],
    });
    usersApiMock.getTrackerCatalogs.mockResolvedValueOnce({
      clients,
      projects,
      projectTasks: [{ ...existing, isDisabled: true }],
    });
    renderUserManagement({
      clients,
      projects,
      tasks: [{ ...existing, isDisabled: false }, added],
      permissions: [
        updatePermission,
        'hr.employee_assignments.update',
        'projects.assignments.projects',
        'projects.assignments.tasks',
      ],
    });

    const userRow = getRowFor('Bob Brown');
    const rowActions = within(userRow).getByRole('button', { name: 'table.rowActions' });
    await user.click(rowActions);
    await user.click(
      await screen.findByRole('menuitem', { name: 'hr:workforce.manageAssignments' }),
    );
    const assignments = await screen.findByRole('dialog', { name: 'hr:workforce.assignedTasks' });
    const taskDialog = within(assignments);
    expect(userRow).toBeVisible();
    expect(taskDialog.getByText('Bob Brown · bob.brown')).toBeVisible();
    expect(taskDialog.queryByRole('checkbox')).not.toBeInTheDocument();
    const existingRow = await taskDialog.findByRole('row', { name: /Existing task/ });
    expect(within(existingRow).getByRole('cell', { name: '0' })).toBeVisible();
    expect(usersApiMock.getAssignments).toHaveBeenCalledWith('u2', true);
    expect(taskDialog.queryByRole('columnheader', { name: /taskAssignmentSource/ })).toBeNull();
    await user.click(taskDialog.getByRole('button', { name: 'table.columnSettings' }));
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'hr:workforce.taskAssignmentSource' }),
    );
    await user.keyboard('{Escape}');
    expect(
      within(existingRow).getByRole('cell', { name: 'hr:workforce.taskAssignmentManual' }),
    ).toBeVisible();
    await user.click(taskDialog.getByRole('button', { name: 'table.columnSettings' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'hr:workforce.taskStatus' }));
    await user.keyboard('{Escape}');
    expect(
      within(existingRow).getByRole('cell', { name: 'hr:workforce.taskDisabled' }),
    ).toBeVisible();
    expect(
      taskDialog.queryByRole('columnheader', { name: 'hr:workforce.actions' }),
    ).not.toBeInTheDocument();

    await user.click(taskDialog.getByRole('button', { name: 'hr:workforce.addTaskAssociation' }));
    const dialog = await screen.findByRole('dialog', { name: 'hr:workforce.addTaskAssociation' });
    await user.click(within(dialog).getByRole('button', { name: 'common:labels.task' }));
    expect(screen.queryByRole('option', { name: /Existing task/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: /New task/ }));
    await user.click(within(dialog).getByRole('button', { name: 'common:buttons.confirm' }));
    const pendingRow = await taskDialog.findByRole('row', { name: /New task/ });
    expect(within(pendingRow).getAllByRole('cell', { name: '—' })).toHaveLength(3);
    expect(usersApiMock.updateAssignments).not.toHaveBeenCalled();

    usersApiMock.getAssignments.mockResolvedValueOnce({
      clientIds: ['c1'],
      projectIds: ['p1', 'p2'],
      taskIds: ['t1', 't2'],
    });
    await user.click(taskDialog.getByRole('button', { name: 'hr:workforce.saveAssignments' }));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith(
      'u2',
      undefined,
      ['p1', 'p2'],
      ['t1', 't2'],
      { taskIds: ['t1'], projectIds: ['p1'] },
    );

    const newTaskRow = taskDialog.getByRole('row', { name: /New task/ });
    expect(
      screen.queryByRole('menuitem', { name: 'hr:workforce.removeTaskAssociation' }),
    ).toBeNull();
    await user.click(within(newTaskRow).getByRole('button', { name: 'table.rowActions' }));
    const menu = screen.getByRole('menu', { name: 'table.rowActions' });
    const remove = within(menu).getByRole('menuitem', {
      name: 'hr:workforce.removeTaskAssociation',
    });
    expect(remove).toBeVisible();
    await user.click(remove);
    expect(newTaskRow).not.toBeInTheDocument();
    expect(taskDialog.getByRole('row', { name: /Existing task/ })).toBeVisible();
    await waitFor(() =>
      expect(
        taskDialog.getByRole('button', { name: 'hr:workforce.addTaskAssociation' }),
      ).toHaveFocus(),
    );
    expect(usersApiMock.updateAssignments).toHaveBeenCalledTimes(1);
    expect(
      taskDialog.queryByRole('columnheader', { name: 'hr:workforce.actions' }),
    ).not.toBeInTheDocument();
    await user.click(taskDialog.getByRole('button', { name: 'common:buttons.cancel' }));
    expect(taskDialog.getByRole('row', { name: /New task/ })).toBeVisible();
    await user.click(taskDialog.getByRole('button', { name: 'common:buttons.close' }));
    await waitFor(() => expect(assignments).not.toBeInTheDocument());
    await waitFor(() => expect(rowActions).toHaveFocus());
  });

  test('changing a project leaves the separate client and task grants intact', async () => {
    const user = userEvent.setup();
    usersApiMock.getAssignments.mockResolvedValueOnce({
      clientIds: ['c1'],
      projectIds: ['p1'],
      taskIds: ['task-outside-catalog'],
    });
    renderUserManagement({
      clients: [{ id: 'c1', name: 'Customer' }],
      projects: [{ id: 'p1', name: 'Portal', clientId: 'c1' }],
      permissions: [
        updatePermission,
        'hr.employee_assignments.update',
        'projects.assignments.projects',
        'projects.assignments.tasks',
        'administration.user_management_all.view',
      ],
    });

    await user.click(
      within(getRowFor('Bob Brown')).getByRole('button', { name: 'table.rowActions' }),
    );
    await user.click(
      screen.getByRole('menuitem', { name: 'hr:workforce.manageClientProjectAccess' }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(await dialog.findByRole('checkbox', { name: 'Portal' }));
    expect(dialog.getByRole('checkbox', { name: 'Customer' })).toBeChecked();
    await user.click(dialog.getByRole('button', { name: 'hr:workforce.saveAssignments' }));
    expect(usersApiMock.updateAssignments).toHaveBeenCalledWith('u2', undefined, [], undefined, {
      clientIds: undefined,
      projectIds: ['p1'],
    });
  });

  test('renders a distinct auth-method badge per protocol', () => {
    renderUserManagement({
      users: [
        {
          id: 'u-local',
          name: 'Local User',
          role: 'user',
          avatarInitials: 'LU',
          username: 'local.user',
          employeeType: 'app_user',
          authMethod: 'local',
        },
        {
          id: 'u-oidc',
          name: 'Oidc User',
          role: 'user',
          avatarInitials: 'OI',
          username: 'oidc.user',
          employeeType: 'app_user',
          authMethod: 'oidc',
          authProviderName: 'Keycloak',
        },
        {
          id: 'u-saml',
          name: 'Saml User',
          role: 'user',
          avatarInitials: 'SA',
          username: 'saml.user',
          employeeType: 'app_user',
          authMethod: 'saml',
          authProviderName: 'Okta',
        },
      ],
    });

    const authBadgeFor = (rowText: string) => {
      const row = getRowFor(rowText);
      const badges = row.querySelectorAll('[data-status-badge]');
      const authBadge = badges[badges.length - 2];
      if (!authBadge) throw new Error(`No auth badge found for ${rowText}`);
      return authBadge as HTMLElement;
    };

    expect(authBadgeFor('Local User').querySelector('i')?.className ?? '').toContain('fa-database');
    expect(authBadgeFor('Saml User').querySelector('i')?.className ?? '').toContain(
      'fa-building-shield',
    );
    const oidcBadge = authBadgeFor('Oidc User');
    expect(oidcBadge.querySelector('svg')).not.toBeNull();
    expect(oidcBadge.querySelector('i')).toBeNull();
  });

  test('opens edit modal when an editable row is clicked', () => {
    renderUserManagement();

    fireEvent.click(screen.getByText('Bob Brown'));

    expect(screen.getByText('hr:workforce.editUser')).toBeInTheDocument();
  });

  test('action button does not also trigger row edit', async () => {
    const user = userEvent.setup();
    const props = renderUserManagement();
    const bobRow = getRowFor('Bob Brown');
    const actionButton = bobRow.querySelector('[aria-label="table.rowActions"]');
    if (!actionButton) throw new Error('Could not find row actions button');

    await user.click(actionButton);
    const disableButton = await screen.findByRole('menuitem', { name: 'hr:workforce.disableUser' });

    await user.click(disableButton);

    expect(props.onUpdateUser).toHaveBeenCalledWith('u2', { isDisabled: true });
    expect(usersApiMock.getRoles).not.toHaveBeenCalled();
  });

  test('delete confirmation uses shadcn dialog primitives and confirms selected user', async () => {
    const user = userEvent.setup();
    const props = renderUserManagement();
    const bobRow = getRowFor('Bob Brown');
    const actionButton = bobRow.querySelector('[aria-label="table.rowActions"]');
    if (!actionButton) throw new Error('Could not find row actions button');

    await user.click(actionButton);
    await user.click(await screen.findByRole('menuitem', { name: 'hr:workforce.deleteUser' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('data-slot')).toBe('dialog-content');
    expect(dialog.getAttribute('data-shadcn-theme-scope')).toBe('');
    expect(screen.getByText('hr:workforce.deleteConfirmMessage')).toBeInTheDocument();

    const cancelButton = within(dialog).getByRole('button', { name: 'common:buttons.cancel' });
    const confirmButton = within(dialog).getByRole('button', { name: 'hr:workforce.yesDelete' });
    expect(cancelButton.getAttribute('data-slot')).toBe('button');
    expect(cancelButton.getAttribute('data-variant')).toBe('outline');
    expect(confirmButton.getAttribute('data-slot')).toBe('button');
    expect(confirmButton.getAttribute('data-variant')).toBe('destructive');
    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

    await user.click(confirmButton);

    expect(props.onDeleteUser).toHaveBeenCalledWith('u2');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('locks synced identity fields for non-local users and omits them from account updates', async () => {
    const samlUser: User = {
      id: 'u-saml',
      name: 'Lara SAML',
      role: 'user',
      avatarInitials: 'LL',
      username: 'lara.saml',
      email: 'lara.saml@example.com',
      employeeType: 'app_user',
      authMethod: 'saml',
    };
    const onUpdateUser = mock(() => {});
    renderUserManagement({
      users: [users[0], samlUser],
      onUpdateUser,
    });

    fireEvent.click(screen.getByText('Lara SAML'));
    await screen.findByText('hr:workforce.editUser');

    const firstNameInput = screen.getByLabelText('hr:workforce.name') as HTMLInputElement;
    const surnameInput = screen.getByLabelText('hr:workforce.surname') as HTMLInputElement;
    const emailInput = screen.getByLabelText('common:labels.email') as HTMLInputElement;
    expect(firstNameInput).toBeDisabled();
    expect(surnameInput).toBeDisabled();
    expect(emailInput).toBeDisabled();
    expect(firstNameInput.value).toBe('Lara');
    expect(surnameInput.value).toBe('SAML');
    expect(emailInput.value).toBe('lara.saml@example.com');
    expect(screen.getByText('hr:workforce.identityManagedByProvider')).toBeInTheDocument();

    const saveButton = screen.getByRole('button', { name: 'hr:workforce.saveChanges' });
    expect(saveButton).toBeDisabled();
    const disabledToggle = document.body.querySelector<HTMLElement>('[role="switch"]');
    if (!disabledToggle) throw new Error('Disabled switch not rendered');
    fireEvent.click(disabledToggle);
    await waitFor(() => expect(saveButton).not.toBeDisabled());

    fireEvent.click(saveButton);

    expect(onUpdateUser).toHaveBeenCalledWith('u-saml', { isDisabled: true });
    const [, updates] = onUpdateUser.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(updates).not.toHaveProperty('name');
    expect(updates).not.toHaveProperty('email');
  });

  const openCreateUserModal = async (
    overrides: Partial<ComponentProps<typeof UserManagement>> = {},
  ) => {
    const user = userEvent.setup();
    const { onAddUser } = renderUserManagement({
      permissions: [
        'administration.user_management.assign',
        updatePermission,
        deletePermission,
        createPermission,
      ],
      ...overrides,
    });
    await user.click(screen.getByText('hr:workforce.addUser'));
    const firstNameInput = await screen.findByPlaceholderText('e.g. Alice');
    const usernameInput = screen.getByPlaceholderText('e.g. alice.smith') as HTMLInputElement;
    return { user, firstNameInput, usernameInput, onAddUser };
  };

  test('strips accents and special characters when auto-generating username', async () => {
    const { user, firstNameInput, usernameInput } = await openCreateUserModal();
    const surnameInput = screen.getByPlaceholderText('e.g. Smith');

    await user.type(firstNameInput, 'José');
    await user.type(surnameInput, "O'Brien");

    expect(usernameInput.value).toBe('jose.obrien');
  });

  test('strips hyphens and inner whitespace from a single name field', async () => {
    const { user, firstNameInput, usernameInput } = await openCreateUserModal();

    await user.type(firstNameInput, 'Anna-Maria');

    expect(usernameInput.value).toBe('annamaria');
  });

  const ssoOptions = {
    permissions: [
      createPermission,
      'administration.authentication.update',
      'administration.user_management.sso',
    ],
    ssoProviders: [
      { id: 'keycloak', protocol: 'oidc' as const, name: 'Keycloak', bindOnFirstLogin: true },
    ],
  };

  const methodSelect = () => screen.getByRole('combobox', { name: /authMethod.methodLabel/ });
  const chooseMethod = async (
    user: ReturnType<typeof userEvent.setup>,
    method: 'local' | 'sso',
  ) => {
    await user.click(methodSelect());
    await user.click(
      await screen.findByRole('option', { name: `hr:workforce.authMethod.${method}` }),
    );
  };

  const roleOptions = {
    ...ssoOptions,
    permissions: [
      ...ssoOptions.permissions,
      'administration.user_management.assign',
      updatePermission,
      'administration.user_management_all.view',
    ],
    roles: ['user', 'manager', 'custom'].map((id) => ({
      id,
      name: id,
      isAdmin: false,
      isSystem: id !== 'custom',
      permissions: [],
    })),
  };

  const choosePrimary = async (user: ReturnType<typeof userEvent.setup>) => {
    const initial = screen.getByRole('checkbox', { name: 'user' });
    expect(initial).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'custom' }));
    await user.click(screen.getByRole('combobox', { name: /workforce.primaryRole/ }));
    expect(screen.queryByRole('option', { name: 'manager' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'custom' }));
    expect(screen.getByRole('checkbox', { name: 'custom' })).toBeDisabled();
    expect(initial).toBeEnabled();
  };

  for (const method of ['local', 'sso'] as const) {
    test(`creates a ${method} user with assigned roles and resets the primary on reopen`, async () => {
      const { user, firstNameInput, usernameInput, onAddUser } =
        await openCreateUserModal(roleOptions);
      await choosePrimary(user);
      if (method === 'sso') await chooseMethod(user, 'sso');
      else
        fireEvent.change(screen.getByLabelText(/hr:workforce.password/), {
          target: { value: 'pw' },
        });
      fireEvent.change(firstNameInput, { target: { value: 'Alex' } });
      fireEvent.change(screen.getByPlaceholderText('e.g. Smith'), { target: { value: 'Smith' } });
      fireEvent.change(screen.getByPlaceholderText('e.g. alice.smith@example.com'), {
        target: { value: 'alex@example.test' },
      });
      fireEvent.change(usernameInput, { target: { value: 'alex' } });
      await user.click(screen.getByRole('button', { name: 'common:buttons.add' }));
      expect(onAddUser).toHaveBeenCalledWith(
        'Alex Smith',
        'alex',
        method === 'sso' ? undefined : 'pw',
        { roleIds: ['user', 'custom'], primaryRoleId: 'custom' },
        'alex@example.test',
        method === 'sso' ? { authProviderId: 'keycloak' } : undefined,
      );
      await user.click(screen.getByText('hr:workforce.addUser'));
      expect(screen.getByRole('checkbox', { name: 'user' })).toBeDisabled();
      expect(screen.getByRole('checkbox', { name: 'custom' })).not.toBeChecked();
    });
  }

  test('keeps the single-role creation path for scoped operators', async () => {
    await openCreateUserModal({
      ...roleOptions,
      permissions: [createPermission, updatePermission],
    });
    expect(screen.queryByRole('checkbox', { name: 'custom' })).not.toBeInTheDocument();
    const choices = screen.getByRole('combobox', { name: /workforce.role/ });
    await userEvent.setup().click(choices);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'user' })).toBeVisible();
  });

  test('ignores a late role response after switching the edited user', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<{ roleIds: string[]; primaryRoleId: string }>();
    usersApiMock.getRoles.mockImplementationOnce(() => pending.promise);
    const { onUpdateUserRoles } = renderUserManagement({ ...roleOptions, currentUserId: 'other' });
    await user.click(getRowFor('Alice Admin'));
    await user.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    await user.click(getRowFor('Bob Brown'));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'user' })).toBeChecked());
    pending.resolve({ roleIds: ['custom'], primaryRoleId: 'custom' });
    await user.click(screen.getByRole('checkbox', { name: 'manager' }));
    await user.click(screen.getByRole('button', { name: 'hr:workforce.saveChanges' }));
    expect(onUpdateUserRoles).toHaveBeenCalledWith('u2', ['user', 'manager'], 'user');
  });

  test('submits a pending creation once and keeps a reopened form independent', async () => {
    const pending = Promise.withResolvers<{ success: boolean }>();
    const { user, firstNameInput, usernameInput, onAddUser } = await openCreateUserModal({
      ...roleOptions,
      onAddUser: mock(() => pending.promise),
    });
    await chooseMethod(user, 'sso');
    fireEvent.change(firstNameInput, { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Smith'), { target: { value: 'Smith' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. alice.smith@example.com'), {
      target: { value: 'alex@example.test' },
    });
    fireEvent.change(usernameInput, { target: { value: 'alex' } });
    const add = screen.getByRole('button', { name: 'common:buttons.add' });
    await user.dblClick(add);
    expect(onAddUser).toHaveBeenCalledTimes(1);
    expect(add).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    await user.click(screen.getByText('hr:workforce.addUser'));
    const next = screen.getByPlaceholderText('e.g. Alice');
    pending.resolve({ success: true });
    await user.type(next, 'Taylor');
    expect(next).toBeVisible();
    expect(next).toHaveValue('Taylor');
  });

  test('still changes and removes a former primary role in edit mode', async () => {
    const user = userEvent.setup();
    const { onUpdateUserRoles } = renderUserManagement(roleOptions);
    await user.click(getRowFor('Bob Brown'));
    await screen.findByRole('checkbox', { name: 'user' });
    await choosePrimary(user);
    await user.click(screen.getByRole('checkbox', { name: 'user' }));
    await user.click(screen.getByRole('button', { name: 'hr:workforce.saveChanges' }));
    expect(onUpdateUserRoles).toHaveBeenCalledWith('u2', ['custom'], 'custom');
  });

  test('only offers SSO when the operator can bind identities', async () => {
    await openCreateUserModal({ ssoProviders: ssoOptions.ssoProviders });
    expect(
      screen.queryByRole('combobox', { name: /authMethod.methodLabel/ }),
    ).not.toBeInTheDocument();
    expect(document.getElementById('create-user-password')).toBeInTheDocument();
  });

  test('clears the local password and submits only the SSO provider with the selected profile', async () => {
    const { user, firstNameInput, usernameInput, onAddUser } =
      await openCreateUserModal(ssoOptions);
    expect(methodSelect()).toHaveTextContent('hr:workforce.authMethod.local');
    await user.type(screen.getByLabelText(/hr:workforce.password/), 'hidden');
    await chooseMethod(user, 'sso');
    expect(document.getElementById('create-user-password')).not.toBeInTheDocument();
    expect(document.getElementById('create-user-subject')).not.toBeInTheDocument();
    expect(document.getElementById('create-user-provider')).not.toBeInTheDocument();
    await chooseMethod(user, 'local');
    expect(screen.getByLabelText(/hr:workforce.password/)).toHaveValue('');
    await chooseMethod(user, 'sso');
    fireEvent.change(firstNameInput, { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Smith'), { target: { value: 'Smith' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. alice.smith@example.com'), {
      target: { value: 'alex@example.test' },
    });
    fireEvent.change(usernameInput, { target: { value: 'alex@example.test' } });
    await user.click(screen.getByRole('button', { name: 'common:buttons.add' }));
    expect(onAddUser).not.toHaveBeenCalled();
    expect(usernameInput).toHaveAccessibleDescription('hr:workforce.authMethod.distinctUsername');
    fireEvent.change(usernameInput, { target: { value: 'alex' } });
    await user.click(screen.getByRole('button', { name: 'common:buttons.add' }));
    expect(onAddUser).toHaveBeenCalledWith(
      'Alex Smith',
      'alex',
      undefined,
      'user',
      'alex@example.test',
      { authProviderId: 'keycloak' },
    );
    await user.click(screen.getByText('hr:workforce.addUser'));
    expect(methodSelect()).toHaveTextContent('hr:workforce.authMethod.local');
  });

  test('requires a choice for multiple providers and keeps explicit subjects on manual providers', async () => {
    const { user, onAddUser } = await openCreateUserModal({
      ...ssoOptions,
      ssoProviders: [
        ...ssoOptions.ssoProviders,
        { id: 'partner', name: 'Partner', protocol: 'saml' },
      ],
    });
    await chooseMethod(user, 'sso');
    await user.click(screen.getByRole('button', { name: 'common:buttons.add' }));
    expect(screen.getByText('hr:workforce.authMethod.providerRequired')).toBeInTheDocument();
    expect(onAddUser).not.toHaveBeenCalled();
    const select = screen.getByRole('combobox', { name: /authMethod.providerLabel/ });
    await user.click(select);
    await user.click(await screen.findByRole('option', { name: 'Partner' }));
    expect(screen.getByLabelText('hr:workforce.authMethod.subject')).toBeRequired();
    await user.click(select);
    await user.click(await screen.findByRole('option', { name: 'Keycloak' }));
    expect(document.getElementById('create-user-subject')).not.toBeInTheDocument();
    expect(document.getElementById('create-user-password')).not.toBeInTheDocument();
  });

  test('creates a local user with a short password after correcting blank and oversized values', async () => {
    const { firstNameInput, onAddUser } = await openCreateUserModal();
    fireEvent.change(firstNameInput, { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Smith'), { target: { value: 'Smith' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. alice.smith@example.com'), {
      target: { value: 'alex@example.test' },
    });
    const input = document.getElementById('create-user-password') as HTMLInputElement;
    for (const value of ['  ', 'x'.repeat(129), 'x']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'common:buttons.add' }));
    }
    await waitFor(() => expect(onAddUser).toHaveBeenCalledTimes(1));
    expect(onAddUser).toHaveBeenCalledWith(
      'Alex Smith',
      'alex.smith',
      'x',
      'user',
      'alex@example.test',
      undefined,
    );
  });

  test('password field is masked by default and the eye toggle reveals it', async () => {
    const { user } = await openCreateUserModal();
    const passwordInput = document.getElementById('create-user-password') as HTMLInputElement;
    expect(passwordInput).not.toBeNull();
    expect(passwordInput.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'common:labels.showPassword' });
    await user.click(toggle);
    expect(passwordInput.type).toBe('text');
    expect(screen.getByRole('button', { name: 'common:labels.hidePassword' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'common:labels.hidePassword' }));
    expect(passwordInput.type).toBe('password');
  });

  describe('cost-per-hour permission gating in edit dialog', () => {
    // The cost input only renders when the caller can both see costs (hr.costs_all.view)
    // and edit the target user's cost (hr.costs_all.update for anyone, or hr.costs.update
    // for self).
    const usersForCostTests: User[] = [
      {
        id: 'u-self',
        name: 'Mary Manager',
        role: 'manager',
        avatarInitials: 'MM',
        username: 'mary.manager',
        employeeType: 'app_user',
        authMethod: 'local',
      },
      {
        id: 'u-other',
        name: 'Bob Brown',
        role: 'user',
        avatarInitials: 'BB',
        username: 'bob.brown',
        employeeType: 'app_user',
        authMethod: 'local',
      },
    ];

    const openEditDialog = async (
      rowName: string,
      overrides: Partial<ComponentProps<typeof UserManagement>>,
    ) => {
      renderUserManagement({
        users: usersForCostTests,
        currentUserId: 'u-self',
        ...overrides,
      });
      fireEvent.click(screen.getByText(rowName));
      // Wait for the modal to mount (header is rendered by the edit dialog only).
      await screen.findByText('hr:workforce.editUser');
    };

    test('does not show cost input when editing self with hr.costs.update', async () => {
      await openEditDialog('Mary Manager', {
        permissions: [updatePermission, 'hr.costs_all.view', 'hr.costs.update'],
      });

      expect(screen.queryByText('hr:workforce.costPerHour')).not.toBeInTheDocument();
    });

    test('hides cost input when editing another user with only hr.costs.update', async () => {
      // Personal cost permission must not unlock the field for someone else's row.
      await openEditDialog('Bob Brown', {
        permissions: [updatePermission, 'hr.costs_all.view', 'hr.costs.update'],
      });

      expect(screen.queryByText('hr:workforce.costPerHour')).not.toBeInTheDocument();
    });

    test('does not show cost input when editing another user with hr.costs_all.update', async () => {
      await openEditDialog('Bob Brown', {
        permissions: [updatePermission, 'hr.costs_all.view', 'hr.costs_all.update'],
      });

      expect(screen.queryByText('hr:workforce.costPerHour')).not.toBeInTheDocument();
    });

    test('hides cost input entirely without hr.costs_all.view', async () => {
      // View permission is the precondition for showing the input at all.
      await openEditDialog('Mary Manager', {
        permissions: [updatePermission, 'hr.costs.update'],
      });

      expect(screen.queryByText('hr:workforce.costPerHour')).not.toBeInTheDocument();
    });

    test('saving unrelated fields without view-all does NOT clobber costPerHour', async () => {
      // Regression: when the cost input is hidden (no hr.costs_all.view), the
      // GET response masked costPerHour to 0. If the save handler still includes
      // costPerHour in the update payload, an unrelated edit (e.g. name) would
      // silently overwrite the DB cost with 0.
      const onUpdateUser = mock(() => {});
      const props: ComponentProps<typeof UserManagement> = {
        users: usersForCostTests,
        currentUserId: 'u-self',
        clients: [],
        projects: [],
        tasks: [],
        onAddUser: mock(async () => ({ success: true })),
        onDeleteUser: mock(() => {}),
        onUpdateUser,
        onUpdateUserRoles: mock(async () => {}),
        permissions: [updatePermission, 'hr.costs.update'], // No view-all.
        roles: [],
        ssoProviders: [],
      };
      render(<UserManagement {...props} />);
      fireEvent.click(screen.getByText('Mary Manager'));
      await screen.findByText('hr:workforce.editUser');

      // Dirty the name field so the Save button enables, then submit.
      const firstNameInput = screen.getByDisplayValue('Mary') as HTMLInputElement;
      fireEvent.change(firstNameInput, { target: { value: 'Maria' } });

      const saveButton = await screen.findByRole('button', {
        name: 'hr:workforce.saveChanges',
      });
      fireEvent.click(saveButton);

      expect(onUpdateUser).toHaveBeenCalled();
      const [, updates] = (
        onUpdateUser.mock.calls as unknown as Array<[string, Record<string, unknown>]>
      )[0];
      expect(updates).not.toHaveProperty('costPerHour');
    });
  });
});

describe('UserManagement dark-mode form inputs', () => {
  test('edit-user identity fields use shadcn Field/Input with aria-invalid, not a light fill', async () => {
    const source = await readComponentSource('administration/UserManagement.tsx');

    // The first name / surname / email fields were native <input>s with a hardcoded bg-zinc-50
    // base (broken in dark mode). They now share a theme-aware shadcn Field + Input renderer.
    expectSourceContainsAll(source, [
      'const error = editFormErrors[field];',
      '<FieldError className="text-xs">{error}</FieldError>',
      '<Input',
      'id={fieldConfig.id}',
      'value={fieldConfig.value}',
      'aria-invalid={Boolean(error)}',
    ]);
    expectSourceOmitsAll(source, [
      'bg-zinc-50 border rounded-lg focus:ring-2 focus:ring-praetor outline-none text-sm font-semibold',
    ]);
  });

  test('the edit-user email field uses the shadcn Input, not a native <input> (PR #796 review)', async () => {
    const source = await readComponentSource('administration/UserManagement.tsx');
    // The edit-user email field was left as a native <input> while first name / surname were
    // migrated, so it missed the theme-aware base + data-slot. It is now the shadcn Input.
    expect(source).not.toMatch(/<input\b[\s\S]{0,200}?id=\{fieldConfig\.id\}/);
    expect(source).toMatch(/<Input\b[\s\S]{0,220}?value=\{fieldConfig\.value\}/);
  });
});
