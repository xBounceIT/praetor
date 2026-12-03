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
import { useLayoutEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AppSidebar } from '@/components/app-sidebar';
import type { SidebarModuleItem, SidebarRouteItem } from '@/components/nav-main';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { getShadcnThemeClassName, useResolvedShadcnTheme } from '@/components/ui/use-shadcn-theme';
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
const SHELL_SURFACE =
  'data-[shadcn-theme=light]:[--sidebar:color-mix(in_oklab,var(--muted),var(--foreground)_4%)]!';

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
  onOpenRilPreferences?: () => void;
}

interface LayoutHeaderProps {
  pageTitle: string;
  todayLabel: string;
  canViewNotifications: boolean;
  notifications: Notification[];
  unreadNotificationCount: number;
  onMarkNotificationAsRead?: (id: string) => void;
  onMarkAllNotificationsAsRead?: () => void;
  onDeleteNotification?: (id: string) => void;
  onOpenRilPreferences?: () => void;
}

const LayoutHeader: React.FC<LayoutHeaderProps> = ({
  pageTitle,
  todayLabel,
  canViewNotifications,
  notifications,
  unreadNotificationCount,
  onMarkNotificationAsRead,
  onMarkAllNotificationsAsRead,
  onDeleteNotification,
  onOpenRilPreferences,
}) => (
  <header className="sticky top-0 z-40 flex items-center justify-between rounded-ss-2xl bg-background px-4 py-4 md:px-8">
    <div className="flex min-w-0 items-center gap-2">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
      <h2 className="truncate text-lg font-semibold capitalize">{pageTitle}</h2>
    </div>
    <div className="flex items-center gap-6">
      <span className="hidden text-sm font-medium text-muted-foreground lg:inline">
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
  onOpenRilPreferences,
}) => {
  const { t, i18n } = useTranslation(['layout', 'hr']);
  const { themeScope, shadcnThemeClassName } = useLayoutTheme();

  const modules: Module[] = useMemo(() => {
    const commissionsView: View = hasViewAccess(currentUser.permissions, 'projects/manage')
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
  }, [currentUser.permissions, t]);

  const roleLabel = useRoleLabel(currentUser, roles);

  const activeModuleId = getModuleFromRoute(activeView);

  const { activeRoute, navItems } = useMemo(() => {
    let matchedRoute: RouteConfig | undefined;
    const items: SidebarModuleItem[] = [];

    for (const module of modules) {
      const routes: SidebarRouteItem[] = [];

      for (const route of module.routes) {
        const isRouteActive = route.view === activeView || route.activeViews?.[activeView] === true;
        if (isRouteActive) matchedRoute = route;

        if (!hasViewAccess(currentUser.permissions, route.view)) continue;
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
  }, [activeModuleId, activeView, currentUser.permissions, isAiReportingEnabled, modules, t]);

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
    <SidebarProvider {...themeScope} className={cn('bg-sidebar', SHELL_SURFACE)}>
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
        onLogout={onLogout}
        onSwitchRole={onSwitchRole}
        className={cn('z-50 border-none', SHELL_SURFACE, shadcnThemeClassName)}
      />
      <SidebarInset
        {...themeScope}
        className={cn(
          'shadcn-theme-bridge h-dvh min-w-0 rounded-ss-2xl text-foreground',
          shadcnThemeClassName,
        )}
      >
        {/* Keeping the scroll container inside the canvas preserves the painted rounded edge. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <LayoutHeader
            pageTitle={pageTitle}
            todayLabel={todayLabel}
            canViewNotifications={canViewNotifications}
            notifications={notifications}
            unreadNotificationCount={unreadNotificationCount}
            onMarkNotificationAsRead={onMarkNotificationAsRead}
            onMarkAllNotificationsAsRead={onMarkAllNotificationsAsRead}
            onDeleteNotification={onDeleteNotification}
            onOpenRilPreferences={onOpenRilPreferences}
          />
          <div className="p-4 md:p-8">{children}</div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
};

export default Layout;
