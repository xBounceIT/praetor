import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Client, Project, ProjectTask } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();

const DailyView = (await import('../../../components/timesheet/DailyView')).default;

const alphaCatalog = {
  clients: [{ id: 'client-alpha', name: 'Alpha Client' }] satisfies Client[],
  projects: [
    { id: 'project-alpha', name: 'Alpha Project', clientId: 'client-alpha' },
  ] satisfies Project[],
  projectTasks: [
    { id: 'task-alpha', name: 'Alpha Task', projectId: 'project-alpha' },
  ] satisfies ProjectTask[],
};

const betaCatalog = {
  clients: [{ id: 'client-beta', name: 'Beta Client' }] satisfies Client[],
  projects: [
    { id: 'project-beta', name: 'Beta Project', clientId: 'client-beta' },
  ] satisfies Project[],
  projectTasks: [
    { id: 'task-beta', name: 'Beta Task', projectId: 'project-beta' },
  ] satisfies ProjectTask[],
};

const expiredCatalog = {
  clients: [{ id: 'client-expired', name: 'Expired Client' }] satisfies Client[],
  projects: [
    {
      id: 'project-expired',
      name: 'Expired Project',
      clientId: 'client-expired',
      endDate: '2000-01-01',
    },
  ] satisfies Project[],
  projectTasks: [
    { id: 'task-expired', name: 'Expired Task', projectId: 'project-expired' },
  ] satisfies ProjectTask[],
};

// onAddCustomTask + currency are required on DailyView. Tests that never exercise the modal
// don't care about their values; provide harmless defaults so callers can spread these into
// the test's props.
const defaultModalProps = {
  onAddCustomTask: mock(() => Promise.resolve(undefined)) as never,
  currency: '$',
};

test('the daily heading uses the selected local day even across DST changes', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    for (const date of ['2026-03-08', '2026-11-01', '2026-12-22']) {
      const { unmount } = render(
        <DailyView
          {...defaultModalProps}
          {...alphaCatalog}
          onAdd={() => {}}
          selectedDate={date}
          permissions={[]}
          dailyGoal={8}
          currentDayTotal={0}
        />,
      );
      const local = new Date(date + 'T12:00:00');
      expect(
        screen.getByText(local.toLocaleDateString(undefined, { weekday: 'long' })),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          local.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
        ),
      ).toBeInTheDocument();
      unmount();
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('names the location selector independently of the selected location', () => {
  render(
    <DailyView
      {...defaultModalProps}
      {...alphaCatalog}
      onAdd={mock(() => {})}
      selectedDate="2026-05-11"
      permissions={[]}
      dailyGoal={8}
      currentDayTotal={0}
    />,
  );

  expect(screen.getByRole('combobox', { name: 'entry.location' })).toHaveTextContent(
    'entry.locationTypes.remote',
  );
});

describe('<DailyView /> RBAC catalog sync', () => {
  test('rerendering with another scoped catalog replaces stale selections', async () => {
    const props = {
      onAdd: mock(() => {}),
      selectedDate: '2026-05-11',
      permissions: [],
      dailyGoal: 8,
      currentDayTotal: 0,
      ...defaultModalProps,
    };

    const { rerender } = render(<DailyView {...props} {...alphaCatalog} />);

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Client');
      expect(document.body).toHaveTextContent('Alpha Project');
      expect(document.body).toHaveTextContent('Alpha Task');
    });

    rerender(<DailyView {...props} {...betaCatalog} />);

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Beta Client');
      expect(document.body).toHaveTextContent('Beta Project');
      expect(document.body).toHaveTextContent('Beta Task');
      expect(document.body).not.toHaveTextContent('Alpha Client');
      expect(document.body).not.toHaveTextContent('Alpha Project');
      expect(document.body).not.toHaveTextContent('Alpha Task');
    });
  });

  test('rerendering with empty scoped catalogs clears stale selections', async () => {
    const props = {
      onAdd: mock(() => {}),
      selectedDate: '2026-05-11',
      permissions: [],
      dailyGoal: 8,
      currentDayTotal: 0,
      ...defaultModalProps,
    };

    const { rerender } = render(<DailyView {...props} {...alphaCatalog} />);

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Client');
    });

    rerender(<DailyView {...props} clients={[]} projects={[]} projectTasks={[]} />);

    await waitFor(() => {
      expect(document.body).not.toHaveTextContent('Alpha Client');
      expect(document.body).not.toHaveTextContent('Alpha Project');
      expect(document.body).not.toHaveTextContent('Alpha Task');
    });
  });

  test('opens the task form modal with the current project pre-filled and locked when Custom task is selected', async () => {
    const props = {
      onAdd: mock(() => {}),
      selectedDate: '2026-05-11',
      permissions: ['projects.tasks.create'],
      dailyGoal: 8,
      currentDayTotal: 0,
      onAddCustomTask: mock(() => Promise.resolve(undefined)) as never,
      currency: '$',
    };

    render(
      <DailyView
        {...props}
        clients={alphaCatalog.clients}
        projects={alphaCatalog.projects}
        projectTasks={[]}
      />,
    );

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Project');
    });

    // Open the task SelectControl popover and pick the "+ Custom Task..." option.
    fireEvent.click(document.querySelectorAll('button[aria-expanded]')[2]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByText('entry.customTask'));

    // The TaskFormModal dialog appears with the "Create new task" title.
    await waitFor(() => {
      expect(screen.getByText('tasks.createNewTask')).toBeInTheDocument();
    });

    // The Project field (inside the dialog) is rendered with the DailyView selection and is disabled.
    const projectTrigger = document.getElementById('task-project') as HTMLButtonElement;
    expect(projectTrigger).toBeInTheDocument();
    expect(projectTrigger.disabled).toBe(true);
    expect(projectTrigger).toHaveTextContent('Alpha Project');
  });

  test('retries custom task creation with the locked project and the same intent', async () => {
    const onAdd = mock(() => {});
    const createdTask: ProjectTask = {
      id: 'task-new',
      name: 'Onboarding call',
      projectId: 'project-alpha',
    };
    const onAddCustomTask = mock(() => Promise.resolve(createdTask)).mockRejectedValueOnce(
      new Error('Response lost'),
    );

    render(
      <DailyView
        onAdd={onAdd}
        selectedDate="2026-05-11"
        permissions={['projects.tasks.create']}
        dailyGoal={8}
        currentDayTotal={0}
        onAddCustomTask={onAddCustomTask as never}
        currency="$"
        clients={alphaCatalog.clients}
        projects={alphaCatalog.projects}
        projectTasks={[]}
      />,
    );

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Project');
    });

    // Open the task select, pick "+ Custom Task...", then fill the modal name field.
    fireEvent.click(document.querySelectorAll('button[aria-expanded]')[2]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByText('entry.customTask'));

    const nameInput = (await screen.findByPlaceholderText(
      'tasks.taskNamePlaceholder',
    )) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Onboarding call' } });

    fireEvent.click(screen.getByRole('button', { name: 'tasks.addTask' }));

    // Wait for the create call. The first arg is the name; the second is the locked project id.
    await waitFor(() => {
      expect(onAddCustomTask).toHaveBeenCalledTimes(1);
    });
    const callArgs = (onAddCustomTask as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect(callArgs[0]).toBe('Onboarding call');
    expect(callArgs[1]).toBe('project-alpha');
    expect(callArgs[5]).toMatch(/^[0-9a-f-]{36}$/);
    const retry = screen.getByRole('button', { name: 'tasks.addTask' });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await waitFor(() => expect(onAddCustomTask).toHaveBeenCalledTimes(2));
    const retryArgs = (onAddCustomTask as unknown as { mock: { calls: unknown[][] } }).mock
      .calls[1];
    expect(retryArgs[5]).toBe(callArgs[5]);
  });

  test('clears stale task name when the selected project has no scoped tasks', async () => {
    const onAdd = mock(() => {});
    const props = {
      onAdd,
      selectedDate: '2026-05-11',
      permissions: [],
      dailyGoal: 8,
      currentDayTotal: 0,
      ...defaultModalProps,
    };

    const { rerender } = render(<DailyView {...props} {...alphaCatalog} />);

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Task');
    });

    rerender(
      <DailyView
        {...props}
        clients={alphaCatalog.clients}
        projects={alphaCatalog.projects}
        projectTasks={[]}
      />,
    );

    await waitFor(() => {
      expect(document.body).not.toHaveTextContent('Alpha Task');
    });

    fireEvent.change(screen.getByPlaceholderText('0,0'), { target: { value: '1' } });
    fireEvent.change(screen.getByPlaceholderText('entry.notesPlaceholder'), {
      target: { value: 'Validated task selection' },
    });
    fireEvent.click(screen.getByText('entry.logTime'));

    await waitFor(() => {
      expect(onAdd).not.toHaveBeenCalled();
      expect(document.body).toHaveTextContent('entry.taskRequired');
    });
  });

  test('disables submit until hours and notes are both filled', async () => {
    const onAdd = mock(() => {});
    const props = {
      onAdd,
      selectedDate: '2026-05-11',
      permissions: [],
      dailyGoal: 8,
      currentDayTotal: 0,
      ...defaultModalProps,
    };

    render(<DailyView {...props} {...alphaCatalog} />);

    const submitButton = await screen.findByText('entry.logTime');
    expect(submitButton).toBeDisabled();

    const hoursInput = screen.getByPlaceholderText('0,0');
    const notesInput = screen.getByPlaceholderText('entry.notesPlaceholder');

    fireEvent.change(hoursInput, { target: { value: '1,5' } });
    expect(submitButton).toBeDisabled();

    fireEvent.change(notesInput, { target: { value: '   ' } });
    expect(submitButton).toBeDisabled();

    const form = submitButton.closest('form');
    if (!form) throw new Error('Expected the log time button to belong to a form.');
    fireEvent.submit(form);
    expect(onAdd).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent('entry.notesRequired');

    fireEvent.change(notesInput, { target: { value: 'Implemented validation' } });
    expect(submitButton).not.toBeDisabled();

    fireEvent.change(notesInput, { target: { value: '' } });
    expect(submitButton).toBeDisabled();

    fireEvent.change(notesInput, { target: { value: 'Implemented validation' } });
    fireEvent.change(hoursInput, { target: { value: '0' } });
    expect(submitButton).toBeDisabled();

    fireEvent.change(hoursInput, { target: { value: '' } });
    expect(submitButton).toBeDisabled();
  });

  test('keeps notes single-line and submits with Enter only when enabled', async () => {
    const onAdd = mock(() => {});
    render(
      <DailyView
        {...alphaCatalog}
        {...defaultModalProps}
        onAdd={onAdd}
        selectedDate="2026-05-11"
        permissions={[]}
        dailyGoal={8}
        currentDayTotal={0}
      />,
    );

    const notes = screen.getByPlaceholderText('entry.notesPlaceholder');
    fireEvent.change(notes, { target: { value: 'API\nwork' } });
    expect(notes).toHaveValue('API work');
    fireEvent.keyDown(notes, { key: 'Enter' });
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('0,0'), { target: { value: '1,5' } });
    fireEvent.keyDown(notes, { key: 'Enter', ctrlKey: true });
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.keyDown(notes, { key: 'Enter' });
    await waitFor(() => expect(notes).toHaveValue(''));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ notes: 'API work', duration: 1.5 }),
      expect.any(String),
    );
  });

  test('cancels or removes a draft recurrence without submitting or clearing hours', async () => {
    const onAdd = mock(() => {});
    const onMakeRecurring = mock(async () => true);
    render(
      <DailyView
        {...alphaCatalog}
        {...defaultModalProps}
        onAdd={onAdd}
        onMakeRecurring={onMakeRecurring}
        selectedDate="2026-05-11"
        permissions={['projects.tasks.update']}
        dailyGoal={8}
        currentDayTotal={0}
      />,
    );
    const repeat = screen.getByRole('button', { name: 'entry.repeatTask' });
    const hours = screen.getByPlaceholderText('0,0');
    const notes = screen.getByPlaceholderText('entry.notesPlaceholder');
    fireEvent.change(hours, { target: { value: '2' } });
    fireEvent.change(notes, { target: { value: 'draft' } });

    const edit = async (action: string) => {
      fireEvent.click(repeat);
      const popup = await screen.findByRole('dialog', { name: 'entry.repeatTask' });
      expect(popup).toHaveAttribute('data-slot', 'popover-content');
      expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
      if (action === 'Escape') fireEvent.keyDown(popup, { key: action });
      else fireEvent.click(within(popup).getByRole('button', { name: action }));
      await waitFor(() => expect(popup).not.toBeInTheDocument());
    };
    await edit('common:buttons.cancel');
    expect(repeat).toHaveAttribute('aria-pressed', 'false');
    await edit('common:buttons.apply');
    await edit('Escape');
    await edit('common:buttons.cancel');
    expect(repeat).toHaveAttribute('aria-pressed', 'true');
    await edit('entry.noRepeat');
    expect(repeat).toHaveAttribute('aria-pressed', 'false');
    expect(hours).toHaveValue('2');
    expect(notes).toHaveValue('draft');
    expect(onAdd).not.toHaveBeenCalled();
    expect(onMakeRecurring).not.toHaveBeenCalled();
  });

  test('keeps rejected hours and skips repeat until the entry is saved', async () => {
    const onMakeRecurring = mock(async () => false);
    const onAdd = mock(async (_draft: unknown, _key?: string) => false);
    const props = {
      ...alphaCatalog,
      ...defaultModalProps,
      selectedDate: '2026-05-11',
      dailyGoal: 8,
      currentDayTotal: 0,
      onAdd,
      onMakeRecurring,
    };
    const { rerender } = render(<DailyView {...props} permissions={[]} />);
    expect(screen.queryByRole('button', { name: 'entry.repeatTask' })).toBeNull();
    rerender(<DailyView {...props} permissions={['projects.tasks.update']} />);
    const repeat = await screen.findByRole('button', { name: 'entry.repeatTask' });
    fireEvent.click(repeat);
    fireEvent.click(await screen.findByText('common:buttons.apply'));
    await waitFor(() => expect(repeat).toHaveAttribute('aria-pressed', 'true'));
    expect(onMakeRecurring).not.toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
    const hours = screen.getByPlaceholderText('0,0');
    const notes = screen.getByPlaceholderText('entry.notesPlaceholder');
    fireEvent.change(hours, { target: { value: '2' } });
    fireEvent.change(notes, { target: { value: 'draft' } });
    const submit = screen.getByText('entry.logTime');
    fireEvent.click(submit);
    await waitFor(() => expect(submit.closest('button')).toBeEnabled());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onMakeRecurring).not.toHaveBeenCalled();
    expect(notes).toHaveValue('draft');
    expect(hours).toHaveValue('2');
    onAdd.mockResolvedValueOnce(true);
    fireEvent.click(submit);
    await waitFor(() => expect(onMakeRecurring).toHaveBeenCalledTimes(1));
    expect(onMakeRecurring).toHaveBeenCalledWith(
      'task-alpha',
      'weekly',
      '2026-05-11',
      undefined,
      2,
    );
    expect(repeat).toHaveAttribute('aria-pressed', 'false');
    expect(onAdd.mock.calls[0][1]).toBeTruthy();
    expect(onAdd.mock.calls[1][1]).toBe(onAdd.mock.calls[0][1]);
    expect(notes).toHaveValue('');
  });

  test('submits trimmed notes when hours and notes are valid', async () => {
    const onAdd = mock(() => {});

    render(
      <DailyView
        onAdd={onAdd}
        selectedDate="2026-05-11"
        permissions={[]}
        dailyGoal={8}
        currentDayTotal={0}
        {...defaultModalProps}
        {...alphaCatalog}
      />,
    );

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Alpha Task');
    });

    fireEvent.change(screen.getByPlaceholderText('0,0'), { target: { value: '2' } });
    fireEvent.change(screen.getByPlaceholderText('entry.notesPlaceholder'), {
      target: { value: '  API work  ' },
    });
    fireEvent.click(screen.getByText('entry.logTime'));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    const payload = (onAdd as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0] as {
      notes: string;
      duration: number;
      task: string;
    };
    expect(payload.notes).toBe('API work');
    expect(payload.duration).toBe(2);
    expect(payload.task).toBe('Alpha Task');
    expect(payload).toMatchObject({ taskId: 'task-alpha' });
  });

  test('hides expired projects without the expired-project override permission', async () => {
    render(
      <DailyView
        onAdd={mock(() => {})}
        selectedDate="2026-05-11"
        permissions={[]}
        dailyGoal={8}
        currentDayTotal={0}
        {...defaultModalProps}
        {...expiredCatalog}
      />,
    );

    await waitFor(() => {
      expect(document.body).not.toHaveTextContent('Expired Project');
      expect(document.body).not.toHaveTextContent('Expired Task');
    });
  });

  test('shows expired projects with the expired-project override permission', async () => {
    render(
      <DailyView
        onAdd={mock(() => {})}
        selectedDate="2026-05-11"
        permissions={['timesheets.expired_projects.create']}
        dailyGoal={8}
        currentDayTotal={0}
        {...defaultModalProps}
        {...expiredCatalog}
      />,
    );

    await waitFor(() => {
      expect(document.body).toHaveTextContent('Expired Project');
      expect(document.body).toHaveTextContent('Expired Task');
    });
  });
});
