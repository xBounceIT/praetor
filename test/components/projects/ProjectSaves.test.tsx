import { expect, mock, test, spyOn, afterEach } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { tasksApi, viewsApi } from '../../../services/api';
import type { ProjectTask } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();
const ProjectsView = (await import('../../../components/projects/ProjectsView')).default;
const ProjectTasksTable = (await import('../../../components/projects/ProjectTasksTable')).default;

const task = {
  id: 't1',
  projectId: 'p1',
  name: 'Test',
  revenue: 20,
  monthlyEffort: 100,
  duration: 1,
  version: 'v1',
};
afterEach(() => mock.restore());

test('an inline change back to the original value is saved while its previous write is pending', async () => {
  spyOn(tasksApi, 'getHours').mockResolvedValue({});
  spyOn(viewsApi, 'list').mockResolvedValue([]);
  const pending = Promise.withResolvers<void>();
  const update = mock((_id: string, _patch: Partial<ProjectTask>) => pending.promise);
  await act(async () =>
    render(
      <ProjectTasksTable
        projectId="p1"
        tasks={[task]}
        currency="€"
        capabilities={{
          create: false,
          update: true,
          delete: false,
          viewAssignments: false,
          readRevenue: true,
          editRevenue: true,
        }}
        onUpdateTask={update}
        onAddTask={() => {}}
        onRequestDeleteTask={() => {}}
        onManageMembers={() => {}}
      />,
    ),
  );
  const duration = screen.getByPlaceholderText('1');
  fireEvent.change(duration, { target: { value: '1,005' } });
  expect(screen.getByText('101h')).toBeInTheDocument();
  const input = screen.getByPlaceholderText('0,00');
  const enter = (value: string) => {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };
  enter('20,0');
  expect(update).not.toHaveBeenCalled();
  enter('50');
  enter('20,00');
  pending.resolve();
  expect(update.mock.calls.map(([, patch]) => patch.revenue)).toEqual([50, 20]);
});

test('a blank initial activity blocks creation and the corrected draft locks only during save', async () => {
  spyOn(viewsApi, 'list').mockResolvedValue([]);
  const pending = Promise.withResolvers<null>();
  const add = mock(() => pending.promise);
  const user = userEvent.setup();
  await act(async () =>
    render(
      <ProjectsView
        projects={[]}
        tasks={[]}
        clients={[]}
        users={[]}
        roles={[]}
        orders={[]}
        offers={[]}
        companyName="Test"
        currency="€"
        permissions={['projects.manage.view', 'projects.manage.create']}
        onAddProject={add}
        onUpdateProject={() => {}}
        onDeleteProject={() => {}}
        onAddTask={async () => task}
        onUpdateTask={() => {}}
        onDeleteTask={() => {}}
      />,
    ),
  );
  await user.click(screen.getByText('projects:projects.addProject'));
  await user.click(screen.getByRole('combobox', { name: /projects:projects.tipo/ }));
  await user.click(
    await screen.findByRole('option', { name: 'projects:projects.tipoValues.interno' }),
  );
  const name = screen.getByRole('textbox', { name: 'projects:projects.name' });
  fireEvent.change(name, { target: { value: 'Internal' } });
  await user.click(screen.getByText('projects:projects.addTaskRow'));
  const activity = screen.getByPlaceholderText('projects:projects.taskName');
  fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '100' } });
  fireEvent.change(screen.getByPlaceholderText('1'), { target: { value: '1,005' } });
  expect(screen.getByText('101h')).toBeInTheDocument();
  const form = name.closest('form');
  if (!form) throw new Error('Missing project form');
  fireEvent.change(activity, { target: { value: '   ' } });
  fireEvent.submit(form);
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByText('common:validation.taskNameRequired')).toBeInTheDocument();
  fireEvent.change(activity, { target: { value: 'Test' } });
  fireEvent.submit(form);
  expect(add).toHaveBeenCalledTimes(1);
  expect(name.closest('[inert]')).not.toBeNull();
  expect(activity.closest('[inert]')).not.toBeNull();
  await act(async () => pending.resolve(null));
  expect(name.closest('[inert]')).toBeNull();
  expect(activity).toHaveValue('Test');
});
