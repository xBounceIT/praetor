import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type React from 'react';
import { actionIds } from '../../server/utils/actionCatalog';
import type { Role, User } from '../../types';
import { buildPermission } from '../../utils/permissions';
import { applyTheme, THEME_STORAGE_KEY } from '../../utils/theme';
import { installI18nMock } from '../helpers/i18n';

installI18nMock();

let isMobileViewport = false;
type MatchMediaListener = (event: MediaQueryListEvent) => void;
const mediaQueryListeners = new Map<string, Set<MatchMediaListener>>();

const getMediaMatches = (media: string) => {
  return media.includes('max-width') ? isMobileViewport : false;
};

const updateMediaQuery = (media: string) => {
  const event = { matches: getMediaMatches(media), media } as MediaQueryListEvent;
  for (const listener of mediaQueryListeners.get(media) ?? []) {
    listener(event);
  }
};

const setMobileViewport = (matches: boolean) => {
  isMobileViewport = matches;
  for (const media of mediaQueryListeners.keys()) {
    if (media.includes('max-width')) updateMediaQuery(media);
  }
};

window.matchMedia = (media: string) =>
  ({
    get matches() {
      return getMediaMatches(media);
    },
    media,
    onchange: null,
    addEventListener: (_type: string, callback: MatchMediaListener) => {
      const listeners = mediaQueryListeners.get(media) ?? new Set<MatchMediaListener>();
      listeners.add(callback);
      mediaQueryListeners.set(media, listeners);
    },
    removeEventListener: (_type: string, callback: MatchMediaListener) => {
      mediaQueryListeners.get(media)?.delete(callback);
    },
    addListener: (callback: MatchMediaListener) => {
      const listeners = mediaQueryListeners.get(media) ?? new Set<MatchMediaListener>();
      listeners.add(callback);
      mediaQueryListeners.set(media, listeners);
    },
    removeListener: (callback: MatchMediaListener) => {
      mediaQueryListeners.get(media)?.delete(callback);
    },
    dispatchEvent: () => false,
  }) as MediaQueryList;

const RolesView = (await import('../../components/administration/RolesView')).default;
const Layout = (await import('../../components/Layout')).default;
const DocsHubView = (await import('../../components/docs/DocsHubView')).default;
const { PageHeader } = await import('../../components/shared/PageHeader');

const mockUser: User = {
  id: 'u1',
  name: 'Test User',
  role: 'manager',
  avatarInitials: 'TU',
  username: 'testuser',
  permissions: [
    'timesheets.tracker.view',
    'timesheets.ril.view',
    'timesheets.recurring.view',
    'crm.clients.view',
  ],
};

const mockRoles: Role[] = [];
const aiReportingViewPermission = buildPermission('reports.ai_reporting', 'view');

const layout = ({ children, ...props }: Partial<React.ComponentProps<typeof Layout>>) => (
  <Layout
    activeView="timesheets/tracker"
    onViewChange={() => {}}
    onOpenUserSettings={() => {}}
    currentUser={mockUser}
    onLogout={() => {}}
    onSwitchRole={() => {}}
    roles={mockRoles}
    {...props}
  >
    {children ?? <div>content</div>}
  </Layout>
);

const renderLayout = (props: Partial<React.ComponentProps<typeof Layout>> = {}) =>
  render(layout(props));

describe('<Layout />', () => {
  afterEach(() => {
    // oxlint-disable-next-line no-restricted-properties -- Clear the same cookie as the sidebar.
    document.cookie = 'sidebar_state=; path=/; max-age=0';
  });

  test('updates the header date when returning after local midnight', () => {
    try {
      setSystemTime(new Date(2026, 2, 29, 23, 59));
      renderLayout();
      expect(screen.getByText('Sunday, March 29')).toBeVisible();
      setSystemTime(new Date(2026, 2, 30, 0, 1));
      fireEvent.focus(window);
      expect(screen.getByText('Monday, March 30')).toBeVisible();
    } finally {
      setSystemTime();
    }
  });

  test('restores the last desktop sidebar state across remounts', () => {
    const toggle = () => screen.getByRole('button', { name: 'sidebar.toggle' });
    const first = renderLayout();
    fireEvent.click(toggle());
    first.unmount();
    const second = renderLayout();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle());
    second.unmount();
    renderLayout();
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  beforeEach(() => {
    mediaQueryListeners.clear();
    setMobileViewport(false);
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  test('role sections use the same labels and icons as all sidebar modules', () => {
    renderLayout({
      currentUser: { ...mockUser, permissions: actionIds },
      children: (
        <RolesView
          roles={[
            { id: 'admin', name: 'Admin', isAdmin: true, isSystem: true, permissions: actionIds },
          ]}
          permissions={actionIds}
          onCreateRole={async () => {}}
          onRenameRole={async () => {}}
          onDeleteRole={async () => {}}
          onUpdateRolePermissions={async () => {}}
        />
      ),
    });
    const modules = screen.getAllByRole('button', { name: /^modules\./ });
    expect(modules).toHaveLength(10);
    for (const button of modules) {
      const section = within(screen.getByRole('tablist'))
        .getByText('layout:' + button.querySelector('span')?.textContent)
        .closest('[role="tab"]');
      expect(section?.querySelector('svg')?.innerHTML).toBe(button.querySelector('svg')?.innerHTML);
    }
  });

  test('shows the current module and page next to the toggle without a separate title', async () => {
    const { container } = renderLayout();
    const header = container.querySelector('main > header') as HTMLElement;
    const path = within(header).getByRole('navigation', { name: 'header.breadcrumb' });
    const current = within(path).getByRole('heading', { level: 1 });
    expect(within(path).getByText('modules.timesheets')).toBeVisible();
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).toHaveAccessibleName('routes.timeTracker');
    expect(within(header).getAllByRole('heading')).toHaveLength(1);
    expect(path.querySelector('a,button')).toBeNull();
    expect(container.querySelector('[data-slot="page-canvas"]')?.className).not.toContain(
      'rounded',
    );
    expect(container.querySelector('[data-slot="sidebar-inset"]')?.className).not.toContain(
      'rounded',
    );

    await userEvent.setup().click(within(header).getByRole('button', { name: 'sidebar.toggle' }));
    expect(within(path).getByText('modules.timesheets')).toBeVisible();
    expect(current).toHaveAccessibleName('routes.timeTracker');
    act(() => setMobileViewport(true));
    expect(path).toBeVisible();
  });

  test.each([
    { activeView: 'timesheets/tracker', isNotFound: true },
    { activeView: 'administration/roles', isNotFound: false },
  ] as const)(
    'omits the module and private route on an unavailable page ($activeView)',
    (props) => {
      renderLayout(props);
      const path = screen.getByRole('navigation', { name: 'header.breadcrumb' });
      expect(path.textContent).toBe('notFound');
      expect(path.querySelector('[data-slot="breadcrumb-separator"]')).toBeNull();
    },
  );

  test('renders the Docs heading outside the page canvas with the links inside', () => {
    const { container } = renderLayout({ activeView: 'docs', children: <DocsHubView /> });
    const header = container.querySelector('header') as HTMLElement;
    const canvas = container.querySelector('[data-slot="page-canvas"]') as HTMLElement;

    const path = within(header).getByRole('navigation', { name: 'header.breadcrumb' });
    expect(within(path).getByRole('heading', { level: 1 })).toHaveTextContent('docsHub.title');
    expect(path.querySelector('[data-slot="breadcrumb-separator"]')).toBeNull();
    expect(within(canvas).queryByRole('heading', { level: 1 })).toBeNull();
    expect(within(canvas).getAllByRole('link')).toHaveLength(2);
    expect(within(canvas).getByRole('link', { name: 'Backend' })).toHaveAttribute(
      'href',
      '/docs/api',
    );
    expect(within(canvas).getByRole('link', { name: 'App' })).toHaveAttribute(
      'href',
      '/docs/index.html',
    );
  });

  test('keeps a tabless primary action in the canvas and clears its row on navigation', () => {
    const onCreate = mock(() => {});
    const props = {
      currentUser: mockUser,
      onViewChange: () => {},
      onOpenUserSettings: () => {},
      onLogout: () => {},
      onSwitchRole: () => {},
      roles: mockRoles,
    };
    const { container, rerender } = render(
      <Layout {...props} activeView="crm/clients">
        <PageHeader
          title="Clients"
          actions={<button type="button">Filter clients</button>}
          primaryAction={
            <button type="button" onClick={onCreate}>
              Add Client
            </button>
          }
        />
        <p>Clients directory</p>
      </Layout>,
    );
    const header = within(container.querySelector('main > header') as HTMLElement);
    const scroll = container.querySelector('[data-slot="page-scroll"]') as HTMLDivElement;
    const scrollTo = mock(() => {});
    scroll.scrollTo = scrollTo;

    const path = header.getByRole('navigation', { name: 'header.breadcrumb' });
    expect(within(path).getByText('modules.crm')).toBeVisible();
    expect(within(path).getByRole('heading', { level: 1 })).toHaveTextContent('Clients');
    expect(header.getByRole('button', { name: 'Filter clients' })).toBeVisible();
    expect(within(path).queryByRole('button')).toBeNull();
    expect(header.queryByRole('button', { name: 'Add Client' })).toBeNull();
    expect(within(scroll).queryByRole('tablist')).toBeNull();
    const addClient = within(scroll).getByRole('button', { name: 'Add Client' });
    expect(addClient.closest('[data-slot="page-action-row"]')).not.toBeNull();
    fireEvent.click(addClient);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(within(scroll).getByText('Clients directory')).toBeVisible();

    rerender(
      <Layout {...props} activeView="docs">
        <DocsHubView />
      </Layout>,
    );

    expect(header.getByRole('heading', { level: 1 })).toHaveTextContent('docsHub.title');
    expect(header.queryByText('modules.crm')).toBeNull();
    expect(header.queryByRole('button', { name: 'Filter clients' })).toBeNull();
    expect(scroll.querySelector('[data-slot="page-action-row"]')).toBeNull();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  test('renders the shadcn sidebar shell and active menu state', () => {
    const { container } = renderLayout();

    const wrapper = container.querySelector('[data-slot="sidebar-wrapper"]');
    const sidebar = container.querySelector('[data-slot="sidebar"]');
    const shadcnThemeScope = container.querySelector('[data-shadcn-theme-scope]');
    const activeButtons = container.querySelectorAll(
      '[data-sidebar="menu-button"][data-active="true"]',
    );

    expect(wrapper).not.toBeNull();
    expect(sidebar).not.toBeNull();
    expect(shadcnThemeScope).not.toBeNull();
    expect(sidebar?.getAttribute('data-state')).toBe('expanded');
    expect(activeButtons.length).toBeGreaterThan(0);
    expect(screen.getAllByText('routes.timeTracker').length).toBeGreaterThan(0);
  });

  test('allows the active module to be collapsed and reopened', () => {
    renderLayout();

    const activeModule = screen.getByRole('button', { name: 'modules.timesheets' });
    expect(activeModule.getAttribute('data-state')).toBe('open');
    expect(screen.getByRole('button', { name: 'routes.timeTracker' })).toBeDefined();

    fireEvent.click(activeModule);

    expect(activeModule.getAttribute('data-state')).toBe('closed');
    expect(screen.queryByRole('button', { name: 'routes.timeTracker' })).toBeNull();

    fireEvent.click(activeModule);

    expect(activeModule.getAttribute('data-state')).toBe('open');
    expect(screen.getByRole('button', { name: 'routes.timeTracker' })).toBeDefined();
  });

  test('main content is scoped to the selected shadcn theme', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const { container } = renderLayout();

    const main = container.querySelector('[data-slot="sidebar-inset"]');
    expect(main?.hasAttribute('data-shadcn-theme-scope')).toBe(true);
    expect(main?.className).toContain('shadcn-theme-bridge');
    expect(main?.querySelector('[data-slot=page-canvas]')?.className).toContain('text-foreground');
    await waitFor(() => expect(main?.getAttribute('data-shadcn-theme')).toBe('dark'));
  });

  test('desktop sidebar keeps the selected shadcn theme after a viewport remount', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const { container } = renderLayout();

    await waitFor(() =>
      expect(
        container
          .querySelector('[data-slot="sidebar-container"]')
          ?.getAttribute('data-shadcn-theme'),
      ).toBe('dark'),
    );

    act(() => setMobileViewport(true));
    await waitFor(() =>
      expect(container.querySelector('[data-slot="sidebar-container"]')).toBeNull(),
    );

    act(() => setMobileViewport(false));

    await waitFor(() => {
      const sidebarContainer = container.querySelector('[data-slot="sidebar-container"]');
      expect(sidebarContainer?.getAttribute('data-shadcn-theme')).toBe('dark');
      expect(sidebarContainer?.className).toContain('dark');
    });
  });

  test('sidebar navigation text uses shadcn sidebar color tokens', () => {
    const { container } = renderLayout();

    const sidebarContainer = container.querySelector('[data-slot="sidebar-container"]');
    const activeButton = container.querySelector(
      '[data-sidebar="menu-button"][data-active="true"]',
    );
    const brandButton = screen.getAllByText('PRAETOR')[0]?.closest('[data-sidebar="menu-button"]');
    const brandLogoImage = brandButton?.querySelector('img');
    const brandLogo = brandLogoImage?.parentElement;
    const brandSubtitle = screen.getAllByText('PRAETOR')[1] as HTMLElement;
    const avatarFallback = screen.getByText('TU');

    expect(sidebarContainer?.className).toContain('border-sidebar-border');
    expect(sidebarContainer?.className).not.toContain('border-zinc-200');
    expect(activeButton?.className).toContain('text-sidebar-foreground');
    expect(activeButton?.className).toContain('data-[active=true]:text-sidebar-accent-foreground');
    expect(activeButton?.className).not.toContain('text-black');
    expect(brandButton?.className).toContain('text-sidebar-foreground');
    expect(brandButton?.className).toContain('hover:text-sidebar-foreground');
    expect(brandLogo?.className).toContain('text-sidebar-foreground');
    expect(brandLogo?.className).not.toContain('text-white');
    expect(brandLogo?.className).not.toContain('bg-praetor');
    expect(brandLogoImage?.className).toContain('size-full');
    expect(brandLogoImage?.className).toContain('object-cover');
    expect(brandSubtitle.className).toContain('text-sm');
    expect(brandSubtitle.className).toContain('leading-[var(--text-sm--line-height)]');
    expect(brandSubtitle.className).toContain('text-sidebar-foreground/80');
    expect(avatarFallback.className).toContain('text-sm');
    expect(avatarFallback.className).toContain('leading-[var(--text-sm--line-height)]');
    expect(avatarFallback.className).toContain('text-sidebar-foreground');
    expect(avatarFallback.className).not.toContain('text-white');
  });

  test('account dropdown uses the scoped shadcn dark theme and sidebar text tokens', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const user = userEvent.setup();
    const { container } = renderLayout();

    const trigger = screen.getByRole('button', { name: 'Test User hr:roles.manager' });
    await user.click(trigger);
    await screen.findByRole('menu');

    const dropdownContent = document.body.querySelector('[data-slot="dropdown-menu-content"]');
    const dropdownIdentity = dropdownContent?.querySelector('.text-popover-foreground');
    const dropdownRole = dropdownContent?.querySelector('.text-muted-foreground');

    expect(trigger.className).toContain('text-sidebar-foreground');
    expect(dropdownContent?.className).toContain('dark');
    expect(dropdownContent?.className).not.toContain('border-zinc-200');
    expect(dropdownContent?.className).toContain('border-border');
    expect(dropdownContent?.getAttribute('data-shadcn-theme')).toBe('dark');
    expect(dropdownIdentity).not.toBeNull();
    expect(dropdownRole).not.toBeNull();
    expect(container.ownerDocument.documentElement.classList.contains('dark')).toBe(false);
  });

  test('open account dropdown updates when shadcn theme changes', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const user = userEvent.setup();
    renderLayout();

    const trigger = screen.getByRole('button', { name: 'Test User hr:roles.manager' });
    await user.click(trigger);
    await screen.findByRole('menu');

    const dropdownContent = document.body.querySelector('[data-slot="dropdown-menu-content"]');
    expect(dropdownContent?.getAttribute('data-shadcn-theme')).toBe('light');
    expect(dropdownContent?.className).not.toContain('dark');

    act(() => {
      applyTheme('dark');
    });

    await waitFor(() => expect(dropdownContent?.getAttribute('data-shadcn-theme')).toBe('dark'));
    expect(dropdownContent?.className).toContain('dark');
  });

  test('sidebar trigger toggles desktop icon-collapse state', () => {
    const { container } = renderLayout();

    const sidebar = container.querySelector('[data-slot="sidebar"]') as HTMLElement;
    const trigger = container.querySelector('[data-sidebar="trigger"]') as HTMLButtonElement;

    expect(sidebar).not.toBeNull();
    expect(trigger).not.toBeNull();
    expect(trigger.closest('[data-slot="sidebar-inset"] header')).not.toBeNull();
    expect(sidebar.contains(trigger)).toBe(false);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(sidebar.getAttribute('data-state')).toBe('expanded');

    fireEvent.click(trigger);

    expect(sidebar.getAttribute('data-state')).toBe('collapsed');
    expect(sidebar.getAttribute('data-collapsible')).toBe('icon');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(sidebar.getAttribute('data-state')).toBe('expanded');
  });

  test('keeps branding static and the version directly above the account menu', () => {
    const { container } = renderLayout();
    const header = container.querySelector('[data-sidebar="header"]') as HTMLElement;
    expect(within(header).getAllByText('PRAETOR')).toHaveLength(2);
    expect(
      header.querySelector('button, a, select, [role="combobox"], [aria-haspopup]'),
    ).toBeNull();
    const footer = container.querySelector('[data-sidebar="footer"]') as HTMLElement;
    const version = within(footer).getByText(/^Praetor v/);
    expect(version.nextElementSibling).toContainElement(within(footer).getByRole('button'));
    expect(screen.getByRole('button', { name: 'routes.timeTracker' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('compact icons never open hidden routes or change the expanded groups', async () => {
    const user = userEvent.setup();
    const onViewChange = mock(() => {});
    renderLayout({ onViewChange });
    const crm = () => screen.getByRole('button', { name: 'modules.crm' });
    const timesheets = () => screen.getByRole('button', { name: 'modules.timesheets' });
    await user.click(crm());
    await user.click(timesheets());
    await user.click(screen.getByRole('button', { name: 'sidebar.collapse' }));
    expect(crm()).toHaveAttribute('aria-expanded', 'false');
    expect(crm()).toHaveAttribute('aria-disabled', 'true');
    await user.click(crm());
    act(() => timesheets().focus());
    await user.keyboard('{Enter}');
    expect(screen.queryByText('routes.clients')).toBeNull();
    expect(screen.queryByRole('button', { name: 'routes.timeTracker' })).toBeNull();
    expect(onViewChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'sidebar.expand' }));
    expect(crm()).toHaveAttribute('aria-expanded', 'true');
    expect(timesheets()).toHaveAttribute('aria-expanded', 'false');
  });

  test('collapsing by shortcut keeps focus out of the hidden submenu', async () => {
    renderLayout();
    const user = userEvent.setup();
    const route = screen.getByRole('button', { name: 'routes.timeTracker' });
    act(() => route.focus());
    await user.keyboard('{Control>}b{/Control}');
    expect(screen.getByRole('button', { name: 'sidebar.toggle' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'routes.timeTracker' })).toBeNull();
  });

  test('uses the localized detail label while the project is loading', () => {
    renderLayout({
      activeView: 'projects/detail',
      currentUser: {
        ...mockUser,
        permissions: ['projects.manage.view', 'projects.details.view'],
      },
    });
    const path = screen.getByRole('navigation', { name: 'header.breadcrumb' });
    expect(within(path).getByText('modules.projects')).toBeVisible();
    expect(
      within(path).getByRole('heading', { level: 1, name: 'titles.projectDetail' }),
    ).toBeVisible();
  });

  test('projects sidebar exposes Commesse/Jobs and keeps tasks as an internal tab route', async () => {
    const onViewChange = mock(() => {});
    const user = userEvent.setup();
    renderLayout({
      activeView: 'projects/tasks',
      onViewChange,
      currentUser: {
        ...mockUser,
        permissions: ['projects.tasks.view', 'projects.resales.view', 'projects.economics.view'],
      },
    });

    expect(screen.getByRole('button', { name: 'modules.projects' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'routes.commissions' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'routes.resales' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'routes.tasks' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'routes.commissions' }));

    expect(onViewChange).toHaveBeenCalledWith('projects/tasks');
  });

  test('permission-filtered modules hide inaccessible routes', () => {
    renderLayout();

    expect(screen.getByRole('button', { name: 'modules.timesheets' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'modules.crm' })).toBeDefined();
    expect(screen.getAllByText('routes.timeTracker').length).toBeGreaterThan(0);
    expect(screen.queryByText('routes.suppliers')).toBeNull();
    expect(screen.queryByText('modules.accounting')).toBeNull();
  });

  test('RIL navigation uses the dedicated RIL view permission', () => {
    const { rerender } = renderLayout({
      currentUser: {
        ...mockUser,
        permissions: ['timesheets.tracker.view'],
      },
    });

    expect(screen.queryByText('routes.ril')).toBeNull();

    rerender(
      <Layout
        activeView="timesheets/ril"
        onViewChange={() => {}}
        onOpenUserSettings={() => {}}
        currentUser={{
          ...mockUser,
          permissions: ['timesheets.ril.view'],
        }}
        onLogout={() => {}}
        onSwitchRole={() => {}}
        roles={mockRoles}
      >
        <div>content</div>
      </Layout>,
    );

    expect(screen.getAllByText('routes.ril').length).toBeGreaterThan(0);
  });

  test('all-scope client view permission exposes the CRM clients route', () => {
    renderLayout({
      currentUser: {
        ...mockUser,
        permissions: ['timesheets.tracker.view', 'crm.clients_all.view'],
      },
    });

    expect(screen.getByRole('button', { name: 'modules.crm' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'modules.crm' }));
    expect(screen.getByRole('button', { name: 'routes.clients' })).toBeDefined();
    expect(screen.queryByText('routes.suppliers')).toBeNull();
  });

  test('reports module stays visible with disabled AI reporting route when feature is off', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const onViewChange = mock(() => {});
    const user = userEvent.setup();
    renderLayout({
      onViewChange,
      isAiReportingEnabled: false,
      currentUser: {
        ...mockUser,
        permissions: [...(mockUser.permissions ?? []), aiReportingViewPermission],
      },
    });

    expect(screen.getByRole('button', { name: 'modules.reports' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'modules.reports' }));
    const aiReportingButton = screen.getByRole('button', { name: 'routes.aiReporting' });

    expect(aiReportingButton).toBeDisabled();

    fireEvent.click(aiReportingButton);

    expect(onViewChange).not.toHaveBeenCalled();

    await user.hover(aiReportingButton.parentElement as HTMLElement);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('sidebar.aiReportingDisabled');
    const tooltipContent = document.body.querySelector('[data-slot="tooltip-content"]');
    expect(tooltipContent?.getAttribute('data-shadcn-theme')).toBe('dark');
    expect(tooltipContent?.className).toContain('dark');
    expect(tooltipContent?.className).toContain('bg-primary');
    expect(tooltipContent?.className).toContain('text-primary-foreground');
  });

  test('AI reporting route is disabled by default while feature settings are unresolved', () => {
    const onViewChange = mock(() => {});
    renderLayout({
      onViewChange,
      currentUser: {
        ...mockUser,
        permissions: [...(mockUser.permissions ?? []), aiReportingViewPermission],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'modules.reports' }));
    const aiReportingButton = screen.getByRole('button', { name: 'routes.aiReporting' });

    expect(aiReportingButton).toBeDisabled();

    fireEvent.click(aiReportingButton);

    expect(onViewChange).not.toHaveBeenCalled();
  });

  test('AI reporting route remains clickable when feature is on', () => {
    const onViewChange = mock(() => {});
    renderLayout({
      onViewChange,
      isAiReportingEnabled: true,
      currentUser: {
        ...mockUser,
        permissions: [...(mockUser.permissions ?? []), aiReportingViewPermission],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'modules.reports' }));
    const aiReportingButton = screen.getByRole('button', { name: 'routes.aiReporting' });

    expect(aiReportingButton).not.toBeDisabled();

    fireEvent.click(aiReportingButton);

    expect(onViewChange).toHaveBeenCalledWith('reports/ai-reporting');
  });

  test('keeps the expanded group and uses the latest navigation callback after a rerender', () => {
    const first = mock(() => {});
    const next = mock(() => {});
    const { rerender } = renderLayout({ onViewChange: first });
    fireEvent.click(screen.getByRole('button', { name: 'modules.crm' }));

    rerender(layout({ onViewChange: next }));

    fireEvent.click(screen.getByRole('button', { name: 'routes.clients' }));
    expect(first).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith('crm/clients');
  });

  test('active module expands when active view changes', () => {
    const { rerender } = renderLayout();

    const inactiveModule = screen.getByRole('button', { name: 'modules.crm' });
    fireEvent.click(inactiveModule);
    fireEvent.click(inactiveModule);
    expect(inactiveModule.getAttribute('data-state')).toBe('closed');

    rerender(layout({ activeView: 'crm/clients' }));

    expect(screen.getByRole('button', { name: 'modules.crm' }).getAttribute('data-state')).toBe(
      'open',
    );
  });

  test('mobile route click closes the sidebar sheet', () => {
    setMobileViewport(true);
    const onViewChange = mock(() => {});
    renderLayout({ onViewChange });

    fireEvent.click(screen.getByRole('button', { name: 'sidebar.toggle' }));
    expect(screen.getByRole('dialog')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'routes.recurringTasks' }));

    expect(onViewChange).toHaveBeenCalledWith('timesheets/recurring');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('mobile user menu settings closes the sidebar sheet', async () => {
    setMobileViewport(true);
    const onViewChange = mock(() => {});
    const onOpenUserSettings = mock(() => {});
    const user = userEvent.setup();
    renderLayout({ onViewChange, onOpenUserSettings });

    const sidebar = screen.getByRole('button', { name: 'sidebar.toggle' });
    fireEvent.click(sidebar);
    expect(screen.getByRole('dialog')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Test User hr:roles.manager' }));
    await user.click(await screen.findByRole('menuitem', { name: 'menu.settings' }));

    expect(onOpenUserSettings).toHaveBeenCalledWith(sidebar);
    expect(onViewChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('account dropdown documentation item navigates to documentation hub', async () => {
    const onViewChange = mock(() => {});
    const user = userEvent.setup();
    renderLayout({ onViewChange });

    await user.click(screen.getByRole('button', { name: 'Test User hr:roles.manager' }));
    await user.click(await screen.findByRole('menuitem', { name: 'menu.documentation' }));

    expect(onViewChange).toHaveBeenCalledWith('docs');
  });

  test('keeps logout in the keyboard-accessible account menu when expanded or collapsed', async () => {
    const onOpenUserSettings = mock(() => {});
    const onLogout = mock(() => {});
    const user = userEvent.setup();
    const { container } = renderLayout({ onOpenUserSettings, onLogout });
    const footer = container.querySelector('[data-slot="sidebar-footer"]') as HTMLElement;
    const account = within(footer).getByRole('button', { name: /Test User/ });
    expect(within(footer).getAllByRole('button')).toEqual([account]);
    act(() => account.focus());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menuitem', { name: 'menu.settings' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'menu.documentation' })).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(account).toHaveFocus());

    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('menuitem', { name: 'menu.logout' }));
    expect(onLogout).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'sidebar.toggle' }));
    await user.click(account);
    expect(await screen.findByRole('menuitem', { name: 'menu.logout' })).toBeVisible();
    await user.click(await screen.findByRole('menuitem', { name: 'menu.settings' }));
    expect(onOpenUserSettings).toHaveBeenCalledWith(account);
  });

  test('mobile account menu retains logout after collapsing on desktop', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const onOpenUserSettings = mock(() => {});
    const user = userEvent.setup();
    renderLayout({ onOpenUserSettings });

    await user.click(screen.getByRole('button', { name: 'sidebar.toggle' }));
    act(() => setMobileViewport(true));
    const trigger = screen.getByRole('button', { name: 'sidebar.toggle' });
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-shadcn-theme', 'dark');

    const dialog = within(screen.getByRole('dialog', { name: 'workspace' }));
    expect(dialog.getByText(/^Praetor v/)).toBeDefined();
    expect(dialog.getByRole('button', { name: 'routes.timeTracker' })).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'menu.settings' })).toBeNull();
    expect(dialog.queryByRole('button', { name: 'menu.logout' })).toBeNull();
    await user.click(dialog.getByRole('button', { name: /Test User/ }));
    expect(await screen.findByRole('menuitem', { name: 'menu.logout' })).toBeVisible();
    await user.click(await screen.findByRole('menuitem', { name: 'menu.settings' }));
    expect(onOpenUserSettings).toHaveBeenCalledWith(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  });

  test('returns focus to the mobile sidebar toggle when the drawer close button is used', async () => {
    setMobileViewport(true);
    const user = userEvent.setup();
    renderLayout();
    const trigger = screen.getByRole('button', { name: 'sidebar.toggle' });
    act(() => trigger.focus());
    await user.keyboard('{Enter}');
    const drawer = within(screen.getByRole('dialog'));
    await user.click(drawer.getByRole('button', { name: 'common:buttons.close' }));
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  test('closes the mobile drawer on the first Escape when a module has focus', async () => {
    setMobileViewport(true);
    const user = userEvent.setup();
    renderLayout();
    const trigger = screen.getByRole('button', { name: 'sidebar.toggle' });
    await user.click(trigger);
    const drawer = screen.getByRole('dialog');
    const module = within(drawer).getByRole('button', { name: 'modules.crm' });
    await waitFor(() => expect(module).toHaveFocus());
    expect(module).not.toHaveAttribute('aria-describedby');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('<Layout /> sidebar branding', () => {
  const CUSTOM_LOGO = '/api/branding/logo?v=1';

  beforeEach(() => {
    mediaQueryListeners.clear();
    setMobileViewport(false);
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  const brandImgVia = (label: string) =>
    screen
      .getAllByText(label)[0]
      .closest('[data-sidebar="menu-button"]')
      ?.querySelector('img') as HTMLImageElement | null;

  test('keeps the product wordmark and shows the company name as the sidebar subtitle', () => {
    renderLayout({ companyName: 'Acme', logoUrl: CUSTOM_LOGO });

    // The sidebar keeps the Praetor product wordmark in the header...
    expect(screen.getByText('PRAETOR')).toBeDefined();
    // ...and shows the configurable company name where the role/workspace label used to be.
    expect(screen.getByText('Acme')).toBeDefined();
    // The footer remains the Praetor product/version label.
    expect(screen.getByText(/^Praetor v/)).toBeDefined();
    expect(screen.queryByText(/^Acme v/)).toBeNull();
    // Feature (a): the uploaded logo URL is used as the sidebar icon, as-is.
    expect(brandImgVia('PRAETOR')?.getAttribute('src')).toBe(CUSTOM_LOGO);
  });

  test('falls back to the PRAETOR wordmark, PRAETOR subtitle, and bundled favicon when no branding is set', () => {
    renderLayout();

    expect(screen.getAllByText('PRAETOR')).toHaveLength(2);
    const src = brandImgVia('PRAETOR')?.getAttribute('src') ?? '';
    // The bundled favicon import resolves to a non-empty asset reference, never the API logo URL.
    expect(src.length).toBeGreaterThan(0);
    expect(src).not.toBe(CUSTOM_LOGO);
  });

  test('falls back to the bundled favicon when the custom sidebar logo fails to load', () => {
    renderLayout({ companyName: 'Acme', logoUrl: CUSTOM_LOGO });

    const img = brandImgVia('PRAETOR');
    expect(img?.getAttribute('src')).toBe(CUSTOM_LOGO);

    // Mirrors the server contract: a logo whose file is gone on disk 404s, so the <img> errors.
    fireEvent.error(img as HTMLImageElement);

    // The icon reverts to the bundled favicon instead of leaving a broken image.
    expect(brandImgVia('PRAETOR')?.getAttribute('src')).not.toBe(CUSTOM_LOGO);
  });
});
