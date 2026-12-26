import { expect, mock, onTestFinished, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '../../../components/ui/tooltip';
import { tasksApi } from '../../../services/api/tasks';
import { viewsApi } from '../../../services/api/views';
import { installI18nMock } from '../../helpers/i18n';

installI18nMock();

const ProjectsView = (await import('../../../components/projects/ProjectsView')).default;

test('read-only job details are reachable from row actions and disappear when access is removed', async () => {
  const list = viewsApi.list;
  const getHours = tasksApi.getHoursForProjects;
  viewsApi.list = async () => [];
  tasksApi.getHoursForProjects = async () => ({});
  onTestFinished(() => {
    viewsApi.list = list;
    tasksApi.getHoursForProjects = getHours;
  });
  const user = userEvent.setup();
  const navigate = mock((_id: string) => {});
  const archive = (allowed: boolean) => (
    <TooltipProvider>
      <ProjectsView
        permissions={
          allowed ? ['projects.manage.view', 'projects.details.view'] : ['projects.manage.view']
        }
        onNavigateToProject={allowed ? navigate : undefined}
        projects={[{ id: 'p1', name: 'Example', clientId: 'c1' }]}
        clients={[]}
        companyName={null}
        orders={[]}
        offers={[]}
        users={[]}
        roles={[]}
        currency="EUR"
        tasks={[]}
        onAddProject={async () => null}
        onUpdateProject={() => {}}
        onDeleteProject={() => {}}
        onAddTask={async () => {
          throw new Error('Unexpected task creation');
        }}
        onUpdateTask={() => {}}
        onDeleteTask={() => {}}
      />
    </TooltipProvider>
  );
  const { rerender } = render(archive(true));
  const actions = screen.getByLabelText('table.rowActions');
  actions.focus();
  await user.keyboard('{Enter}');
  const details = await screen.findByRole('menuitem', { name: 'projects:projects.projectDetails' });
  expect(details).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledWith('p1');
  await user.click(screen.getByText('Example'));
  expect(navigate).toHaveBeenCalledTimes(2);
  rerender(archive(false));
  expect(screen.queryByLabelText('table.rowActions')).toBeNull();
  await user.click(screen.getByText('Example'));
  expect(navigate).toHaveBeenCalledTimes(2);
});
