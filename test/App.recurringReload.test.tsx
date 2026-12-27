import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installI18nMock } from './helpers/i18n';
import { render } from './helpers/render';

installI18nMock();
const App = (await import('../App')).default;

afterEach(() => {
  mock.restore();
  window.location.hash = '';
});

test.each(['edit', 'delete'])(
  'recurring task %s reloads the open schedule once without navigation',
  async (action) => {
    window.location.hash = '#/timesheets/recurring';
    const user = userEvent.setup();
    const task = {
      id: 't1',
      projectId: 'p1',
      name: 'Planning',
      version: 'v1',
      deleteVersion: 'd1',
      isRecurring: true,
      recurrencePattern: 'daily',
      recurrenceStart: '2026-01-01',
      recurrenceDuration: 1,
    };
    // A task may also be read separately to refresh its deletion version.
    let projectReads = 0;
    let completed = false;
    spyOn(globalThis, 'fetch').mockImplementation((async (url, init) => {
      const path = String(url).split('?')[0];
      switch (path) {
        case '/api/auth/me':
          return Response.json({
            id: 'u1',
            name: 'Manager',
            role: 'manager',
            permissions: [
              'timesheets.recurring.view',
              'timesheets.recurring.create',
              'timesheets.recurring.delete',
              'projects.tasks.update',
            ],
          });
        case '/api/notifications':
          return Response.json({ notifications: [], unreadCount: 0 });
        case '/api/projects':
          projectReads++;
          return Response.json([]);
        case '/api/clients':
          return Response.json([]);
        case '/api/tasks':
          return Response.json([task]);
        case '/api/tasks/t1':
          Object.assign(task, JSON.parse(String(init?.body)), { version: 'v2' });
          return Response.json(task);
        case '/api/entries/recurring/refresh':
          completed = true;
          return Response.json({ generated: [] });
        case '/api/entries/recurring/stop/t1':
          return Response.json({ revision: 'r1' });
        case '/api/entries/recurring/stop':
          completed = true;
          task.isRecurring = false;
          return new Response(null, { status: 204 });
        default:
          return Response.json({});
      }
    }) as typeof fetch);

    render(<App />);
    await user.click(await screen.findByLabelText('table.rowActions'));
    await user.click(await screen.findByRole('menuitem', { name: 'common:buttons.' + action }));
    const initialReads = projectReads;
    if (action === 'edit') {
      fireEvent.change(await screen.findByPlaceholderText('0,0'), { target: { value: '1,75' } });
      await user.click(screen.getByText('common:buttons.update'));
    } else {
      await user.click(await screen.findByText('buttons.yesDelete'));
    }
    expect(
      await screen.findByText(action === 'edit' ? /1,75/ : 'recurring.noRecurringTasksConfigured'),
    ).toBeInTheDocument();
    expect(completed).toBe(true);
    expect(projectReads).toBe(initialReads + 1);
  },
);
