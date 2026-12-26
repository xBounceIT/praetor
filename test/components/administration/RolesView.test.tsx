import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import RolesView from '../../../components/administration/RolesView';
import { actionResource } from '../../../server/utils/actionCatalog';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';
installI18nMock();

function mount(
  permissions: string[] = ['administration.roles.update', 'administration.roles.grant'],
  isAdmin = false,
) {
  const save = mock(async () => {});
  render(
    <RolesView
      roles={[
        {
          id: 'user',
          name: 'User',
          isSystem: true,
          isAdmin,
          permissions: ['projects.manage.view', 'timesheets.ril.view'],
        },
      ]}
      permissions={permissions}
      onCreateRole={mock(async () => {})}
      onRenameRole={mock(async () => {})}
      onDeleteRole={mock(async () => {})}
      onUpdateRolePermissions={save}
    />,
  );
  return save;
}
const toggle = (id: string) =>
  screen.getByRole('switch', {
    name: `administration:permissions.${actionResource(id)} administration:roles.actions.${id.replaceAll('.', '_')}`,
  });

describe('Role action editor', () => {
  test('renders the role selector and independent action switches instead of bulk grants', () => {
    mount();
    expect(screen.getByRole('combobox', { name: 'administration:roles.select' })).toBeDefined();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(toggle('projects.manage.view').getAttribute('aria-checked')).toBe('true');
    expect(toggle('projects.economics.view').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle('projects.economics.edit'));
    expect(toggle('projects.economics.view').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    expect(toggle('projects.economics.edit').getAttribute('aria-checked')).toBe('false');
  });
  test('searches across categories and saves only the selected change', async () => {
    const save = mount();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'reports.time_report.export' },
    });
    fireEvent.click(toggle('reports.time_report.export'));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('user', [
        'projects.manage.view',
        'timesheets.ril.view',
        'reports.time_report.export',
      ]),
    );
  });
  test('view-only operators cannot edit grants', () => {
    mount(['administration.roles.view']);
    expect(toggle('projects.economics.view').hasAttribute('disabled')).toBe(true);
  });
  test('admin grants stay locked even for role editors', () => {
    mount(undefined, true);
    expect(toggle('projects.manage.view').hasAttribute('disabled')).toBe(true);
  });
});

test('paginates within a section and retains edits across sections and searches', async () => {
  const save = mount();
  const next = screen.getByRole('button', { name: 'buttons.next' });
  expect(screen.getAllByRole('switch')).toHaveLength(5);
  fireEvent.click(next);
  fireEvent.click(toggle('projects.manage.update'));
  fireEvent.mouseDown(screen.getByRole('tab', { name: /layout:modules.sales/ }), { button: 0 });
  expect(screen.getByText('1 / 7')).toBeDefined();
  fireEvent.click(next);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'projects.manage.update' } });
  expect(screen.getAllByRole('switch')).toHaveLength(1);
  expect(toggle('projects.manage.update').getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText('1 / 1')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('user', [
      'projects.manage.view',
      'timesheets.ril.view',
      'projects.manage.update',
    ]),
  );
});

test('listing every customer does not imply access to customer details', () => {
  mount();
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'crm.clients_all.view' } });
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.queryAllByText('administration:roles.scopeAll')).toHaveLength(0);
  expect(screen.getByText('administration:roles.customerList')).toBeDefined();
  fireEvent.change(search, { target: { value: 'crm.clients.view' } });
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(screen.queryAllByText('administration:roles.inherited')).toHaveLength(0);
});

test('import switches identify their resource and describe prerequisites', () => {
  mount();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '.import' } });
  for (const resource of ['clients', 'suppliers']) {
    expect(
      screen.getByRole('switch', {
        name: `administration:permissions.crm.${resource} administration:roles.actions.crm_${resource}_import`,
        description: 'administration:roles.needs',
      }),
    ).toBeDefined();
  }
});
