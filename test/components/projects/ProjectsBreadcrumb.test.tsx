import { expect, onTestFinished, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { viewsApi } from '../../../services/api/views';
import { installI18nMock } from '../../helpers/i18n';

installI18nMock();

const Layout = (await import('../../../components/Layout')).default;
const DocsHubView = (await import('../../../components/docs/DocsHubView')).default;
const ProjectsView = (await import('../../../components/projects/ProjectsView')).default;

test('keeps the projects page before the selected tab and clears it when leaving', async () => {
  // A previous suite may already have mocked list. Restore that function intact.
  const listViews = viewsApi.list;
  viewsApi.list = async () => [];
  onTestFinished(() => {
    viewsApi.list = listViews;
  });
  const user = userEvent.setup();
  const permissions = ['projects.manage.view', 'projects.tasks.view'];
  const props = {
    currentUser: {
      id: 'u1',
      role: 'user',
      username: 'demo',
      name: 'Demo',
      avatarInitials: 'D',
      permissions,
    },
    onViewChange: () => {},
    onOpenUserSettings: () => {},
    onLogout: () => {},
    onSwitchRole: () => {},
    roles: [],
  };
  const { rerender } = render(
    <Layout {...props} activeView="projects/manage">
      <ProjectsView
        permissions={permissions}
        projects={[]}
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
    </Layout>,
  );
  const path = screen.getByRole('navigation', { name: 'header.breadcrumb' });
  const checkTab = (name: string) => {
    expect(screen.getByRole('tab', { name, selected: true })).toBeVisible();
    expect(within(path).getByText('modules.projects')).toBeVisible();
    expect(within(path).getByText('routes.commissions')).toBeVisible();
    expect(path.querySelectorAll('[data-slot="breadcrumb-separator"]')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(name);
    expect(within(path).getByRole('heading')).toHaveAttribute('aria-current', 'page');
  };
  checkTab('projects:tabs.commissions');
  expect(screen.queryByText('projects:projects.subtitle')).toBeNull();
  await user.click(screen.getByRole('tab', { name: 'projects:tabs.tasks' }));
  checkTab('projects:tabs.tasks');
  expect(screen.queryByText('tasks.subtitle')).toBeNull();
  rerender(
    <Layout {...props} activeView="docs">
      <DocsHubView />
    </Layout>,
  );
  expect(within(path).getByRole('heading')).toHaveTextContent('docsHub.title');
  expect(path.querySelector('[data-slot="breadcrumb-separator"]')).toBeNull();
  expect(within(path).queryByText('projects:tabs.tasks')).toBeNull();
});
