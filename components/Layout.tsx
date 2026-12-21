import {
  BarChart3,
  Box,
  Building,
  Calculator,
  CalendarDays,
  ClipboardList,
  Clock,
  FileSignature,
  FileText,
  Folder,
  FolderTree,
  GitFork,
  Handshake,
  ListChecks,
  type LucideIcon,
  Mail,
  PackageOpen,
  MonitorSmartphone,
  Server,
  BadgeCheck,
  Receipt,
  Repeat,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Truck,
  User,
  UserCheck,
  UserCog,
  Users,
  Webhook,
} from 'lucide-react';
import type React from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppSidebar } from '@/components/app-sidebar';
import type { SidebarModuleItem, SidebarRouteItem } from '@/components/nav-main';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { getShadcnThemeClassName, useResolvedShadcnTheme } from '@/components/ui/use-shadcn-theme';
import { PageHeaderOutletContext } from '@/contexts/PageHeaderOutletContext';
import { cn } from '@/lib/utils';
import type { Notification, User as PraetorUser, Role, View } from '../types';
import { buildPermission, hasPermission, hasViewAccess } from '../utils/permissions';
import { applyTheme, getTheme } from '../utils/theme';
import NotificationBell from './shared/NotificationBell';

interface Module {
  id: string;
  name: string;
  icon: LucideIcon;
  routes: RouteConfig[];
}

interface RouteConfig {
  view: View;
  label: string;
  icon: LucideIcon;
  title?: string;
  activeViews?: Partial<Record<View, true>>;
}

const fallbackRouteTitleKey = (view: View) =>
  `routes.${view
    .split('/')
    .pop()
    ?.replace(/-([a-z])/g, (match) => match[1].toUpperCase())}`;

const EMPTY_NOTIFICATIONS: Notification[] = [];

const formatTodayLabel = (language: string) =>
  new Date().toLocaleDateString(language, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

const SUB_PAGE_TITLE_KEY: Partial<Record<View, string>> = {
  'projects/detail': 'titles.projectDetail',
};

const getModuleFromRoute = (route: View): string => {
  if (route === 'docs' || route.startsWith('docs/')) return 'docs';
  if (route.startsWith('timesheets/')) return 'timesheets';
  if (route.startsWith('crm/')) return 'crm';
  if (route.startsWith('sales/')) return 'sales';
  if (route.startsWith('catalog/')) return 'catalog';
  if (route.startsWith('inventory/')) return 'inventory';
  if (route.startsWith('hr/')) return 'hr';
  if (route.startsWith('projects/')) return 'projects';
  if (route.startsWith('accounting/')) return 'accounting';
  if (route.startsWith('reports/')) return 'reports';
  if (route.startsWith('administration/')) return 'administration';
  return 'timesheets';
};

export interface LayoutProps {
  children: React.ReactNode;
  activeView: View;
  onViewChange: (view: View) => void;
  currentUser: PraetorUser;
  onLogout: () => void;
  onSwitchRole: (roleId: string) => void;
  roles: Role[];
  isNotFound?: boolean;
  isAiReportingEnabled?: boolean;
  companyName?: string | null;
  logoUrl?: string | null;
  notifications?: Notification[];
  unreadNotificationCount?: number;
  onMarkNotificationAsRead?: (id: string) => void;
  onMarkAllNotificationsAsRead?: () => void;
  onDeleteNotification?: (id: string) => void;
  onOpenUserSettings: (returnFocus: HTMLButtonElement | null) => void;
  onOpenRilPreferences?: (returnFocus: HTMLButtonElement | null) => void;
}

interface LayoutHeaderProps {
  pageTitle: string;
  setPageHeaderOutlet: (outlet: HTMLDivElement | null) => void;
  todayLabel: string;
  canViewNotifications: boolean;
  notifications: Notification[];
  unreadNotificationCount: number;
  onMarkNotificationAsRead?: (id: string) => void;
  onMarkAllNotificationsAsRead?: () => void;
  onDeleteNotification?: (id: string) => void;
  onOpenRilPreferences?: (returnFocus: HTMLButtonElement | null) => void;
}

const LayoutHeader: React.FC<LayoutHeaderProps> = ({
  pageTitle,
  setPageHeaderOutlet,
  todayLabel,
  canViewNotifications,
  notifications,
  unreadNotificationCount,
  onMarkNotificationAsRead,
  onMarkAllNotificationsAsRead,
  onDeleteNotification,
  onOpenRilPreferences,
}) => {
  const { t } = useTranslation('layout');

  return (
    <header className="relative z-40 grid min-h-22 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 md:flex md:pr-8">
      <SidebarTrigger
        aria-label={t('sidebar.toggle')}
        className="size-9 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:-ml-1 md:size-7"
      />
      <Separator
        orientation="vertical"
        className="hidden bg-sidebar-border data-[orientation=vertical]:h-4 md:block"
      />
      <div className="col-span-2 row-start-2 min-w-0 md:flex-1">
        <div ref={setPageHeaderOutlet} className="peer empty:hidden" />
        <h1 className="hidden text-xl font-semibold capitalize wrap-anywhere peer-empty:block md:text-2xl">
          {pageTitle}
        </h1>
      </div>
      <div className="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-3 md:shrink-0">
        <span className="text-right text-sm font-medium text-sidebar-foreground/80">
          {todayLabel}
        </span>
        {canViewNotifications &&
          onMarkNotificationAsRead &&
          onMarkAllNotificationsAsRead &&
          onDeleteNotification && (
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadNotificationCount}
              onMarkAsRead={onMarkNotificationAsRead}
              onMarkAllAsRead={onMarkAllNotificationsAsRead}
              onDelete={onDeleteNotification}
              onOpenRilPreferences={onOpenRilPreferences}
            />
          )}
      </div>
    </header>
  );
};

const useRoleLabel = (currentUser: PraetorUser, roles: Role[]) => {
  const { t } = useTranslation(['layout', 'hr']);
  return useMemo(() => {
    const fromAvailable = currentUser.availableRoles?.find((r) => r.id === currentUser.role);
    if (fromAvailable?.name) return fromAvailable.name;
    const role = roles.find((item) => item.id === currentUser.role);
    return role?.name || t(`hr:roles.${currentUser.role}`, { defaultValue: currentUser.role });
  }, [currentUser.availableRoles, currentUser.role, roles, t]);
};

const useLayoutTheme = () => {
  const resolvedTheme = useResolvedShadcnTheme();

  useLayoutEffect(() => {
    applyTheme(getTheme());
  }, []);

  return {
    themeScope: {
      'data-shadcn-theme-scope': true,
      'data-shadcn-theme': resolvedTheme,
    },
    shadcnThemeClassName: getShadcnThemeClassName(resolvedTheme),
  };
};

const useSidebarNavigation = (
  permissions: PraetorUser['permissions'],
  activeView: View,
  isAiReportingEnabled: boolean,
) => {
  const { t } = useTranslation('layout');
  const modules: Module[] = useMemo(() => {
    const commissionsView: View = hasViewAccess(permissions, 'projects/manage')
      ? 'projects/manage'
      : 'projects/tasks';

    return [
      {
        id: 'hr',
        name: t('modules.hr'),
        icon: Users,
        routes: [
          {
            view: 'hr/internal',
            label: t('routes.internalEmployees'),
            icon: UserCheck,
            title: t('titles.internalEmployees'),
          },
          {
            view: 'hr/external',
            label: t('routes.externalEmployees'),
            icon: User,
            title: t('titles.externalEmployees'),
          },
          { view: 'hr/work-units', label: t('routes.competenceCenters'), icon: GitFork },
        ],
      },
      {
        id: 'crm',
        name: t('modules.crm'),
        icon: Handshake,
        routes: [
          { view: 'crm/clients', label: t('routes.clients'), icon: Building },
          { view: 'crm/suppliers', label: t('routes.suppliers'), icon: Truck },
        ],
      },
      {
        id: 'inventory',
        name: t('modules.inventory'),
        icon: MonitorSmartphone,
        routes: [
          {
            view: 'inventory/personal',
            label: hasPermission(permissions, 'inventory.assets.view')
              ? t('routes.personal')
              : t('routes.ownAssets'),
            icon: MonitorSmartphone,
          },
          { view: 'inventory/internal', label: t('routes.internal'), icon: Server },
          { view: 'inventory/subscriptions', label: t('routes.subscriptions'), icon: BadgeCheck },
        ],
      },
      {
        id: 'catalog',
        name: t('modules.catalog'),
        icon: PackageOpen,
        routes: [
          { view: 'catalog/internal-listing', label: t('routes.internalListing'), icon: Box },
        ],
      },
      {
        id: 'sales',
        name: t('modules.sales'),
        icon: FileText,
        routes: [
          { view: 'sales/client-quotes', label: t('routes.clientQuotes'), icon: FileText },
          { view: 'sales/client-offers', label: t('routes.clientOffers'), icon: FileSignature },
          { view: 'sales/supplier-quotes', label: t('routes.supplierQuotes'), icon: FileText },
        ],
      },
      {
        id: 'accounting',
        name: t('modules.accounting'),
        icon: Calculator,
        routes: [
          {
            view: 'accounting/clients-orders',
            label: t('routes.clientsOrders'),
            icon: ShoppingCart,
          },
          {
            view: 'accounting/clients-invoices',
            label: t('routes.clientsInvoices'),
            icon: Receipt,
          },
          {
            view: 'accounting/supplier-orders',
            label: t('routes.supplierOrders'),
            icon: ShoppingCart,
          },
          {
            view: 'accounting/supplier-invoices',
            label: t('routes.supplierInvoices'),
            icon: Receipt,
          },
        ],
      },
      {
        id: 'projects',
        name: t('modules.projects'),
        icon: FolderTree,
        routes: [
          {
            view: commissionsView,
            label: t('routes.commissions'),
            icon: Folder,
            title: t('titles.commissions'),
            activeViews: {
              'projects/detail': true,
              'projects/manage': true,
              'projects/tasks': true,
            },
          },
          {
            view: 'projects/resales',
            label: t('routes.resales'),
            icon: ShoppingCart,
            title: t('titles.resales'),
          },
        ],
      },
      {
        id: 'timesheets',
        name: t('modules.timesheets'),
        icon: Clock,
        routes: [
          { view: 'timesheets/tracker', label: t('routes.timeTracker'), icon: ListChecks },
          { view: 'timesheets/ril', label: t('routes.ril'), icon: CalendarDays },
          { view: 'timesheets/recurring', label: t('routes.recurringTasks'), icon: Repeat },
        ],
      },
      {
        id: 'reports',
        name: t('modules.reports'),
        icon: BarChart3,
        routes: [
          { view: 'reports/time-report', label: t('routes.timeReport'), icon: FileText },
          { view: 'reports/ai-reporting', label: t('routes.aiReporting'), icon: Sparkles },
        ],
      },
      {
        id: 'administration',
        name: t('modules.administration'),
        icon: Settings,
        routes: [
          {
            view: 'administration/authentication',
            label: t('routes.authentication'),
            icon: Shield,
            title: t('titles.authSettings'),
          },
          {
            view: 'administration/general',
            label: t('routes.general'),
            icon: SlidersHorizontal,
            title: t('titles.generalAdmin'),
          },
          {
            view: 'administration/user-management',
            label: t('routes.userManagement'),
            icon: UserCog,
          },
          {
            view: 'administration/roles',
            label: t('routes.roles'),
            icon: ShieldCheck,
            title: t('titles.roles'),
          },
          { view: 'administration/email', label: t('routes.email'), icon: Mail },
          {
            view: 'administration/logs',
            label: t('routes.logs'),
            icon: ClipboardList,
            title: t('titles.logs'),
          },
          {
            view: 'administration/webhooks',
            label: t('routes.webhooks'),
            icon: Webhook,
            title: t('titles.webhooks'),
          },
        ],
      },
    ];
  }, [permissions, t]);

  const activeModuleId = getModuleFromRoute(activeView);

  return useMemo(() => {
    let matchedRoute: RouteConfig | undefined;
    const items: SidebarModuleItem[] = [];

    for (const module of modules) {
      const routes: SidebarRouteItem[] = [];

      for (const route of module.routes) {
        const isRouteActive = route.view === activeView || route.activeViews?.[activeView] === true;
        if (isRouteActive) matchedRoute = route;

        if (!hasViewAccess(permissions, route.view)) continue;
        const isDisabledAiReporting =
          route.view === 'reports/ai-reporting' && !isAiReportingEnabled;

        routes.push({
          title: route.label,
          view: route.view,
          icon: route.icon,
          isActive: isRouteActive,
          disabled: isDisabledAiReporting,
          disabledTooltip: isDisabledAiReporting ? t('sidebar.aiReportingDisabled') : undefined,
        });
      }

      if (routes.length > 0) {
        items.push({
          id: module.id,
          title: module.name,
          icon: module.icon,
          isActive: module.id === activeModuleId,
          items: routes,
        });
      }
    }

    return { activeRoute: matchedRoute, navItems: items };
  }, [activeModuleId, activeView, permissions, isAiReportingEnabled, modules, t]);
};

const Layout: React.FC<LayoutProps> = ({
  children,
  activeView,
  onViewChange,
  currentUser,
  onLogout,
  onSwitchRole,
  roles,
  isNotFound,
  isAiReportingEnabled = false,
  companyName,
  logoUrl,
  notifications = EMPTY_NOTIFICATIONS,
  unreadNotificationCount = 0,
  onMarkNotificationAsRead,
  onMarkAllNotificationsAsRead,
  onDeleteNotification,
  onOpenUserSettings,
  onOpenRilPreferences,
}) => {
  const { t, i18n } = useTranslation(['layout', 'hr']);
  const { themeScope, shadcnThemeClassName } = useLayoutTheme();
  const [pageHeaderOutlet, setPageHeaderOutlet] = useState<HTMLDivElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement>(null);

  // Changing routes resets the dedicated page scroller.
  useLayoutEffect(() => {
    canvasScrollRef.current?.scrollTo(0, 0);
  }, [activeView, isNotFound]);

  const { activeRoute, navItems } = useSidebarNavigation(
    currentUser.permissions,
    activeView,
    isAiReportingEnabled,
  );
  const roleLabel = useRoleLabel(currentUser, roles);

  const canViewNotifications = hasPermission(
    currentUser.permissions,
    buildPermission('notifications', 'view'),
  );

  const subPageTitleKeyForView = SUB_PAGE_TITLE_KEY[activeView as View];
  const pageTitle = isNotFound
    ? t('notFound')
    : subPageTitleKeyForView
      ? t(subPageTitleKeyForView)
      : (activeRoute?.title ??
        activeRoute?.label ??
        t(fallbackRouteTitleKey(activeView), {
          defaultValue: activeView.split('/').pop()?.replace('-', ' ') || activeView,
        }));
  const todayLabel = useMemo(() => formatTodayLabel(i18n.language), [i18n.language]);

  return (
    <SidebarProvider {...themeScope} className="h-dvh bg-sidebar">
      <AppSidebar
        {...themeScope}
        navItems={navItems}
        currentUser={currentUser}
        roleLabel={roleLabel}
        roles={roles}
        navigationLabel={t('workspace')}
        settingsLabel={t('menu.settings')}
        documentationLabel={t('menu.documentation')}
        logoutLabel={t('menu.logout')}
        switchRoleLabel={t('menu.switchRole')}
        version={import.meta.env.VITE_APP_VERSION ?? ''}
        companyName={companyName}
        logoUrl={logoUrl}
        onViewChange={onViewChange}
        onOpenUserSettings={onOpenUserSettings}
        onLogout={onLogout}
        onSwitchRole={onSwitchRole}
        className={cn('border-none', shadcnThemeClassName)}
      />
      <SidebarInset
        {...themeScope}
        className={cn(
          'shadcn-theme-bridge grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-transparent text-sidebar-foreground',
          shadcnThemeClassName,
        )}
      >
        <LayoutHeader
          pageTitle={pageTitle}
          setPageHeaderOutlet={setPageHeaderOutlet}
          todayLabel={todayLabel}
          canViewNotifications={canViewNotifications}
          notifications={notifications}
          unreadNotificationCount={unreadNotificationCount}
          onMarkNotificationAsRead={onMarkNotificationAsRead}
          onMarkAllNotificationsAsRead={onMarkAllNotificationsAsRead}
          onDeleteNotification={onDeleteNotification}
          onOpenRilPreferences={onOpenRilPreferences}
        />
        <div
          data-slot="page-canvas"
          className="isolate min-h-0 overflow-clip rounded-tl-2xl bg-background text-foreground"
        >
          <div
            ref={canvasScrollRef}
            data-slot="page-scroll"
            tabIndex={-1}
            className="h-full overflow-auto"
          >
            <div className="p-4 md:p-8">
              <PageHeaderOutletContext.Provider value={pageHeaderOutlet}>
                {children}
              </PageHeaderOutletContext.Provider>
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
};

export default Layout;
