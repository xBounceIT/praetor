import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import type { Notification } from '../../types';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { installI18nMock } from '../helpers/i18n';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { render } from '../helpers/render';

installI18nMock();

// NotificationBell receives data via props, but the project convention is to
// stub services/api in component tests so transitive imports never hit the
// network.
mock.module('../../services/api', () => ({
  default: {
    notifications: {
      list: mock(() => Promise.resolve([] as Notification[])),
      markAsRead: mock(() => Promise.resolve()),
      markAllAsRead: mock(() => Promise.resolve()),
      delete: mock(() => Promise.resolve()),
    },
  },
  ApiError: ApiErrorStub,
  getAuthToken: () => null,
  setAuthToken: () => {},
}));

clearSpyStateAfterAll();

const NotificationBell = (await import('../../components/shared/NotificationBell')).default;

const NOW = 1_700_000_000_000;

const sampleNotifications: Notification[] = [
  {
    id: 'n1',
    userId: 'u1',
    type: 'new_projects',
    title: 'Original title',
    isRead: false,
    createdAt: NOW - 5 * 60 * 1000,
    data: { projectNames: ['Project A', 'Project B'], clientName: 'ACME' },
  },
  {
    id: 'n2',
    userId: 'u1',
    type: 'generic',
    title: 'A generic notification',
    isRead: true,
    createdAt: NOW - 2 * 60 * 60 * 1000,
  },
];

const baseProps = {
  notifications: sampleNotifications,
  unreadCount: 1,
  onMarkAsRead: () => {},
  onMarkAllAsRead: () => {},
  onDelete: () => {},
  onOpenRilPreferences: () => {},
};

const openDropdown = () =>
  fireEvent.click(screen.getByRole('button', { name: /^notifications\.title\b/ }));

describe('<NotificationBell />', () => {
  test('renders the bell button and the unread count badge when unread > 0', () => {
    render(<NotificationBell {...baseProps} unreadCount={3} />);

    const bell = screen.getByRole('button', { name: /^notifications\.title\b/ });
    expect(bell).toHaveAccessibleName('notifications.title 3');
    expect(bell.querySelector('i.fa-bell')).not.toBeNull();
    expect(screen.getByText('3')).toHaveClass('bg-destructive', 'text-background');
  });

  test('hides the unread badge when count is zero', () => {
    render(<NotificationBell {...baseProps} notifications={[]} unreadCount={0} />);
    expect(screen.getByRole('button')).toHaveAccessibleName('notifications.title');
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  test('caps the badge at "99+" when unread count exceeds 99', () => {
    render(<NotificationBell {...baseProps} notifications={[]} unreadCount={150} />);
    expect(screen.getByRole('button')).toHaveAccessibleName('notifications.title 99+');
    expect(screen.getByText('99+')).toBeInTheDocument();
  });

  test('clicking the bell opens the dropdown and renders notifications', () => {
    render(<NotificationBell {...baseProps} />);

    expect(screen.queryByText('A generic notification')).not.toBeInTheDocument();

    openDropdown();

    expect(screen.getByText('notifications.newProjects')).toBeInTheDocument();
    expect(screen.getByText('A generic notification')).toBeInTheDocument();
  });

  test('notification rows use theme tokens instead of hardcoded light colors', () => {
    render(<NotificationBell {...baseProps} />);

    openDropdown();

    const header = screen.getByText('notifications.title').closest('div');
    expect(header).not.toBeNull();
    expect(header).toHaveClass('bg-popover', 'border-border');
    expect(header?.className).not.toContain('bg-muted/50');

    const unreadTitle = screen.getByText('notifications.newProjects');
    const unreadRow = unreadTitle.closest('.group');
    expect(unreadRow).not.toBeNull();
    expect(unreadRow).toHaveClass('bg-accent', 'text-accent-foreground', 'border-border');
    expect(unreadRow?.className).not.toContain('bg-blue-50/50');
    expect(unreadTitle).toHaveClass('text-accent-foreground', 'font-medium');
    expect(unreadTitle.className).not.toContain('text-zinc-800');

    const readTitle = screen.getByText('A generic notification');
    const readRow = readTitle.closest('.group');
    expect(readRow).not.toBeNull();
    expect(readRow).toHaveClass('bg-popover', 'text-popover-foreground', 'border-border');
    expect(readRow?.className).not.toContain('bg-white');
    expect(readTitle).toHaveClass('text-muted-foreground');
    expect(readTitle.className).not.toContain('text-zinc-600');
  });

  test('project rule notifications use localized title and bell icon', () => {
    const notification: Notification = {
      id: 'n-rule',
      userId: 'u1',
      type: 'project_rule_triggered',
      title: 'Project rule triggered',
      isRead: false,
      createdAt: NOW,
      data: {
        projectId: 'p1',
        projectName: 'Project A',
        ruleId: 'pr1',
        ruleName: 'Budget warning',
      },
    };

    const { container } = render(
      <NotificationBell {...baseProps} notifications={[notification]} />,
    );

    openDropdown();

    expect(screen.getByText('notifications.projectRuleTriggered')).toBeInTheDocument();
    expect(container.querySelector('i.fa-bell')).not.toBeNull();
  });

  test('overtime notifications use the localized title with hours and date', () => {
    const notification: Notification = {
      id: 'n-overtime',
      userId: 'u1',
      type: 'overtime_recorded',
      title: 'Overtime recorded',
      isRead: false,
      createdAt: NOW,
      data: {
        userId: 'u1',
        date: '2026-05-04',
        hours: 8.5,
        source: 'tracker',
        reasons: ['daily_limit'],
      },
    };

    render(<NotificationBell {...baseProps} notifications={[notification]} />);

    openDropdown();

    expect(screen.getByText('notifications.overtimeRecorded')).toBeInTheDocument();
    expect(screen.queryByText('Overtime recorded')).not.toBeInTheDocument();
    expect(screen.queryByText('8.5h recorded on 2026-05-04')).not.toBeInTheDocument();
  });

  test('overtime notifications without data fall back to the stored title', () => {
    const notification: Notification = {
      id: 'n-overtime-no-data',
      userId: 'u1',
      type: 'overtime_recorded',
      title: 'Overtime recorded',
      isRead: false,
      createdAt: NOW,
    };

    render(<NotificationBell {...baseProps} notifications={[notification]} />);

    openDropdown();

    expect(screen.getByText('Overtime recorded')).toBeInTheDocument();
  });

  test('RIL tip renders localized guidance and opens preferences from its quick action', () => {
    const onOpenRilPreferences = mock((_returnFocus: HTMLButtonElement | null) => {});
    const onMarkAsRead = mock((_id: string) => {});
    const tip: Notification = {
      id: 'tip-ril-u1',
      userId: 'u1',
      type: 'tip',
      title: 'Set up your RIL travel preferences',
      message: 'Fallback message',
      isRead: false,
      createdAt: NOW,
      data: { tipId: 'ril_preferences', destination: 'settings/ril' },
    };

    const { container } = render(
      <NotificationBell
        {...baseProps}
        notifications={[tip]}
        onMarkAsRead={onMarkAsRead}
        onOpenRilPreferences={onOpenRilPreferences}
      />,
    );

    const bell = screen.getByRole('button', { name: /^notifications\.title\b/ });
    fireEvent.click(bell);
    expect(screen.getByText('notifications.rilPreferencesTipTitle')).toBeInTheDocument();
    expect(screen.getByText('notifications.rilPreferencesTipMessage')).toBeInTheDocument();
    expect(container.querySelector('i.fa-lightbulb')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'notifications.rilPreferencesTipAction' }));

    expect(onMarkAsRead).toHaveBeenCalledWith('tip-ril-u1');
    expect(onOpenRilPreferences).toHaveBeenCalledTimes(1);
    expect(onOpenRilPreferences).toHaveBeenCalledWith(bell);
    expect(screen.queryByText('notifications.rilPreferencesTipTitle')).not.toBeInTheDocument();
  });

  test('clicking a single-project notification uses the singular translation key', () => {
    const single: Notification = {
      id: 'n3',
      userId: 'u1',
      type: 'new_projects',
      title: 'fallback',
      isRead: false,
      createdAt: NOW,
      data: { projectNames: ['Solo'] },
    };

    render(<NotificationBell {...baseProps} notifications={[single]} />);

    openDropdown();
    expect(screen.getByText('notifications.newProject')).toBeInTheDocument();
  });

  test('empty notification list shows the noNotifications empty state', () => {
    render(<NotificationBell {...baseProps} notifications={[]} unreadCount={0} />);

    openDropdown();
    expect(screen.getByText('notifications.noNotifications')).toBeInTheDocument();
  });

  test('clicking an unread notification calls onMarkAsRead with its id', () => {
    const onMarkAsRead = mock((_id: string) => {});
    render(<NotificationBell {...baseProps} onMarkAsRead={onMarkAsRead} />);

    openDropdown();
    fireEvent.click(screen.getByText('notifications.newProjects'));

    expect(onMarkAsRead).toHaveBeenCalledWith('n1');
  });

  test('clicking an already-read notification does NOT call onMarkAsRead', () => {
    const onMarkAsRead = mock((_id: string) => {});
    render(<NotificationBell {...baseProps} onMarkAsRead={onMarkAsRead} />);

    openDropdown();
    fireEvent.click(screen.getByText('A generic notification'));

    expect(onMarkAsRead).not.toHaveBeenCalled();
  });

  test('"Mark all as read" button calls onMarkAllAsRead', () => {
    const onMarkAllAsRead = mock(() => {});
    render(<NotificationBell {...baseProps} unreadCount={2} onMarkAllAsRead={onMarkAllAsRead} />);

    openDropdown();
    fireEvent.click(screen.getByText('notifications.markAllAsRead'));

    expect(onMarkAllAsRead).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^notifications\.title/ })).toHaveFocus();
  });

  test('"Mark all as read" is hidden when unreadCount is zero', () => {
    render(<NotificationBell {...baseProps} unreadCount={0} />);

    openDropdown();
    expect(screen.queryByText('notifications.markAllAsRead')).not.toBeInTheDocument();
  });

  test('per-notification delete button calls onDelete and stops propagation', () => {
    const onDelete = mock((_id: string) => {});
    const onMarkAsRead = mock((_id: string) => {});
    render(<NotificationBell {...baseProps} onMarkAsRead={onMarkAsRead} onDelete={onDelete} />);

    openDropdown();

    const deleteButtons = screen.getAllByRole('button', { name: 'notifications.delete' });
    expect(deleteButtons.length).toBeGreaterThan(0);
    fireEvent.click(deleteButtons[0]);

    expect(onDelete).toHaveBeenCalledWith('n1');
    expect(screen.getByRole('button', { name: /^notifications\.title/ })).toHaveFocus();
    // Propagation must be stopped, otherwise the row's mark-as-read fires too.
    expect(onMarkAsRead).not.toHaveBeenCalled();
  });

  test('keyboard focus reveals Delete and Escape returns to the bell without deleting', async () => {
    const onDelete = mock(() => {});
    render(<NotificationBell {...baseProps} onDelete={onDelete} />);
    const bell = screen.getByRole('button');
    openDropdown();
    const remove = screen.getAllByRole('button', { name: 'notifications.delete' })[0];
    await act(async () => remove.focus());
    expect(remove).toHaveClass('focus-visible:opacity-100');
    fireEvent.keyDown(remove, { key: 'Escape' });
    expect(bell).toHaveFocus();
    expect(bell).toHaveAttribute('aria-expanded', 'false');
    expect(onDelete).not.toHaveBeenCalled();
  });

  test('Escape dismisses the empty panel and restores focus', () => {
    render(<NotificationBell {...baseProps} notifications={[]} unreadCount={0} />);
    const bell = screen.getByRole('button');
    bell.focus();
    openDropdown();
    expect(screen.getByText('notifications.noNotifications')).toBeInTheDocument();
    fireEvent.keyDown(bell, { key: 'Escape' });
    expect(screen.queryByText('notifications.noNotifications')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  test('moving focus outside dismisses the panel without reclaiming focus', async () => {
    render(
      <>
        <NotificationBell {...baseProps} />
        <button type="button">Next</button>
      </>,
    );
    openDropdown();
    const next = screen.getByText('Next');
    await act(async () => next.focus());
    expect(screen.queryByText('A generic notification')).not.toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  test('clicking outside the dropdown closes it', () => {
    render(
      <div>
        <div data-testid="outside">outside</div>
        <NotificationBell {...baseProps} />
      </div>,
    );

    openDropdown();
    expect(screen.getByText('A generic notification')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('outside'));

    expect(screen.queryByText('A generic notification')).not.toBeInTheDocument();
  });

  test('"Show projects" toggle expands and collapses the project list', () => {
    const projectNames = Array.from({ length: 12 }, (_, i) => 'Project ' + (i + 1));
    const notification = { ...sampleNotifications[0], data: { projectNames } };
    render(<NotificationBell {...baseProps} notifications={[notification]} />);

    openDropdown();
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(screen.getByText('notifications.showProjects'));
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(projectNames);
    fireEvent.click(screen.getByText('notifications.hideProjects'));
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('notifications.showProjects')).toBeInTheDocument();
  });

  test('clicking the bell again closes the dropdown', () => {
    render(<NotificationBell {...baseProps} />);
    const bell = screen.getByRole('button', { name: /^notifications\.title\b/ });

    fireEvent.click(bell);
    expect(screen.getByText('A generic notification')).toBeInTheDocument();

    fireEvent.click(bell);
    expect(screen.queryByText('A generic notification')).not.toBeInTheDocument();
  });
});
