import { beforeEach, expect, spyOn, test, setSystemTime } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import ProjectDetailView, {
  type ProjectDetailViewProps,
} from '../../../components/projects/ProjectDetailView';
import { entriesApi, tasksApi, viewsApi } from '../../../services/api';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();

beforeEach(() => {
  const views = spyOn(viewsApi, 'list').mockResolvedValue([]);
  const hours = spyOn(tasksApi, 'getHours').mockResolvedValue({});
  return () => {
    views.mockRestore();
    hours.mockRestore();
  };
});

const props: ProjectDetailViewProps = {
  project: {
    id: 'p',
    clientId: 'c',
    name: 'Test',
    tipo: 'interno',
    revenue: 700,
    hasHiddenTasks: true,
  },
  clients: [],
  companyName: null,
  orders: [],
  offers: [],
  users: [],
  roles: [],
  permissions: ['projects.economics.view', 'reports.cost.view'],
  currency: '€',
  tasks: [
    {
      id: 'a',
      name: 'A',
      projectId: 'p',
      totalRevenue: 120,
      isRecurring: false,
      recurrenceDuration: 0,
    },
  ],
  onBack: () => {},
  onUpdateProject: async () => null,
  onDeleteProject: () => {},
  onAddTask: async () => {
    throw new Error('unexpected');
  },
  onUpdateTask: () => {},
  onDeleteTask: () => {},
};

test('project widgets mount in the grid and remain editable with permission gates', async () => {
  await act(async () => {
    render(<ProjectDetailView {...props} />);
  });
  expect(screen.getByText('projects:detail.kpi.totalHours')).toBeTruthy();
  fireEvent.click(screen.getByText('projects:detail.dashboard.edit'));
  expect(screen.getAllByLabelText('projects:detail.dashboard.dragHandle')).toHaveLength(8);
});

test('partial task scope suppresses the aggregate and the manual fallback', async () => {
  const { container, rerender } = await act(async () => render(<ProjectDetailView {...props} />));
  expect(screen.getByText('projects:projects.partialRevenue')).toBeTruthy();
  expect(container.querySelector('#detail-revenue')).toBeNull();
  rerender(<ProjectDetailView {...props} tasks={[]} />);
  expect(container.querySelector('#detail-revenue')).toBeNull();
  rerender(
    <ProjectDetailView
      {...props}
      project={{ ...props.project, hasHiddenTasks: false }}
      tasks={[...props.tasks, { ...props.tasks[0], id: 'b', totalRevenue: 480 }]}
    />,
  );
  expect(container.querySelector<HTMLInputElement>('#detail-revenue')?.value).toContain('600');
});

test('without economics, neither the revenue field nor financial widgets mount', async () => {
  const { container } = await act(async () =>
    render(<ProjectDetailView {...props} permissions={['reports.cost.view']} />),
  );
  expect(container.querySelector('#detail-revenue')).toBeNull();
  expect(screen.queryByText('projects:projects.partialRevenue')).toBeNull();
  fireEvent.click(screen.getByText('projects:detail.dashboard.edit'));
  expect(screen.getAllByLabelText('projects:detail.dashboard.dragHandle')).toHaveLength(5);
  for (const key of ['kpi.totalCost', 'kpi.budgetUsed', 'charts.costVsRevenue']) {
    expect(screen.queryByText('projects:detail.' + key)).toBeNull();
  }
});

test('the project dashboard loads scoped entries and mounts all four charts', async () => {
  // Use ChartContainer’s initial dimensions in the layout-free test DOM.
  const observer = globalThis.ResizeObserver;
  const page = spyOn(entriesApi, 'listPage').mockResolvedValue({
    entries: [
      {
        id: 'e',
        userId: 'owner',
        date: '2026-12-01',
        projectId: 'p',
        projectName: 'Test',
        clientId: 'c',
        clientName: 'Test client',
        taskId: 'a',
        task: 'A',
        duration: 5,
        cost: 325,
        createdAt: 1,
        version: 1,
      },
    ],
    nextCursor: null,
  });
  try {
    Reflect.deleteProperty(globalThis, 'ResizeObserver');
    const { container } = await act(async () =>
      render(
        <ProjectDetailView
          {...props}
          permissions={[...props.permissions, 'timesheets.tracker.view']}
        />,
      ),
    );
    expect(page).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p', purpose: 'project' }),
    );
    expect(container.querySelectorAll('svg.recharts-surface')).toHaveLength(4);
    expect(screen.getByText('325,00')).toBeTruthy();
    expect(container.textContent).not.toContain('700');
  } finally {
    page.mockRestore();
    globalThis.ResizeObserver = observer;
  }
});

test('timeline follows the local date when returning after midnight', async () => {
  try {
    setSystemTime(new Date(2026, 11, 27, 23, 59));
    await act(async () => {
      render(
        <ProjectDetailView
          {...props}
          project={{ ...props.project, startDate: '2026-12-27', endDate: '2026-12-27' }}
        />,
      );
    });
    expect(screen.getByText('projects:detail.timeline.phase.inProgress')).toBeInTheDocument();
    setSystemTime(new Date(2026, 11, 28, 0, 1));
    fireEvent.focus(window);
    expect(screen.queryByText('projects:detail.timeline.phase.completed')).toBeInTheDocument();
  } finally {
    setSystemTime();
  }
});
