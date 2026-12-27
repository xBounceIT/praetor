import {
  Box,
  Building,
  CalendarDays,
  ClipboardList,
  FileSignature,
  FileText,
  Folder,
  GitFork,
  ListChecks,
  type LucideIcon,
  Mail,
  MonitorSmartphone,
  Server,
  BadgeCheck,
  Receipt,
  Repeat,
  Shield,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Truck,
  User,
  UserCheck,
  UserCog,
  Webhook,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppSidebar } from '@/components/app-sidebar';
import type { SidebarModuleItem, SidebarRouteItem } from '@/components/nav-main';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { getShadcnThemeClassName, useResolvedShadcnTheme } from '@/components/ui/use-shadcn-theme';
import { PageHeaderOutletContext } from '@/contexts/PageHeaderOutletContext';
import { cn } from '@/lib/utils';
import type { Notification, User as PraetorUser, Role, View } from '../types';
import { buildPermission, hasPermission, hasViewAccess } from '../utils/permissions';
import { applyTheme, getTheme } from '../utils/theme';
import { moduleIcons } from './moduleIcons';
import NotificationBell from './shared/NotificationBell';

interface Module {
  id: keyof typeof moduleIcons;
  routes: RouteConfig[];
}

interface RouteConfig {
  view: View;
  label: string;
  icon: LucideIcon;
  title?: string;
  activeViews?: Partial<Record<View, true>>;
}

const EMPTY_NOTIFICATIONS: Notification[] = [];

const formatTodayLabel = (language: string, now = new Date()) =>
  now.toLocaleDateString(language, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

function useTodayLabel(language: string) {
  const [label, setLabel] = useState(() => formatTodayLabel(language));
  useEffect(() => {
    let timer: number;
    const sync = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setLabel(formatTodayLabel(language, now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(sync, midnight.getTime() - now.getTime());
    };
    sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [language]);
  return label;
}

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
  sectionLabel?: string;
  pageTitle: string;
  pageTab?: string;
  setPageTitleOutlet: (outlet: HTMLSpanElement | null) => void;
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
  sectionLabel,
  pageTitle,
  pageTab,
  setPageTitleOutlet,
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
    <header className="relative z-40 flex min-h-16 flex-col justify-center px-4 py-3 md:pr-8">
      <div className="flex items-center gap-2 md:gap-3">
        <SidebarTrigger
          aria-label={t('sidebar.toggle')}
          className="size-9 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:-ml-1 md:size-7"
        />
        <Separator
          orientation="vertical"
          className="bg-sidebar-border data-[orientation=vertical]:h-4"
        />
        <div className="grid min-w-0 flex-1 items-center gap-x-3 gap-y-0.5 md:grid-cols-[minmax(0,1fr)_auto]">
          <Breadcrumb aria-label={t('header.breadcrumb')} className="min-w-0">
            <BreadcrumbList className="gap-y-0.5 text-sidebar-foreground/75 max-sm:text-xs">
              {sectionLabel && sectionLabel !== pageTitle && (
                <>
                  <BreadcrumbItem className="min-w-0 wrap-anywhere">{sectionLabel}</BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              )}
              {pageTab && (
                <>
                  <BreadcrumbItem className="min-w-0 wrap-anywhere">{pageTitle}</BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              )}
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbPage className="wrap-anywhere text-sidebar-foreground">
                  {pageTab ?? (
                    <>
                      <span ref={setPageTitleOutlet} className="peer empty:hidden" />
                      <span className="hidden peer-empty:inline">{pageTitle}</span>
                    </>
                  )}
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <span className="text-xs text-sidebar-foreground/80 md:text-right md:text-sm md:font-medium">
            {todayLabel}
          </span>
        </div>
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
      <div ref={setPageHeaderOutlet} className="mt-1 empty:hidden md:ml-12" />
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
  const { t } = useTranslation(['layout', 'reports']);
  const modules: Module[] = useMemo(() => {
    const commissionsView: View = hasViewAccess(permissions, 'projects/manage')
      ? 'projects/manage'
      : 'projects/tasks';

    return [
      {
        id: 'hr',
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
        routes: [
          { view: 'crm/clients', label: t('routes.clients'), icon: Building },
          { view: 'crm/suppliers', label: t('routes.suppliers'), icon: Truck },
        ],
      },
      {
        id: 'inventory',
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
        routes: [
          { view: 'catalog/internal-listing', label: t('routes.internalListing'), icon: Box },
        ],
      },
      {
        id: 'sales',
        routes: [
          { view: 'sales/client-quotes', label: t('routes.clientQuotes'), icon: FileText },
          { view: 'sales/client-offers', label: t('routes.clientOffers'), icon: FileSignature },
          { view: 'sales/supplier-quotes', label: t('routes.supplierQuotes'), icon: FileText },
        ],
      },
      {
        id: 'accounting',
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
        routes: [
          { view: 'timesheets/tracker', label: t('routes.timeTracker'), icon: ListChecks },
          { view: 'timesheets/ril', label: t('routes.ril'), icon: CalendarDays },
          { view: 'timesheets/recurring', label: t('routes.recurringTasks'), icon: Repeat },
        ],
      },
      {
        id: 'reports',
        routes: [
          {
            view: 'reports/time-report',
            label: t('routes.timeReport'),
            title: t('reports:timeReport.title'),
            icon: FileText,
          },
          { view: 'reports/ai-reporting', label: t('routes.aiReporting'), icon: Sparkles },
        ],
      },
      {
        id: 'administration',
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
    let activeRoute: RouteConfig | undefined;
    let sectionLabel: string | undefined;
    const items: SidebarModuleItem[] = [];

    for (const module of modules) {
      const routes: SidebarRouteItem[] = [];
      const moduleName = t(`modules.${module.id}`);

      for (const route of module.routes) {
        const isRouteActive = route.view === activeView || route.activeViews?.[activeView] === true;

        if (!hasViewAccess(permissions, route.view)) continue;
        const isDisabledAiReporting =
          route.view === 'reports/ai-reporting' && !isAiReportingEnabled;

        if (isRouteActive && !isDisabledAiReporting && hasViewAccess(permissions, activeView)) {
          activeRoute = route;
          sectionLabel = moduleName;
        }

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
          title: moduleName,
          icon: moduleIcons[module.id],
          isActive: module.id === activeModuleId,
          items: routes,
        });
      }
    }

    return { activeRoute, sectionLabel, navItems: items };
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
  const [activeTabLabel, setPageTab] = useState<string>();
  const [titleOutlet, setPageTitleOutlet] = useState<HTMLSpanElement | null>(null);
  const [detailsOutlet, setPageHeaderOutlet] = useState<HTMLDivElement | null>(null);
  const pageHeaderOutlet = useMemo(
    () => ({ title: titleOutlet, details: detailsOutlet, setPageTab }),
    [titleOutlet, detailsOutlet],
  );
  const canvasScrollRef = useRef<HTMLDivElement>(null);

  // Changing routes resets the dedicated page scroller.
  useLayoutEffect(() => {
    canvasScrollRef.current?.scrollTo(0, 0);
  }, [activeView, isNotFound]);

  const { activeRoute, sectionLabel, navItems } = useSidebarNavigation(
    currentUser.permissions,
    activeView,
    isAiReportingEnabled,
  );
  const roleLabel = useRoleLabel(currentUser, roles);

  const canViewNotifications = hasPermission(
    currentUser.permissions,
    buildPermission('notifications', 'view'),
  );

  const pageTab = activeRoute && !isNotFound ? activeTabLabel : undefined;
  let pageTitle = t('notFound');
  if (!isNotFound) {
    if (activeView === 'docs') pageTitle = t('docsHub.title');
    else if (activeRoute && pageTab) pageTitle = activeRoute.label;
    else if (activeRoute) {
      pageTitle =
        activeView === 'projects/detail'
          ? t('titles.projectDetail')
          : (activeRoute.title ?? activeRoute.label);
    }
  }
  const todayLabel = useTodayLabel(i18n.language);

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
          sectionLabel={isNotFound ? undefined : sectionLabel}
          pageTitle={pageTitle}
          pageTab={pageTab}
          setPageTitleOutlet={setPageTitleOutlet}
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
          className="isolate min-h-0 overflow-clip bg-background text-foreground"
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
