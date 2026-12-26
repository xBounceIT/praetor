import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ActionContext } from '@/contexts/actionContext';
import {
  type GeneralSettingsState,
  INITIAL_EMAIL_CONFIG,
  INITIAL_GENERAL_SETTINGS,
} from './authScopedDefaults';
import ClientsInvoicesView from './components/accounting/ClientsInvoicesView';
import ClientsOrdersView from './components/accounting/ClientsOrdersView';
import SupplierInvoicesView from './components/accounting/SupplierInvoicesView';
import SupplierOrdersView from './components/accounting/SupplierOrdersView';
import AuthSettings from './components/administration/AuthSettings';
import EmailSettings from './components/administration/EmailSettings';
import GeneralSettings from './components/administration/GeneralSettings';
import LogsView from './components/administration/LogsView';
import RolesView from './components/administration/RolesView';
import UserManagement from './components/administration/UserManagement';
import WebhooksView from './components/administration/WebhooksView';
import InternalListingView from './components/catalog/InternalListingView';
import ClientsView from './components/CRM/ClientsView';
import SuppliersView from './components/CRM/SuppliersView';
import DocsHubView from './components/docs/DocsHubView';
import ErrorBoundary from './components/ErrorBoundary';
import ExternalEmployeesView from './components/HR/ExternalEmployeesView';
import InternalEmployeesView from './components/HR/InternalEmployeesView';
import Layout from './components/Layout';
import Login from './components/Login';
import NotFound from './components/NotFound';

// Lazy-load the detail view so the recharts bundle (~150kB) only ships when a user
// actually navigates to a project detail page — keeps the initial app bundle slim.
const ProjectDetailView = lazy(() => import('./components/projects/ProjectDetailView'));
const ApiDocsView = lazy(() => import('./components/docs/ApiDocsView'));

import InventoryView from './components/inventory/InventoryView';
import ProjectsView, { type ProjectsViewTab } from './components/projects/ProjectsView';
import ResalesView from './components/projects/ResalesView';
import AiReportingView from './components/reports/AiReportingView';
import TimeReportView from './components/reports/TimeReportView';
import ClientOffersView from './components/sales/ClientOffersView';
import ClientQuotesView from './components/sales/ClientQuotesView';
import SupplierQuotesView from './components/sales/SupplierQuotesView';
import SessionTimeoutHandler from './components/SessionTimeoutHandler';
import Calendar from './components/shared/Calendar';
import Modal from './components/shared/Modal';
import { ModalTitle } from './components/shared/ModalLayout';
import SelectControl from './components/shared/SelectControl';
import StandardTable, { type Column } from './components/shared/StandardTable';
import StatusBadge from './components/shared/StatusBadge';
import DailyView from './components/timesheet/DailyView';
import EntryDuplicateDialog from './components/timesheet/EntryDuplicateDialog';
import EntryEditDialog from './components/timesheet/EntryEditDialog';
import RecurringManager from './components/timesheet/RecurringManager';
import RilView from './components/timesheet/RilView';
import WeeklyView from './components/timesheet/WeeklyView';
import { Toaster } from './components/ui/sonner';
import { appToasterProps, resolveOfferCreatedToastAction } from './components/ui/sonner-presets';
import UserSettingsDialog, { type UserSettingsTab } from './components/UserSettings';
import WorkUnitsView from './components/WorkUnitsView';
import { CurrentUserIdProvider } from './contexts/CurrentUserContext';
import { makeClientHandlers } from './hooks/handlers/clientHandlers';
import { type AddBulkResult, makeEntryHandlers } from './hooks/handlers/entryHandlers';
import { makeInvoiceHandlers } from './hooks/handlers/invoiceHandlers';
import { makeProductHandlers } from './hooks/handlers/productHandlers';
import { makeProjectHandlers } from './hooks/handlers/projectHandlers';
import { makeQuoteHandlers } from './hooks/handlers/quoteHandlers';
import { makeResaleHandlers } from './hooks/handlers/resaleHandlers';
import { makeSupplierHandlers } from './hooks/handlers/supplierHandlers';
import { makeSupplierInvoiceHandlers } from './hooks/handlers/supplierInvoiceHandlers';
import { makeSupplierQuoteHandlers } from './hooks/handlers/supplierQuoteHandlers';
import {
  createTaskUpdateQueueState,
  makeTaskHandlers,
  type TaskUpdateQueueState,
} from './hooks/handlers/taskHandlers';
import { makeUserHandlers } from './hooks/handlers/userHandlers';
import { useAuth } from './hooks/useAuth';
import { useLatestRef } from './hooks/useLatestRef';
import { listRequest, useModuleLoader } from './hooks/useModuleLoader';
import api, {
  ApiError,
  type McpTokenScope,
  type PersonalAccessToken,
  type Settings,
} from './services/api';
import type {
  QuoteCommunicationChannel,
  QuoteCommunicationChannelIcon,
} from './services/api/quoteCommunicationChannels';
import type {
  AppBranding,
  Client,
  ClientOffer,
  ClientsOrder,
  EmailConfig,
  GeneralSettings as IGeneralSettings,
  Invoice,
  Notification,
  Product,
  Project,
  ProjectTask,
  PublicSsoProvider,
  Quote,
  Resale,
  ResaleCategory,
  ResaleOrderOption,
  ResponsibleUserOption,
  Role,
  Supplier,
  SupplierInvoice,
  SupplierQuote,
  SupplierSaleOrder,
  TimeEntry,
  TimeEntryDraft,
  TimeEntryLocation,
  User,
  View,
  WorkUnit,
} from './types';
import { bindAuthScopedSetter, clearAuthScopedState } from './utils/authScopedState';
import { createBrowserUuid } from './utils/browserUuid';
import { ensureClientOfferAvailable } from './utils/clientOfferNavigation';
import { formatDateOnlyForLocale, getLocalDateString } from './utils/date';
import { getTechnicalDocsViewFromPathname } from './utils/docsRoutes';
import { formatDocumentCode } from './utils/document-code';
import { getErrorMessage } from './utils/errors';
import {
  type ParsedViewHash,
  parseViewHash,
  resolveHashChange,
} from './utils/hashCanonicalization';
import {
  getStaleModuleScopedKeys,
  getStaleModulesAfterNavigation,
  type ModuleScopedStateKey,
} from './utils/moduleScopedState';
import { normalizeCurrency } from './utils/normalizeCurrency';
import { formatDecimal } from './utils/numbers';
import {
  ADMIN_ROLE_ID,
  buildPermission,
  canViewProjectDetails,
  equivalentPermissionsFor,
  getDefaultViewForPermissions,
  getNotFoundReturnView,
  hasAnyPermission,
  hasPermission,
  hasScopedActionPermission,
  hasViewAccess,
  TOP_MANAGER_ROLE_ID,
  VIEW_PERMISSION_MAP,
} from './utils/permissions';
import {
  createProgrammaticHashTracker,
  type ProgrammaticHashTracker,
} from './utils/programmaticHashTracker';
import { retryTransient } from './utils/retry';
import {
  DEFAULT_RIL_EXIT_TIME,
  DEFAULT_RIL_START_TIME,
  normalizeRilNoteOptions,
  normalizeRilTransferOptions,
} from './utils/ril';
import { clearSsoEntry, readSsoEntry } from './utils/ssoEntry';
import { sourcesSupplierQuote } from './utils/supplierLineSync';
import { applyBrowserTheme, applyTheme, getTheme } from './utils/theme';
import {
  buildDuplicateTimeEntryDrafts,
  collectDuplicateConflictDates,
  countSelectedConflictDates,
} from './utils/timeEntryDuplicate';
import { getTimesheetLoadRequirements } from './utils/timesheetLoadRequirements';
import { toastError, toastSuccess, toastWarning } from './utils/toast';
import {
  canCreateTimeEntryForProject,
  filterTrackerCatalogs,
  type TrackerCatalogState,
} from './utils/trackerCatalogs';
import { mergeTrackerEntryPage } from './utils/trackerEntryPageMerge';

type AppModuleState = {
  users: User[];
  clients: Client[];
  projects: Project[];
  projectTasks: ProjectTask[];
  resales: Resale[];
  resaleCategories: ResaleCategory[];
  resaleOrderOptions: ResaleOrderOption[];
  products: Product[];
  quotes: Quote[];
  quoteCommunicationChannels: QuoteCommunicationChannel[];
  clientOffers: ClientOffer[];
  clientsOrders: ClientsOrder[];
  invoices: Invoice[];
  suppliers: Supplier[];
  supplierQuotes: SupplierQuote[];
  supplierOrders: SupplierSaleOrder[];
  supplierInvoices: SupplierInvoice[];
  entries: TimeEntry[];
  workUnits: WorkUnit[];
  responsibleUserOptions: ResponsibleUserOption[];
};

const INITIAL_APP_MODULE_STATE: AppModuleState = {
  users: [],
  clients: [],
  projects: [],
  projectTasks: [],
  resales: [],
  resaleCategories: [],
  resaleOrderOptions: [],
  products: [],
  quotes: [],
  quoteCommunicationChannels: [],
  clientOffers: [],
  clientsOrders: [],
  invoices: [],
  suppliers: [],
  supplierQuotes: [],
  supplierOrders: [],
  supplierInvoices: [],
  entries: [],
  workUnits: [],
  responsibleUserOptions: [],
};

type AppModuleStateSetAction = {
  [Key in keyof AppModuleState]: {
    type: 'set';
    key: Key;
    value: React.SetStateAction<AppModuleState[Key]>;
  };
}[keyof AppModuleState];

type AppModuleStateAction =
  | AppModuleStateSetAction
  | { type: 'clear-keys'; keys: readonly ModuleScopedStateKey[] };

const resolveAppModuleStateAction = <Value,>(
  value: React.SetStateAction<Value>,
  previous: Value,
): Value => (typeof value === 'function' ? (value as (prev: Value) => Value)(previous) : value);

const appModuleStateReducer = (
  state: AppModuleState,
  action: AppModuleStateAction,
): AppModuleState => {
  switch (action.type) {
    case 'set': {
      const previous = state[action.key] as AppModuleState[keyof AppModuleState];
      const nextValue = resolveAppModuleStateAction(
        action.value as React.SetStateAction<AppModuleState[keyof AppModuleState]>,
        previous,
      );
      if (Object.is(nextValue, previous)) return state;
      return { ...state, [action.key]: nextValue };
    }
    case 'clear-keys': {
      let next: AppModuleState | null = null;
      for (const key of action.keys) {
        if (state[key].length === 0) continue;
        next ??= { ...state };
        next[key] = INITIAL_APP_MODULE_STATE[key] as never;
      }
      return next ?? state;
    }
    default:
      return state;
  }
};

type AppNavigationState = {
  activeView: View | '404';
  userSettingsTab: UserSettingsTab | null;
  clientQuoteFilterId: string | null;
  clientOfferFilterId: string | null;
  supplierQuoteFilterId: string | null;
  supplierOrderFilterId: string | null;
  clientsOrderFilterId: string | null;
  productFilterId: string | null;
  selectedProjectId: string | null;
  viewingUserId: string;
};

type AppNavigationStringKey = 'viewingUserId';
type AppNavigationNullableKey = Exclude<
  keyof AppNavigationState,
  'activeView' | 'viewingUserId' | 'userSettingsTab'
>;

type AppNavigationAction =
  | { type: 'set-active-view'; activeView: View | '404' }
  | { type: 'set-user-settings-tab'; tab: UserSettingsTab | null }
  | {
      type: 'set-nullable';
      key: AppNavigationNullableKey;
      value: React.SetStateAction<string | null>;
    }
  | {
      type: 'set-string';
      key: AppNavigationStringKey;
      value: React.SetStateAction<string>;
    };

const VALID_INITIAL_VIEWS: readonly View[] = [
  'timesheets/tracker',
  'timesheets/ril',
  'timesheets/recurring',
  'administration/user-management',
  'administration/roles',
  'administration/authentication',
  'administration/general',
  'administration/email',
  'administration/logs',
  'administration/webhooks',
  'crm/clients',
  'crm/suppliers',
  'sales/client-quotes',
  'sales/client-offers',
  'sales/supplier-quotes',
  'accounting/clients-orders',
  'accounting/clients-invoices',
  'accounting/supplier-orders',
  'accounting/supplier-invoices',
  'catalog/internal-listing',
  'projects/manage',
  'projects/detail',
  'projects/resales',
  'projects/tasks',
  'hr/internal',
  'hr/external',
  'hr/work-units',
  'inventory/personal',
  'inventory/internal',
  'inventory/subscriptions',
  'reports/ai-reporting',
  'reports/time-report',
  'docs',
  'docs/api',
];

const LEGACY_SETTINGS_HASH = 'settings';

const resolveInitialActiveView = (initialViewHash: ParsedViewHash): View | '404' => {
  const technicalDocsView = getTechnicalDocsViewFromPathname(window.location.pathname);
  if (technicalDocsView) return technicalDocsView;

  const canonicalHash = initialViewHash.path;
  const hash = canonicalHash as View;
  return VALID_INITIAL_VIEWS.includes(hash)
    ? hash
    : canonicalHash === '' || canonicalHash === 'login' || canonicalHash === LEGACY_SETTINGS_HASH
      ? 'timesheets/tracker'
      : '404';
};

const createInitialNavigationState = (initialViewHash: ParsedViewHash): AppNavigationState => ({
  activeView: resolveInitialActiveView(initialViewHash),
  userSettingsTab:
    initialViewHash.path === LEGACY_SETTINGS_HASH &&
    !getTechnicalDocsViewFromPathname(window.location.pathname)
      ? 'profile'
      : null,
  clientQuoteFilterId: null,
  clientOfferFilterId: null,
  supplierQuoteFilterId:
    initialViewHash.path === 'sales/supplier-quotes' ? initialViewHash.filterId : null,
  supplierOrderFilterId:
    initialViewHash.path === 'accounting/supplier-orders' ? initialViewHash.filterId : null,
  clientsOrderFilterId: null,
  productFilterId:
    initialViewHash.path === 'catalog/internal-listing' ? initialViewHash.filterId : null,
  selectedProjectId: null,
  viewingUserId: '',
});

const appNavigationReducer = (
  state: AppNavigationState,
  action: AppNavigationAction,
): AppNavigationState => {
  switch (action.type) {
    case 'set-active-view': {
      const next: AppNavigationState = { ...state, activeView: action.activeView };
      if (
        action.activeView !== 'sales/client-quotes' &&
        action.activeView !== 'sales/client-offers'
      ) {
        next.clientQuoteFilterId = null;
      }
      if (
        action.activeView !== 'sales/client-offers' &&
        action.activeView !== 'accounting/clients-orders'
      ) {
        next.clientOfferFilterId = null;
      }
      if (
        action.activeView !== 'sales/supplier-quotes' &&
        action.activeView !== 'accounting/supplier-orders'
      ) {
        next.supplierQuoteFilterId = null;
      }
      if (action.activeView !== 'accounting/supplier-orders') {
        next.supplierOrderFilterId = null;
      }
      if (action.activeView !== 'accounting/clients-orders') {
        next.clientsOrderFilterId = null;
      }
      if (action.activeView !== 'catalog/internal-listing') {
        next.productFilterId = null;
      }
      if (action.activeView !== 'projects/detail') {
        next.selectedProjectId = null;
      }
      return next;
    }
    case 'set-user-settings-tab':
      return Object.is(action.tab, state.userSettingsTab)
        ? state
        : { ...state, userSettingsTab: action.tab };
    case 'set-nullable': {
      const nextValue = resolveAppModuleStateAction(action.value, state[action.key]);
      return Object.is(nextValue, state[action.key])
        ? state
        : { ...state, [action.key]: nextValue };
    }
    case 'set-string': {
      const nextValue = resolveAppModuleStateAction(action.value, state[action.key]);
      return Object.is(nextValue, state[action.key])
        ? state
        : { ...state, [action.key]: nextValue };
    }
    default:
      return state;
  }
};

type NotificationsState = {
  items: Notification[];
  unreadCount: number;
};

type AppLocalState = {
  generalSettings: GeneralSettingsState;
  branding: AppBranding;
  ssoProviders: PublicSsoProvider[];
  emailConfig: EmailConfig;
  roles: Role[];
  notificationsState: NotificationsState;
  viewingUserCatalogState: TrackerCatalogState;
};

const INITIAL_APP_LOCAL_STATE: AppLocalState = {
  generalSettings: INITIAL_GENERAL_SETTINGS,
  branding: { companyName: null, logoUrl: null },
  ssoProviders: [],
  emailConfig: INITIAL_EMAIL_CONFIG,
  roles: [],
  notificationsState: { items: [], unreadCount: 0 },
  viewingUserCatalogState: {
    userId: '',
    catalogs: null,
    isLoading: false,
  },
};

const toGeneralSettingsState = (genSettings: IGeneralSettings): GeneralSettingsState => ({
  ...genSettings,
  currency: normalizeCurrency(genSettings.currency),
  geminiApiKey: genSettings.geminiApiKey || '',
  aiProvider: genSettings.aiProvider || 'gemini',
  openrouterApiKey: genSettings.openrouterApiKey || '',
  anthropicApiKey: genSettings.anthropicApiKey || '',
  openaiApiKey: genSettings.openaiApiKey || '',
  localApiKey: genSettings.localApiKey || '',
  localBaseUrl: genSettings.localBaseUrl || '',
  geminiModelId: genSettings.geminiModelId || '',
  openrouterModelId: genSettings.openrouterModelId || '',
  anthropicModelId: genSettings.anthropicModelId || '',
  openaiModelId: genSettings.openaiModelId || '',
  localModelId: genSettings.localModelId || '',
  defaultLocation: genSettings.defaultLocation || 'remote',
  rilCompanyName: genSettings.rilCompanyName || '',
  rilDefaultStartTime: genSettings.rilDefaultStartTime || DEFAULT_RIL_START_TIME,
  rilDefaultExitTime: genSettings.rilDefaultExitTime || DEFAULT_RIL_EXIT_TIME,
  rilLunchBreakMinutes: genSettings.rilLunchBreakMinutes ?? 60,
  rilNoteOptions: normalizeRilNoteOptions(genSettings.rilNoteOptions),
  rilTransferOptions: normalizeRilTransferOptions(genSettings.rilTransferOptions),
});

type AppLocalStateAction = {
  [Key in keyof AppLocalState]: {
    type: 'set';
    key: Key;
    value: React.SetStateAction<AppLocalState[Key]>;
  };
}[keyof AppLocalState];

const appLocalStateReducer = (state: AppLocalState, action: AppLocalStateAction): AppLocalState => {
  const actionType: AppLocalStateAction['type'] = action.type;
  switch (actionType) {
    case 'set': {
      const previous = state[action.key] as AppLocalState[keyof AppLocalState];
      const nextValue = resolveAppModuleStateAction(
        action.value as React.SetStateAction<AppLocalState[keyof AppLocalState]>,
        previous,
      );
      return Object.is(nextValue, previous) ? state : { ...state, [action.key]: nextValue };
    }
    default: {
      const unhandledActionType: never = actionType;
      throw new Error(`Unsupported app local state action: ${String(unhandledActionType)}`);
    }
  }
};

const getModuleFromView = (view: View | '404'): string | null => {
  if (view === '404') return null;
  if (view.startsWith('timesheets/')) return 'timesheets';
  if (view.startsWith('crm/')) return 'crm';
  if (view.startsWith('sales/')) return 'sales';
  if (view.startsWith('catalog/')) return 'catalog';
  if (view.startsWith('inventory/')) return 'inventory';
  if (view.startsWith('hr/')) return 'hr';
  if (view.startsWith('projects/')) return 'projects';
  if (view.startsWith('accounting/')) return 'accounting';
  if (view.startsWith('suppliers/')) return 'suppliers';
  if (view.startsWith('reports/')) return 'reports';
  if (view.startsWith('administration/')) return 'administration';
  return null;
};

const isUserScopedTimesheetView = (view: View | '404') =>
  view === 'timesheets/tracker' || view === 'timesheets/ril';

const EMPTY_PERMISSIONS: string[] = [];

type TestEmailResult = { success: boolean; code: string; params?: Record<string, string> };

const updateUserPassword = async (currentPassword: string, newPassword: string) => {
  try {
    await api.auth.updatePassword(currentPassword, newPassword);
  } catch (err) {
    console.error('Failed to update password:', err);
    throw err;
  }
};

const listMcpTokens = () => api.settings.listMcpTokens();

const createMcpToken = (name: string, scope: McpTokenScope) =>
  api.settings.createMcpToken(name, scope);

const revokeMcpToken = (id: string) => api.settings.revokeMcpToken(id);

const testEmail = async (recipientEmail: string): Promise<TestEmailResult> => {
  try {
    const result = await api.email.sendTestEmail(recipientEmail);
    return result;
  } catch (err) {
    console.error('Failed to send test email:', err);
    return {
      success: false,
      code: 'TEST_EMAIL_ERROR',
      params: { error: err instanceof Error ? err.message : 'Failed to send test email' },
    };
  }
};

const TrackerModeToggle: React.FC<{
  mode: 'daily' | 'weekly';
  onModeChange: (mode: 'daily' | 'weekly') => void;
}> = ({ mode, onModeChange }) => {
  const { t } = useTranslation('timesheets');

  return (
    <div className="flex justify-center">
      <div className="relative grid grid-cols-2 bg-background border border-border shadow-sm p-1 rounded-full w-full max-w-60">
        <div
          className={`absolute top-1 bottom-1 w-[calc(50%-4px)] bg-muted rounded-full shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
            mode === 'daily' ? 'translate-x-0 left-1' : 'translate-x-full left-1'
          }`}
        ></div>
        <button
          type="button"
          onClick={() => onModeChange('daily')}
          className={`relative z-10 w-full py-2 text-xs font-bold transition-colors duration-300 ${mode === 'daily' ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {t('tracker.mode.daily')}
        </button>
        <button
          type="button"
          onClick={() => onModeChange('weekly')}
          className={`relative z-10 w-full py-2 text-xs font-bold transition-colors duration-300 ${mode === 'weekly' ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {t('tracker.mode.weekly')}
        </button>
      </div>
    </div>
  );
};

const TrackerUserSelector: React.FC<{
  availableUsers: User[];
  currentUser: User;
  viewingUserId: string;
  onViewUserChange: (id: string) => void;
}> = ({ availableUsers, currentUser, viewingUserId, onViewUserChange }) => {
  const { t } = useTranslation('timesheets');
  const viewingUser = availableUsers.find((u) => u.id === viewingUserId);
  const isViewingSelf = viewingUserId === currentUser.id;
  const userOptions = useMemo(
    () =>
      availableUsers.map((u) => ({
        id: u.id,
        name: u.name,
        badge: u.id === currentUser.id ? t('tracker.you') : undefined,
      })),
    [availableUsers, currentUser.id, t],
  );

  if (availableUsers.length <= 1) return null;

  return (
    <div className="max-w-xl mx-auto">
      <div className="rounded-lg border border-border bg-background shadow-sm p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`size-9 rounded-full flex items-center justify-center font-bold text-xs shadow-sm shrink-0 ${isViewingSelf ? 'bg-praetor/10 text-praetor' : 'bg-amber-500/10 text-amber-600'}`}
          >
            {viewingUser?.avatarInitials}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              {isViewingSelf ? t('tracker.myTimesheet') : t('tracker.managingUser')}
            </p>
            <p className="text-sm font-bold text-foreground truncate">{viewingUser?.name}</p>
          </div>
        </div>
        <div className="w-full sm:w-56 space-y-1.5 shrink-0">
          <div className="flex min-h-6 items-center justify-between gap-2">
            <FieldLabel>{t('tracker.switchUserView')}</FieldLabel>
            {!isViewingSelf && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onViewUserChange(currentUser.id)}
                className="gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
              >
                <i className="fa-solid fa-arrow-left" aria-hidden="true"></i>
                {t('tracker.backToMe')}
              </Button>
            )}
          </div>
          <SelectControl
            options={userOptions}
            value={viewingUserId}
            onChange={(val) => onViewUserChange(val as string)}
            searchable={true}
          />
        </div>
      </div>
    </div>
  );
};

const TrackerActivityTable: React.FC<{
  selectedDate: string;
  entries: TimeEntry[];
  dailyTotal: number;
  dailyGoal: number;
  canDuplicateEntry: (entry: TimeEntry) => boolean;
  onEditEntry: (entry: TimeEntry) => void;
  onDuplicateEntry: (entry: TimeEntry) => void;
  onDeleteEntryClick: (entry: TimeEntry) => void;
}> = ({
  selectedDate,
  entries,
  dailyTotal,
  dailyGoal,
  canDuplicateEntry,
  onEditEntry,
  onDuplicateEntry,
  onDeleteEntryClick,
}) => {
  const { t } = useTranslation('timesheets');
  const activityHeaderExtras = useMemo(
    () =>
      selectedDate ? (
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
            {t('tracker.dayTotal')}
          </span>
          <span
            className={`text-lg font-black transition-colors ${dailyTotal > dailyGoal ? 'text-destructive' : 'text-praetor'}`}
          >
            {formatDecimal(dailyTotal)} h
          </span>
        </div>
      ) : undefined,
    [dailyGoal, dailyTotal, selectedDate, t],
  );
  const activityColumns = useMemo<Column<TimeEntry>[]>(
    () => [
      { id: 'date', header: t('entry.date'), accessorKey: 'date', hidden: !!selectedDate },
      {
        id: 'client',
        header: t('entry.client'),
        accessorKey: 'clientName',
        cell: ({ row }) => <span className="font-semibold text-zinc-800">{row.clientName}</span>,
      },
      {
        id: 'project',
        header: t('entry.project'),
        accessorKey: 'projectName',
        cell: ({ row }) => <span className="font-semibold text-zinc-800">{row.projectName}</span>,
      },
      {
        id: 'task',
        header: t('entry.task'),
        accessorKey: 'task',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-800">{row.task}</span>
            {row.isPlaceholder && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <i className="fa-solid fa-repeat text-[10px] text-praetor/70" />
                  </span>
                </TooltipTrigger>
                <TooltipContent>{t('entry.recurringTask')}</TooltipContent>
              </Tooltip>
            )}
          </div>
        ),
      },
      {
        id: 'location',
        header: t('entry.location'),
        accessorKey: 'location',
        cell: ({ row }) =>
          row.location ? (
            <StatusBadge
              type={row.location}
              label={t(
                `entry.locationTypes.${row.location.replace(/_([a-z])/g, (_, c) => (c as string).toUpperCase())}`,
              )}
            />
          ) : (
            <span className="text-zinc-300 text-xs">-</span>
          ),
      },
      {
        id: 'notes',
        header: t('tracker.notes'),
        accessorKey: 'notes',
        className: 'whitespace-normal',
        cell: ({ row }) =>
          row.notes ? (
            <div className="text-zinc-500 text-xs italic leading-relaxed">{row.notes}</div>
          ) : (
            <span className="text-zinc-300 text-xs">-</span>
          ),
      },
      {
        id: 'duration',
        header: t('entry.hours'),
        accessorKey: 'duration',
        cell: ({ row }) => (
          <span className="font-black text-zinc-900">
            {row.isPlaceholder && row.duration === 0 ? '--' : formatDecimal(row.duration)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('common:labels.actions', { defaultValue: 'Actions' }),
        disableSorting: true,
        disableFiltering: true,
        sticky: 'right',
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('common:buttons.edit')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditEntry(row);
                    }}
                    className="text-muted-foreground hover:text-praetor"
                  >
                    <i className="fa-solid fa-pen text-xs"></i>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{t('common:buttons.edit')}</TooltipContent>
            </Tooltip>
            {canDuplicateEntry(row) ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('entry.duplicate')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateEntry(row);
                      }}
                      className="text-muted-foreground hover:text-praetor"
                    >
                      <i className="fa-solid fa-copy text-xs"></i>
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{t('entry.duplicate')}</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('common:buttons.delete')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteEntryClick(row);
                    }}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <i className="fa-solid fa-trash-can text-xs"></i>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{t('common:buttons.delete')}</TooltipContent>
            </Tooltip>
          </div>
        ),
      },
    ],
    [selectedDate, t, canDuplicateEntry, onEditEntry, onDuplicateEntry, onDeleteEntryClick],
  );

  return (
    <StandardTable<TimeEntry>
      title={
        selectedDate
          ? t('tracker.activityFor', {
              date: formatDateOnlyForLocale(selectedDate, undefined, {
                month: 'long',
                day: 'numeric',
              }),
            })
          : t('entry.recentActivity')
      }
      headerExtras={activityHeaderExtras}
      data={entries}
      columns={activityColumns}
      defaultRowsPerPage={10}
      rowClassName={(row) => (row.isPlaceholder ? 'bg-praetor/5 italic' : '')}
      emptyState={
        <div className="px-6 py-20 text-center">
          <i className="fa-solid fa-calendar-day text-4xl text-zinc-100 mb-4 block" />
          <p className="text-zinc-400 font-medium text-sm">{t('tracker.noEntries')}</p>
        </div>
      }
    />
  );
};

const RecurringEntryDeleteModal: React.FC<{
  entry: TimeEntry;
  onAction: (action: 'stop' | 'delete_future' | 'delete_all') => void;
  onCancel: () => void;
}> = ({ entry, onAction, onCancel }) => {
  const { t } = useTranslation('timesheets');

  return (
    <Modal
      isOpen
      onClose={onCancel}
      ariaLabel={null}
      backdropClass="bg-zinc-900/50 backdrop-blur-sm"
      closeOnBackdrop={false}
      closeOnEsc={false}
    >
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95 animation-duration-200">
        <div className="p-6 border-b border-zinc-100">
          <ModalTitle className="leading-normal text-zinc-800">
            <i className="fa-solid fa-triangle-exclamation text-amber-500" aria-hidden="true"></i>
            {t('entry.stopRecurringTask')}
          </ModalTitle>
          <p className="text-sm text-zinc-500 mt-1">
            {t('entry.howHandleEntries')} <strong className="text-zinc-800">{entry.task}</strong>?
          </p>
        </div>

        <div className="p-4 space-y-3">
          <button
            type="button"
            onClick={() => onAction('stop')}
            className="w-full text-left p-4 rounded-xl border border-zinc-200 hover:border-praetor/30 hover:bg-praetor/5 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-zinc-800 group-hover:text-praetor">
                {t('recurring.stopOnly')}
              </span>
              <i className="fa-solid fa-pause text-zinc-300 group-hover:text-praetor"></i>
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">{t('recurring.stopOnlyDesc')}</p>
          </button>

          <button
            type="button"
            onClick={() => onAction('delete_future')}
            className="w-full text-left p-4 rounded-xl border border-zinc-200 hover:border-red-300 hover:bg-red-50 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-zinc-800 group-hover:text-red-700">
                {t('recurring.deleteFuture')}
              </span>
              <i className="fa-solid fa-forward text-zinc-300 group-hover:text-red-500"></i>
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
              {t('recurring.deleteFutureDesc')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onAction('delete_all')}
            className="w-full text-left p-4 rounded-xl border border-red-100 bg-red-50/50 hover:bg-red-100 hover:border-red-300 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-red-700">{t('recurring.deleteAll')}</span>
              <i className="fa-solid fa-dumpster-fire text-red-400 group-hover:text-red-600"></i>
            </div>
            <p className="text-xs text-red-600/70 leading-relaxed">
              {t('recurring.deleteAllDesc')}
            </p>
          </button>
        </div>

        <div className="p-4 bg-zinc-50 border-t border-zinc-100 text-right">
          <button
            type="button"
            data-autofocus
            onClick={onCancel}
            className="px-4 py-2 text-sm font-bold text-zinc-500 hover:text-zinc-800 transition-colors"
          >
            {t('entry.cancel')}
          </button>
        </div>
      </div>
    </Modal>
  );
};

const TrackerView: React.FC<{
  entries: TimeEntry[];
  clients: Client[];
  projects: Project[];
  projectTasks: ProjectTask[];
  onAddEntry: (entry: TimeEntryDraft) => Promise<boolean>;
  onDeleteEntry: (id: string) => void;
  onUpdateEntry: (
    id: string,
    updates: Partial<Omit<TimeEntry, 'version'>> & Pick<TimeEntry, 'version'>,
  ) => void;
  startOfWeek: 'Monday' | 'Sunday';
  treatSaturdayAsHoliday: boolean;
  allowWeekendSelection: boolean;
  onMakeRecurring: (
    taskId: string,
    pattern: 'daily' | 'weekly' | 'monthly' | string,
    startDate?: string,
    endDate?: string,
    duration?: number,
  ) => Promise<boolean>;
  permissions: string[];
  viewingUserId: string;
  onViewUserChange: (id: string) => void;
  availableUsers: User[];
  currentUser: User;
  dailyGoal: number;
  onAddBulkEntries: (
    entries: TimeEntryDraft[],
    options?: { silent?: boolean },
  ) => Promise<AddBulkResult>;
  onRecurringAction: (taskId: string, action: 'stop' | 'delete_future' | 'delete_all') => void;
  defaultLocation?: TimeEntryLocation;
  onAddCustomTask: (
    name: string,
    projectId: string,
    recurringConfig?: { isRecurring: boolean; pattern: 'daily' | 'weekly' | 'monthly' },
    description?: string,
    details?: Pick<
      ProjectTask,
      'monthlyEffort' | 'duration' | 'revenue' | 'notes' | 'billingType' | 'billingFrequency'
    >,
    key?: string,
  ) => Promise<ProjectTask>;
  currency: string;
}> = ({
  entries,
  clients,
  projects,
  projectTasks,
  onAddEntry,
  onDeleteEntry,
  onUpdateEntry,
  startOfWeek,
  treatSaturdayAsHoliday,
  allowWeekendSelection,
  onMakeRecurring,
  permissions,
  viewingUserId,
  onViewUserChange,
  availableUsers,
  currentUser,
  dailyGoal,
  onAddBulkEntries,
  onRecurringAction,
  defaultLocation = 'remote',
  onAddCustomTask,
  currency,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());
  const [trackerMode, setTrackerMode] = useState<'daily' | 'weekly'>(() => {
    const saved = localStorage.getItem('trackerMode');
    return saved === 'daily' || saved === 'weekly' ? saved : 'daily';
  });

  useEffect(() => {
    localStorage.setItem('trackerMode', trackerMode);
  }, [trackerMode]);

  const filteredEntries = useMemo(() => {
    if (!selectedDate) return entries;
    return entries.filter((e) => e.date === selectedDate);
  }, [entries, selectedDate]);

  const dailyTotal = useMemo(() => {
    return filteredEntries.reduce((sum, e) => sum + e.duration, 0);
  }, [filteredEntries]);
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<TimeEntry | null>(null);
  const [editingEntry, setEditingEntry] = useState<TimeEntry | null>(null);
  const [duplicatingEntry, setDuplicatingEntry] = useState<TimeEntry | null>(null);
  const { t } = useTranslation('timesheets');

  const duplicateConflictDates = useMemo(() => {
    if (!duplicatingEntry) return [];
    return collectDuplicateConflictDates(entries, duplicatingEntry);
  }, [duplicatingEntry, entries]);

  const canCreateTrackerEntries = hasScopedActionPermission(
    permissions,
    'timesheets.tracker',
    'create',
  );
  const projectsById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  );
  const canDuplicateEntry = useCallback(
    (entry: TimeEntry) =>
      canCreateTrackerEntries &&
      Boolean(entry.notes?.trim()) &&
      canCreateTimeEntryForProject(projectsById.get(entry.projectId), permissions),
    [canCreateTrackerEntries, permissions, projectsById],
  );

  const handleDuplicateEntry = useCallback(
    async (dates: string[]) => {
      if (!duplicatingEntry) {
        throw new Error('duplicate-entry-missing');
      }
      const sameTaskDayCount = countSelectedConflictDates(dates, duplicateConflictDates);
      const drafts = buildDuplicateTimeEntryDrafts(duplicatingEntry, dates, projectTasks);
      const result = await onAddBulkEntries(drafts, { silent: true });
      const createdCount = result.created.length;
      const failedCount = result.failed.length;

      if (createdCount === 0) {
        // Always-append creates are not idempotent: after a lost response the row may
        // already exist, so close and ask the user to verify before trying again.
        toastError(t('entry.duplicateFailed'));
        return;
      }
      if (failedCount > 0) {
        toastSuccess(
          t('entry.duplicatePartial', {
            created: createdCount,
            total: dates.length,
            failed: failedCount,
          }),
        );
        return;
      }
      if (sameTaskDayCount > 0) {
        toastWarning(
          t('entry.duplicatedWithSameTaskNotice', {
            count: createdCount,
            sameTaskDays: sameTaskDayCount,
          }),
        );
        return;
      }
      toastSuccess(t('entry.duplicated', { count: createdCount }));
    },
    [duplicatingEntry, duplicateConflictDates, onAddBulkEntries, projectTasks, t],
  );

  const handleDeleteClick = useCallback(
    (entry: TimeEntry) => {
      const task = projectTasks.find((t) =>
        entry.taskId
          ? t.id === entry.taskId
          : t.name === entry.task && t.projectId === entry.projectId,
      );
      if (entry.isPlaceholder || task?.isRecurring) {
        // Show modal for recurring entries
        // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- This is an event handler, not a functional state updater.
        setPendingDeleteEntry(entry);
      } else {
        // Direct delete for normal entries
        onDeleteEntry(entry.id);
      }
    },
    [projectTasks, onDeleteEntry],
  );

  const handleRecurringDelete = (action: 'stop' | 'delete_future' | 'delete_all') => {
    if (!pendingDeleteEntry) return;
    const task = projectTasks.find((t) =>
      pendingDeleteEntry.taskId
        ? t.id === pendingDeleteEntry.taskId
        : t.name === pendingDeleteEntry.task && t.projectId === pendingDeleteEntry.projectId,
    );
    if (task) {
      onRecurringAction(task.id, action);
    }
    setPendingDeleteEntry(null);
  };

  return (
    <div className="flex flex-col gap-6">
      <TrackerModeToggle mode={trackerMode} onModeChange={setTrackerMode} />
      <TrackerUserSelector
        availableUsers={availableUsers}
        currentUser={currentUser}
        viewingUserId={viewingUserId}
        onViewUserChange={onViewUserChange}
      />

      {trackerMode === 'weekly' ? (
        <WeeklyView
          entries={entries}
          clients={clients}
          projects={projects}
          projectTasks={projectTasks}
          permissions={permissions}
          currency={currency}
          onAddCustomTask={onAddCustomTask}
          onAddBulkEntries={onAddBulkEntries}
          onUpdateEntry={onUpdateEntry}
          onDeleteEntry={onDeleteEntry}
          viewingUserId={viewingUserId}
          selectedDate={selectedDate}
          onSelectedDateChange={setSelectedDate}
          startOfWeek={startOfWeek}
          treatSaturdayAsHoliday={treatSaturdayAsHoliday}
          allowWeekendSelection={allowWeekendSelection}
          defaultLocation={defaultLocation}
          dailyGoal={dailyGoal}
        />
      ) : (
        <div className="space-y-6">
          <div className="w-full xl:w-[calc(45%+300px+1.5rem)] xl:mx-auto space-y-6">
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start xl:items-stretch">
              <DailyView
                clients={clients}
                projects={projects}
                projectTasks={projectTasks}
                onAdd={onAddEntry}
                selectedDate={selectedDate}
                onMakeRecurring={onMakeRecurring}
                permissions={permissions}
                dailyGoal={dailyGoal}
                currentDayTotal={dailyTotal}
                defaultLocation={defaultLocation}
                onAddCustomTask={onAddCustomTask}
                currency={currency}
              />

              <div className="w-full xl:max-w-[300px] xl:h-full">
                <Calendar
                  selectedDate={selectedDate}
                  onDateSelect={setSelectedDate}
                  entries={entries}
                  startOfWeek={startOfWeek}
                  treatSaturdayAsHoliday={treatSaturdayAsHoliday}
                  dailyGoal={dailyGoal}
                  allowWeekendSelection={allowWeekendSelection}
                  size="compact"
                />
              </div>
            </div>

            <TrackerActivityTable
              selectedDate={selectedDate}
              entries={filteredEntries}
              dailyTotal={dailyTotal}
              dailyGoal={dailyGoal}
              canDuplicateEntry={canDuplicateEntry}
              onEditEntry={setEditingEntry}
              onDuplicateEntry={setDuplicatingEntry}
              onDeleteEntryClick={handleDeleteClick}
            />
          </div>
        </div>
      )}

      <EntryEditDialog
        entry={editingEntry}
        onClose={() => setEditingEntry(null)}
        onSave={onUpdateEntry}
        clients={clients}
        projects={projects}
        projectTasks={projectTasks}
        permissions={permissions}
        currency={currency}
        onAddCustomTask={onAddCustomTask}
      />

      <EntryDuplicateDialog
        entry={duplicatingEntry}
        onClose={() => setDuplicatingEntry(null)}
        onDuplicate={handleDuplicateEntry}
        existingConflictDates={duplicateConflictDates}
        startOfWeek={startOfWeek}
        treatSaturdayAsHoliday={treatSaturdayAsHoliday}
      />

      {pendingDeleteEntry && (
        <RecurringEntryDeleteModal
          entry={pendingDeleteEntry}
          onAction={handleRecurringDelete}
          onCancel={() => setPendingDeleteEntry(null)}
        />
      )}
    </div>
  );
};

const handleGeneralSettingsUpdateError = (err: unknown) => {
  console.error('Failed to update general settings:', err);
  toastError('Failed to update settings');
};
const useAppContentController = () => {
  const { t: tApp } = useTranslation(['common', 'reports', 'sales', 'accounting']);

  const [moduleState, dispatchModuleState] = useReducer(
    appModuleStateReducer,
    INITIAL_APP_MODULE_STATE,
  );
  const {
    users,
    clients,
    projects,
    projectTasks,
    resales,
    resaleCategories,
    resaleOrderOptions,
    products,
    quotes,
    quoteCommunicationChannels,
    clientOffers,
    clientsOrders,
    invoices,
    suppliers,
    supplierQuotes,
    supplierOrders,
    supplierInvoices,
    entries,
    workUnits,
    responsibleUserOptions,
  } = moduleState;
  const setUsers = useCallback<React.Dispatch<React.SetStateAction<User[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'users', value }),
    [],
  );
  const setClients = useCallback<React.Dispatch<React.SetStateAction<Client[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'clients', value }),
    [],
  );
  const setProjects = useCallback<React.Dispatch<React.SetStateAction<Project[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'projects', value }),
    [],
  );
  const setProjectTasks = useCallback<React.Dispatch<React.SetStateAction<ProjectTask[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'projectTasks', value }),
    [],
  );
  const setResales = useCallback<React.Dispatch<React.SetStateAction<Resale[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'resales', value }),
    [],
  );
  const setResaleCategories = useCallback<React.Dispatch<React.SetStateAction<ResaleCategory[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'resaleCategories', value }),
    [],
  );
  const setResaleOrderOptions = useCallback<
    React.Dispatch<React.SetStateAction<ResaleOrderOption[]>>
  >((value) => dispatchModuleState({ type: 'set', key: 'resaleOrderOptions', value }), []);
  const setProducts = useCallback<React.Dispatch<React.SetStateAction<Product[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'products', value }),
    [],
  );
  const setQuotes = useCallback<React.Dispatch<React.SetStateAction<Quote[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'quotes', value }),
    [],
  );
  const setQuoteCommunicationChannels = useCallback<
    React.Dispatch<React.SetStateAction<QuoteCommunicationChannel[]>>
  >((value) => dispatchModuleState({ type: 'set', key: 'quoteCommunicationChannels', value }), []);
  const setClientOffers = useCallback<React.Dispatch<React.SetStateAction<ClientOffer[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'clientOffers', value }),
    [],
  );
  const setInvoices = useCallback<React.Dispatch<React.SetStateAction<Invoice[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'invoices', value }),
    [],
  );
  const setSuppliers = useCallback<React.Dispatch<React.SetStateAction<Supplier[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'suppliers', value }),
    [],
  );
  const setSupplierQuotes = useCallback<React.Dispatch<React.SetStateAction<SupplierQuote[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'supplierQuotes', value }),
    [],
  );
  const setSupplierOrders = useCallback<React.Dispatch<React.SetStateAction<SupplierSaleOrder[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'supplierOrders', value }),
    [],
  );
  const setSupplierInvoices = useCallback<React.Dispatch<React.SetStateAction<SupplierInvoice[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'supplierInvoices', value }),
    [],
  );
  const setEntries = useCallback<React.Dispatch<React.SetStateAction<TimeEntry[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'entries', value }),
    [],
  );
  const setWorkUnits = useCallback<React.Dispatch<React.SetStateAction<WorkUnit[]>>>(
    (value) => dispatchModuleState({ type: 'set', key: 'workUnits', value }),
    [],
  );
  const setResponsibleUserOptions = useCallback<
    React.Dispatch<React.SetStateAction<ResponsibleUserOption[]>>
  >((value) => dispatchModuleState({ type: 'set', key: 'responsibleUserOptions', value }), []);
  const taskUpdateQueueStateRef = useRef<TaskUpdateQueueState | null>(null);
  if (taskUpdateQueueStateRef.current === null) {
    taskUpdateQueueStateRef.current = createTaskUpdateQueueState();
  }
  const taskUpdateQueueState = taskUpdateQueueStateRef.current;
  // Bumped on logout/role-switch so in-flight cursor streams stop appending stale rows.
  const entriesStreamTokenRef = useRef(0);
  // Bumped on navigation/auth reset so stale module-load completions cannot commit state.
  const moduleLoadTokenRef = useRef(0);
  const loadedTimesheetsViewRef = useRef<string | null>(null);
  // The tracker entry dataset is server-scoped to the selected user. Remember whose
  // dataset completed so changing the user cannot reuse an unrelated in-memory page.
  const loadedTrackerUserIdRef = useRef<string | null>(null);
  const [localState, dispatchLocalState] = useReducer(
    appLocalStateReducer,
    INITIAL_APP_LOCAL_STATE,
  );
  const {
    generalSettings,
    branding,
    ssoProviders,
    emailConfig,
    roles,
    notificationsState,
    viewingUserCatalogState,
  } = localState;
  const setGeneralSettings = useCallback<
    React.Dispatch<React.SetStateAction<GeneralSettingsState>>
  >((value) => dispatchLocalState({ type: 'set', key: 'generalSettings', value }), []);
  const setBranding = useCallback<React.Dispatch<React.SetStateAction<AppLocalState['branding']>>>(
    (value) => dispatchLocalState({ type: 'set', key: 'branding', value }),
    [],
  );
  const setEmailConfig = useCallback<React.Dispatch<React.SetStateAction<EmailConfig>>>(
    (value) => dispatchLocalState({ type: 'set', key: 'emailConfig', value }),
    [],
  );
  const setSsoProviders = useCallback<React.Dispatch<React.SetStateAction<PublicSsoProvider[]>>>(
    (value) => dispatchLocalState({ type: 'set', key: 'ssoProviders', value }),
    [],
  );
  const setRoles = useCallback<React.Dispatch<React.SetStateAction<Role[]>>>(
    (value) => dispatchLocalState({ type: 'set', key: 'roles', value }),
    [],
  );
  const setNotificationsState = useCallback<
    React.Dispatch<React.SetStateAction<NotificationsState>>
  >((value) => dispatchLocalState({ type: 'set', key: 'notificationsState', value }), []);
  const setViewingUserCatalogState = useCallback<
    React.Dispatch<React.SetStateAction<TrackerCatalogState>>
  >((value) => dispatchLocalState({ type: 'set', key: 'viewingUserCatalogState', value }), []);
  // Branding is public and must persist across login/logout so the login screen
  // and sidebar stay consistent. clearAuthScopedAppState intentionally leaves it alone.
  const {
    loadedModules,
    moduleLoadErrors,
    isModuleLoaded,
    isModuleLoading,
    loadDatasets,
    markModuleLoaded,
    invalidateModules,
    recordFailures,
    appendFailure,
    reset: resetModuleLoader,
  } = useModuleLoader();
  const hasLoadedGeneralSettingsRef = useRef(false);
  const generalSettingsLoadPromiseRef = useRef<Promise<IGeneralSettings> | null>(null);
  const hasLoadedSsoProvidersRef = useRef(false);
  const hasLoadedEmailConfigRef = useRef(false);
  const hasLoadedGeneralSettings = hasLoadedGeneralSettingsRef.current;

  const hasLoadedRolesRef = useRef(false);

  const loadGeneralSettingsOnce = useCallback(
    async (shouldApply: () => boolean = () => true) => {
      if (hasLoadedGeneralSettingsRef.current) return;
      if (generalSettingsLoadPromiseRef.current === null) {
        generalSettingsLoadPromiseRef.current = api.generalSettings.get().finally(() => {
          generalSettingsLoadPromiseRef.current = null;
        });
      }

      const genSettings = await generalSettingsLoadPromiseRef.current;
      if (!shouldApply() || hasLoadedGeneralSettingsRef.current) return;

      setGeneralSettings(toGeneralSettingsState(genSettings));
      hasLoadedGeneralSettingsRef.current = true;
    },
    [setGeneralSettings],
  );

  // Items and unread count share one state so handlers can derive both from
  // `prev` in a single updater — splitting them races the 60s polling refresh
  // (issue #513).
  const notifications = notificationsState.items;
  const unreadNotificationCount = notificationsState.unreadCount;
  const VALID_VIEWS: View[] = useMemo(
    () => [
      'timesheets/tracker',
      'timesheets/ril',
      'timesheets/recurring',
      'administration/user-management',
      'administration/roles',
      'administration/authentication',
      'administration/general',
      'administration/email',
      'administration/logs',
      'administration/webhooks',
      'crm/clients',
      'crm/suppliers',
      // Sales module
      'sales/client-quotes',
      'sales/client-offers',
      'sales/supplier-quotes',
      // Accounting module
      'accounting/clients-orders',
      'accounting/clients-invoices',
      'accounting/supplier-orders',
      'accounting/supplier-invoices',
      // Catalog module
      'catalog/internal-listing',
      'projects/manage',
      'projects/detail',
      'projects/resales',
      'projects/tasks',
      'hr/internal',
      'hr/external',
      'hr/work-units',
      'inventory/personal',
      'inventory/internal',
      'inventory/subscriptions',
      // Reports module
      'reports/ai-reporting',
      'reports/time-report',
      'docs',
      'docs/api',
    ],
    [],
  );

  // Parsed once at mount: a quick-view link opened in a fresh tab arrives as a
  // deep link (`#/<view>?filterId=<id>`). The view + filter id are seeded into
  // state below so the target page renders pre-filtered with no 404 flash. The
  // hash-sync effect later normalizes the query out of the address bar.

  const [entry] = useState(() => readSsoEntry(VALID_INITIAL_VIEWS));
  useEffect(() => clearSsoEntry(), []);
  const [navigationState, dispatchNavigation] = useReducer(
    appNavigationReducer,
    entry.view,
    createInitialNavigationState,
  );
  const {
    activeView,
    userSettingsTab,
    clientQuoteFilterId,
    clientOfferFilterId,
    supplierQuoteFilterId,
    supplierOrderFilterId,
    clientsOrderFilterId,
    productFilterId,
    selectedProjectId,
    viewingUserId,
  } = navigationState;
  const setClientQuoteFilterId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'clientQuoteFilterId', value }),
    [],
  );
  const setClientOfferFilterId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'clientOfferFilterId', value }),
    [],
  );
  const setSupplierQuoteFilterId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'supplierQuoteFilterId', value }),
    [],
  );
  const setSupplierOrderFilterId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'supplierOrderFilterId', value }),
    [],
  );
  const setClientsOrderFilterId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'clientsOrderFilterId', value }),
    [],
  );
  const setSelectedProjectId = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
    (value) => dispatchNavigation({ type: 'set-nullable', key: 'selectedProjectId', value }),
    [],
  );
  const setViewingUserId = useCallback<React.Dispatch<React.SetStateAction<string>>>(
    (value) => dispatchNavigation({ type: 'set-string', key: 'viewingUserId', value }),
    [],
  );
  const setUserSettingsTab = useCallback((tab: UserSettingsTab | null) => {
    dispatchNavigation({ type: 'set-user-settings-tab', tab });
  }, []);

  // Navigation-aware setter: clears any *FilterId state that isn't valid for
  // the destination view, batched in the SAME commit as the view change.
  // Combined with the latest-value refs below, this gives two defenses
  // against stale filter IDs after async navigation: the setter clears
  // synchronously on view change, and handler factories read filter IDs via
  // refs so in-flight awaits still observe the latest value.
  const activeViewRef = useLatestRef<View | '404'>(activeView);
  const currentUserRef = useRef<User | null>(null);
  const viewingUserIdRef = useLatestRef(viewingUserId);
  // Short-circuits hashchange events fired by our own writes. See
  // utils/programmaticHashTracker.ts for why this is a counter rather than a
  // single-value marker (issue #623). Also still prevents an infinite rewrite
  // loop if canonicalizeLegacyHash ever becomes non-idempotent (issue #540).
  const programmaticHashTrackerRef = useRef<ProgrammaticHashTracker | null>(null);
  if (programmaticHashTrackerRef.current === null) {
    programmaticHashTrackerRef.current = createProgrammaticHashTracker();
  }
  const programmaticHashTracker = programmaticHashTrackerRef.current;
  const [initialProjectOrder, setInitialProjectOrder] = useState<Pick<
    ClientsOrder,
    'id' | 'clientId' | 'clientName'
  > | null>(null);
  const setActiveView = useCallback<React.Dispatch<React.SetStateAction<View | '404'>>>(
    (next) => {
      const resolved =
        typeof next === 'function'
          ? (next as (prev: View | '404') => View | '404')(activeViewRef.current)
          : next;
      dispatchNavigation({ type: 'set-active-view', activeView: resolved });
      if (resolved !== 'projects/manage') setInitialProjectOrder(null);
      if (resolved !== 'projects/detail') {
        setSelectedProjectId(null);
      }
      const currentUser = currentUserRef.current;
      if (
        currentUser &&
        !isUserScopedTimesheetView(resolved) &&
        viewingUserIdRef.current !== currentUser.id
      ) {
        viewingUserIdRef.current = currentUser.id;
        React.startTransition(() => setViewingUserId(currentUser.id));
      }
    },
    [activeViewRef, setSelectedProjectId, setViewingUserId, viewingUserIdRef],
  );
  const setProjectsViewTab = useCallback(
    (tab: ProjectsViewTab) => setActiveView(tab === 'tasks' ? 'projects/tasks' : 'projects/manage'),
    [setActiveView],
  );

  // Latest-value refs for handler factories. The handlers read these BEFORE
  // and AFTER awaited API calls; getters backed by refs let the memoized
  // factories observe up-to-date state once promises resolve (a navigation can
  // clear `clientQuoteFilterId` mid-await, or a new project can land between
  // factory creation and a `clients.remove()` call, for example).
  const clientQuoteFilterIdRef = useLatestRef(clientQuoteFilterId);
  const clientOfferFilterIdRef = useLatestRef(clientOfferFilterId);
  const supplierQuoteFilterIdRef = useLatestRef(supplierQuoteFilterId);
  const projectsRef = useLatestRef(projects);
  const quotesRef = useLatestRef(quotes);
  const clientOffersRef = useLatestRef(clientOffers);
  const entriesRef = useLatestRef(entries);

  const clearAuthScopedAppState = useCallback(() => {
    // Bump cancellation tokens before any setter call so in-flight async
    // commits (module loads, entries pagination) gate out before their
    // continuations can fire — the setters are queued, but these ref
    // writes take effect synchronously.
    moduleLoadTokenRef.current++;
    entriesStreamTokenRef.current++;
    loadedTrackerUserIdRef.current = null;
    setInitialProjectOrder(null);
    resetModuleLoader();
    const setModuleState = <Key extends keyof AppModuleState>(
      key: Key,
      value: React.SetStateAction<AppModuleState[Key]>,
    ) => {
      dispatchModuleState({ type: 'set', key, value } as AppModuleStateSetAction);
    };
    const setLocalState = <Key extends keyof AppLocalState>(
      key: Key,
      value: React.SetStateAction<AppLocalState[Key]>,
    ) => {
      dispatchLocalState({ type: 'set', key, value } as AppLocalStateAction);
    };
    const setGeneralSettings = (value: React.SetStateAction<GeneralSettingsState>) => {
      setLocalState('generalSettings', value);
    };
    clearAuthScopedState({
      hasLoadedGeneralSettings: () => {
        hasLoadedGeneralSettingsRef.current = false;
        generalSettingsLoadPromiseRef.current = null;
      },
      generalSettings: () => setGeneralSettings(INITIAL_GENERAL_SETTINGS),
      hasLoadedEmailConfig: () => {
        hasLoadedEmailConfigRef.current = false;
      },
      emailConfig: () => setEmailConfig(INITIAL_EMAIL_CONFIG),
      hasLoadedSsoProviders: () => {
        hasLoadedSsoProvidersRef.current = false;
      },
      ssoProviders: () => setLocalState('ssoProviders', []),
      hasLoadedRoles: () => {
        hasLoadedRolesRef.current = false;
      },
      roles: () => setLocalState('roles', []),
      users: () => setModuleState('users', []),
      clients: () => setModuleState('clients', []),
      projects: () => setModuleState('projects', []),
      projectTasks: () => setModuleState('projectTasks', []),
      resales: () => setModuleState('resales', []),
      resaleCategories: () => setModuleState('resaleCategories', []),
      resaleOrderOptions: () => setModuleState('resaleOrderOptions', []),
      products: () => setModuleState('products', []),
      quotes: () => setModuleState('quotes', []),
      quoteCommunicationChannels: () => setModuleState('quoteCommunicationChannels', []),
      clientOffers: () => setModuleState('clientOffers', []),
      clientsOrders: () => setModuleState('clientsOrders', []),
      invoices: () => setModuleState('invoices', []),
      suppliers: () => setModuleState('suppliers', []),
      supplierQuotes: () => setModuleState('supplierQuotes', []),
      supplierOrders: () => setModuleState('supplierOrders', []),
      supplierInvoices: () => setModuleState('supplierInvoices', []),
      entries: () => setModuleState('entries', []),
      workUnits: () => setModuleState('workUnits', []),
      responsibleUserOptions: () => setModuleState('responsibleUserOptions', []),
      viewingUserCatalogState: () =>
        setLocalState('viewingUserCatalogState', {
          userId: '',
          catalogs: null,
          isLoading: false,
        }),
    });
  }, [resetModuleLoader, setEmailConfig]);

  const {
    currentUser,
    isAuthenticated,
    allowAutoSso,
    isLoading,
    logoutReason,
    clearLogoutReason,
    userSettings,
    isLoadingUserSettings,
    updateUserSettings,
    login,
    logout,
    switchRole,
    serverUnreachable,
    dismissServerUnreachable,
  } = useAuth({
    onLogin: (user) => {
      currentUserRef.current = user;
      viewingUserIdRef.current = user.id;
      clearAuthScopedAppState();
      setViewingUserId(user.id);
      const defaultView = getDefaultViewForPermissions(user.permissions || [], VALID_VIEWS);
      const canAccessActive =
        activeView !== '404' ? hasViewAccess(user.permissions || [], activeView as View) : false;
      if (activeView === '404' || !canAccessActive) {
        setActiveView(defaultView);
      }
    },
    onLogout: () => {
      currentUserRef.current = null;
      viewingUserIdRef.current = '';
      clearAuthScopedAppState();
      setViewingUserId('');
      setUserSettingsTab(null);
    },
  });

  // Read by the hashchange listener (mounted once) so it sees the latest committed user
  // without the effect resubscribing — events fired during teardown are lost.
  useLayoutEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Order refreshes can finish after a role switch. Their project counts belong to the old role.
  const setClientsOrders = useMemo(
    () =>
      bindAuthScopedSetter(
        currentUserRef,
        currentUser,
        (value: React.SetStateAction<ClientsOrder[]>) =>
          dispatchModuleState({ type: 'set', key: 'clientsOrders', value }),
      ),
    [currentUser],
  );

  // The inactivity timer is global session state, so load its admin policy once per
  // authenticated session instead of depending on whichever module datasets happen to run.
  useEffect(() => {
    if (!currentUser) return;

    let isCancelled = false;
    loadGeneralSettingsOnce(() => !isCancelled).catch((err) => {
      if (!isCancelled) console.error('Failed to load general settings:', err);
    });

    return () => {
      isCancelled = true;
    };
  }, [currentUser, loadGeneralSettingsOnce]);

  // The login screen always follows the OS/browser color scheme; the signed-in
  // app honors the user's saved theme. applyBrowserTheme() never persists, so a
  // logged-out screen can't clobber the stored preference. useLayoutEffect runs
  // before paint so the correct theme is in place without a flash on toggle.
  // Login additionally self-themes its own scope via useBrowserTheme so it's
  // correct even on a cold, token-less load where this effect runs before Login
  // mounts; the call here keeps the global theme state and any portaled overlays
  // in sync with the OS while logged out — both are intentional, not redundant.
  useLayoutEffect(() => {
    if (isAuthenticated) {
      applyTheme(getTheme());
    } else {
      applyBrowserTheme();
    }
  }, [isAuthenticated]);

  // App-wide branding (company name + logo) is public so the login screen can render it
  // before any user authenticates. Fetched once on mount; failures fall back to the
  // bundled Praetor defaults already held in state.
  useEffect(() => {
    let cancelled = false;
    api.branding
      .getPublic()
      .then((next) => {
        if (!cancelled) setBranding(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [setBranding]);

  const handleLogin = login;
  const handleLogout = logout;
  const handleSwitchRole = useCallback(
    async (roleId: string) => {
      try {
        await switchRole(roleId);
      } catch (err) {
        console.error('Failed to switch role:', err);
        toastError(`Failed to switch role: ${getErrorMessage(err)}`);
      }
    },
    [switchRole],
  );

  const canViewClientOffers = Boolean(
    currentUser &&
    hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['sales/client-offers']),
  );
  const notifyClientOfferCreated = useCallback(
    (offer: Pick<ClientOffer, 'id' | 'revisionCode'>) => {
      toastSuccess(tApp('sales:clientQuotes.offerCreatedToast'), {
        description: formatDocumentCode(offer.id, offer.revisionCode),
        action: resolveOfferCreatedToastAction(canViewClientOffers, {
          label: tApp('sales:clientQuotes.viewOffer'),
          onClick: async () => {
            try {
              setClientOffers(
                await ensureClientOfferAvailable(
                  offer.id,
                  clientOffersRef.current,
                  api.clientOffers.list,
                ),
              );
              setClientQuoteFilterId(null);
              setClientOfferFilterId(offer.id);
              setActiveView('sales/client-offers');
            } catch (err) {
              console.error('Failed to load created client offer:', err);
              toastError(tApp('sales:clientOffers.failedToLoad'));
            }
          },
        }),
      });
    },
    [
      canViewClientOffers,
      clientOffersRef,
      setActiveView,
      setClientOffers,
      setClientQuoteFilterId,
      setClientOfferFilterId,
      tApp,
    ],
  );

  const notifyClientOrderCreated = useCallback(
    (orderId: string) => {
      toastSuccess(tApp('accounting:clientsOrders.orderCreatedToast'), {
        description: orderId,
        action: {
          label: tApp('accounting:clientsOrders.viewOrder'),
          onClick: () => {
            setClientsOrderFilterId(orderId);
            setActiveView('accounting/clients-orders');
          },
        },
      });
    },
    [setActiveView, setClientsOrderFilterId, tApp],
  );

  const notifySupplierOrderCreated = useCallback(
    (order: { id: string; supplierName: string }) => {
      toastSuccess(tApp('accounting:supplierOrders.orderCreatedToast'), {
        description: `${order.id} - ${order.supplierName}`,
        action: {
          label: tApp('accounting:supplierOrders.viewOrder'),
          onClick: () => {
            setSupplierOrderFilterId(order.id);
            setActiveView('accounting/supplier-orders');
          },
        },
      });
    },
    [setActiveView, setSupplierOrderFilterId, tApp],
  );

  const supplierQuoteHandlers = useMemo(
    () =>
      makeSupplierQuoteHandlers({
        // Getter backed by a ref so reads after awaited API calls see the
        // latest value instead of the snapshot captured at factory creation.
        getSupplierQuoteFilterId: () => supplierQuoteFilterIdRef.current,
        setSupplierQuotes,
        setSupplierOrders,
        setSupplierInvoices,
        setSupplierQuoteFilterId,
        setActiveView,
      }),
    [
      setActiveView,
      setSupplierQuotes,
      setSupplierOrders,
      setSupplierInvoices,
      setSupplierQuoteFilterId,
      supplierQuoteFilterIdRef,
    ],
  );

  const quoteHandlers = useMemo(
    () =>
      makeQuoteHandlers({
        // Getters back onto refs so reads after awaited API calls see the
        // latest value instead of the snapshot captured at factory creation.
        getClientQuoteFilterId: () => clientQuoteFilterIdRef.current,
        getClientOfferFilterId: () => clientOfferFilterIdRef.current,
        getQuotes: () => quotesRef.current,
        getClientOffers: () => clientOffersRef.current,
        setQuotes,
        setClientOffers,
        setClientsOrders,
        setInvoices,
        setClientQuoteFilterId,
        setClientOfferFilterId,
        setActiveView,
        refreshSupplierQuoteFlow: supplierQuoteHandlers.refreshSupplierQuoteFlow,
        notifyClientOfferCreated,
        notifyClientOrderCreated,
        notifySupplierOrderCreated,
      }),
    [
      supplierQuoteHandlers.refreshSupplierQuoteFlow,
      setActiveView,
      setQuotes,
      setClientOffers,
      setClientsOrders,
      setInvoices,
      clientOfferFilterIdRef,
      clientOffersRef,
      clientQuoteFilterIdRef,
      quotesRef,
      setClientQuoteFilterId,
      setClientOfferFilterId,
      notifyClientOfferCreated,
      notifyClientOrderCreated,
      notifySupplierOrderCreated,
    ],
  );

  const clientHandlers = useMemo(
    () =>
      makeClientHandlers({
        // Getter backed by a ref so the post-await read of `projects` sees the
        // latest snapshot rather than the one captured at factory creation.
        getProjects: () => projectsRef.current,
        setClients,
        setProjects,
        setProjectTasks,
      }),
    [projectsRef, setClients, setProjects, setProjectTasks],
  );

  const productHandlers = useMemo(() => makeProductHandlers({ setProducts }), [setProducts]);

  const projectHandlers = useMemo(
    () =>
      makeProjectHandlers({
        setProjects,
        setProjectTasks,
        setEntries,
      }),
    [setProjects, setProjectTasks, setEntries],
  );

  // An uncertain edit belongs to one account and active role.
  useLayoutEffect(
    () => projectHandlers.clearPendingEdits,
    [projectHandlers, currentUser?.id, currentUser?.role],
  );

  const resaleHandlers = useMemo(
    () =>
      makeResaleHandlers({
        setResales,
        setResaleCategories,
      }),
    [setResales, setResaleCategories],
  );

  const entryHandlers = useMemo(
    () =>
      makeEntryHandlers({
        currentUser,
        viewingUserId,
        setEntries,
      }),
    [currentUser, viewingUserId, setEntries],
  );

  const invoiceHandlers = useMemo(() => makeInvoiceHandlers({ setInvoices }), [setInvoices]);

  const supplierHandlers = useMemo(() => makeSupplierHandlers({ setSuppliers }), [setSuppliers]);

  const supplierInvoiceHandlers = useMemo(
    () =>
      makeSupplierInvoiceHandlers({
        setSupplierInvoices,
        setActiveView,
      }),
    [setActiveView, setSupplierInvoices],
  );

  const userHandlers = useMemo(
    () =>
      makeUserHandlers({
        currentUser,
        viewingUserId,
        setUsers,
        setRoles,
        setWorkUnits,
        setViewingUserId,
      }),
    [currentUser, viewingUserId, setUsers, setRoles, setWorkUnits, setViewingUserId],
  );

  const quoteIdsWithOffers = useMemo(() => {
    const ids = new Set<string>();
    clientOffers.forEach((offer) => {
      if (offer.linkedQuoteId) {
        ids.add(offer.linkedQuoteId);
      }
    });
    return ids;
  }, [clientOffers]);

  const quoteOfferStatuses = useMemo(() => {
    const map: Record<string, ClientOffer['status']> = {};
    clientOffers.forEach((offer) => {
      if (offer.linkedQuoteId) {
        map[offer.linkedQuoteId] = offer.status;
      }
    });
    return map;
  }, [clientOffers]);

  const offerIdsWithOrders = useMemo(() => {
    const ids = new Set<string>();
    for (const order of clientsOrders) {
      if (order.linkedOfferId) ids.add(order.linkedOfferId);
    }
    return ids;
  }, [clientsOrders]);

  const orderIdsWithInvoices = useMemo(() => {
    const ids = new Set<string>();
    supplierInvoices.forEach((invoice) => {
      if (invoice.linkedSaleId) {
        ids.add(invoice.linkedSaleId);
      }
    });
    return ids;
  }, [supplierInvoices]);

  const isRouteAccessible = useMemo(() => {
    if (activeView === 'docs' || activeView === 'docs/api') {
      return true;
    }
    if (!currentUser) return false;
    if (activeView === '404') return false;
    if (activeView === 'reports/time-report' && currentUser.role === ADMIN_ROLE_ID) {
      return false;
    }
    if (activeView === 'reports/ai-reporting') {
      if (hasLoadedGeneralSettings && !generalSettings.enableAiReporting) return false;
    }

    return hasViewAccess(currentUser.permissions, activeView as View);
  }, [activeView, currentUser, hasLoadedGeneralSettings, generalSettings.enableAiReporting]);
  const activeLoadModuleRef = useLatestRef(
    currentUser && isRouteAccessible ? getModuleFromView(activeView) : null,
  );
  const isTimesheetViewLoadCurrent =
    loadedTimesheetsViewRef.current === activeView &&
    (activeView !== 'timesheets/tracker' || loadedTrackerUserIdRef.current === viewingUserId);

  // Old settings links use the user's first accessible page as their background.
  useEffect(() => {
    if (currentUser && !isRouteAccessible && activeView !== '404') {
      const destination =
        parseViewHash(window.location.hash).path === LEGACY_SETTINGS_HASH
          ? getDefaultViewForPermissions(currentUser.permissions, VALID_VIEWS)
          : '404';
      React.startTransition(() => setActiveView(destination));
    }
  }, [currentUser, isRouteAccessible, activeView, setActiveView, VALID_VIEWS]);

  // Sync hash with activeView
  useEffect(() => {
    if (isLoading) return;
    if (activeView === 'docs/api') {
      if (window.location.pathname !== '/docs/api') {
        window.history.replaceState(null, '', '/docs/api');
      }
      return;
    }
    const nextHash = currentUser ? `#/${activeView}` : '#/login';
    if (window.location.hash !== nextHash) {
      // A quick-view deep link arrives as `#/<view>?filterId=...`; once the view
      // and filter are seeded into state we strip the query from the address bar.
      // When only the query differs from the target view, REPLACE the history
      // entry (no `hashchange` fires, so no programmatic-write to register) rather
      // than pushing — otherwise Back would return to the query-bearing hash, which
      // the live resolver below would treat as an unknown view and route to 404.
      const targetPath = currentUser ? activeView : 'login';
      const currentPath = parseViewHash(window.location.hash).path;
      if (currentPath === LEGACY_SETTINGS_HASH && currentUser && !isRouteAccessible) return;
      if (currentPath === targetPath || currentPath === LEGACY_SETTINGS_HASH) {
        window.history.replaceState(null, '', nextHash);
      } else {
        programmaticHashTracker.registerWrite();
        window.location.hash = nextHash.slice(1);
      }
    }
  }, [activeView, currentUser, isLoading, isRouteAccessible, programmaticHashTracker]);

  // Filter-id cleanup now happens inside `setActiveView` itself - any caller
  // (navigation handlers, hash-change listener, Layout menu) goes through that
  // wrapper, so the four *FilterId values can never outlive a view change.

  // Sync state with hash (for back/forward buttons). Listener is mounted once
  // and reads latest values via refs — resubscribing on every navigation would
  // drop hashchange events that fire between removeEventListener and the next
  // addEventListener call during rapid back/forward clicking.
  const handleHashChange = useEffectEvent(() => {
    if (programmaticHashTracker.consumeIfPending()) return;
    // Strip any deep-link query (`?filterId=...`) before resolving, so a
    // back/forward to a quick-view hash maps to its view instead of a 404.
    const rawHash = parseViewHash(window.location.hash).path;
    if (rawHash === LEGACY_SETTINGS_HASH) {
      setUserSettingsTab('profile');
      const background = currentUserRef.current ? activeViewRef.current : 'login';
      window.history.replaceState(null, '', `#/${background}`);
      return;
    }
    setUserSettingsTab(null);
    const outcome = resolveHashChange({
      rawHash,
      activeView: activeViewRef.current,
      validViews: VALID_VIEWS,
      hasUser: !!currentUserRef.current,
    });
    if (outcome.kind === 'noop') return;
    if (outcome.kind === 'rewrite-hash') {
      // Apply the resolved view in this same call: the follow-up hashchange
      // fired by the rewrite below will be short-circuited by the guard
      // above, so we cannot rely on it to set the view.
      programmaticHashTracker.registerWrite();
      window.location.hash = outcome.newHash.slice(1);
    }
    setActiveView(outcome.view);
  });

  useEffect(() => {
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Only the server sees all same-name siblings when resolving legacy snapshots.
  const reconcileLegacyEntries = useCallback(() => {
    if (entriesRef.current.some((entry) => !entry.taskId)) invalidateModules(['timesheets']);
  }, [entriesRef, invalidateModules]);

  const generateRecurringEntries = useCallback(
    async (taskId?: string) => {
      if (!currentUser) return;

      const today = new Date();
      const fromDate = getLocalDateString(today);
      const future = new Date(today);
      future.setDate(today.getDate() + 14);
      const toDate = getLocalDateString(future);

      try {
        const result = await api.entries.generateRecurring({ fromDate, toDate, taskId });
        if (taskId) reconcileLegacyEntries();
        if (taskId || result.generated.length > 0) {
          setEntries((prev) => {
            const retained = taskId
              ? prev.filter((e) => !e.isPlaceholder || e.taskId !== taskId)
              : prev;
            return [...result.generated, ...retained].sort((a, b) => b.createdAt - a.createdAt);
          });
        }
      } catch (err) {
        console.error('Failed to generate recurring entries:', err);
        return false;
      }
    },
    [currentUser, setEntries, reconcileLegacyEntries],
  );

  useEffect(() => {
    if (!currentUser) return;
    if (!isRouteAccessible) return;
    const module = getModuleFromView(activeView);
    if (!module) return;
    if (isModuleLoaded(module) && (module !== 'timesheets' || isTimesheetViewLoadCurrent)) {
      return;
    }
    const loadToken = ++moduleLoadTokenRef.current;
    const isCurrentModuleLoad = () =>
      moduleLoadTokenRef.current === loadToken && activeLoadModuleRef.current === module;
    const cancelModuleLoad = () => {
      if (moduleLoadTokenRef.current === loadToken && activeLoadModuleRef.current !== module) {
        moduleLoadTokenRef.current += 1;
      }
    };

    // Clear module-scoped arrays the incoming module isn't going to refresh,
    // so leftover data from a previously-visited module doesn't leak into the
    // new UI before the module's own datasets load.
    const staleKeys = getStaleModuleScopedKeys(module);
    if (staleKeys.includes('entries')) {
      entriesStreamTokenRef.current++;
    }
    dispatchModuleState({ type: 'clear-keys', keys: staleKeys });

    // Drop the previously-visited modules from the loaded set so that revisiting
    // them refetches instead of showing the empty arrays we just cleared.
    invalidateModules(getStaleModulesAfterNavigation(module));

    const loadGeneralSettings = () => loadGeneralSettingsOnce(isCurrentModuleLoad);

    const loadPublicSsoProviders = async () => {
      if (hasLoadedSsoProvidersRef.current) return;
      const providers = await api.auth.listProviders();
      if (isCurrentModuleLoad()) {
        setSsoProviders(providers);
        hasLoadedSsoProvidersRef.current = true;
      }
    };

    const loadEmailConfig = async () => {
      if (hasLoadedEmailConfigRef.current) return;
      const email = await api.email.getConfig();
      if (isCurrentModuleLoad()) {
        setEmailConfig(email);
        hasLoadedEmailConfigRef.current = true;
      }
    };

    const loadRoles = async () => {
      if (hasLoadedRolesRef.current) return;
      const rolesData = await api.roles.list();
      if (isCurrentModuleLoad()) {
        setRoles(rolesData);
        hasLoadedRolesRef.current = true;
      }
    };

    const loadOptionalDataset = async (
      moduleName: string,
      dataset: string,
      load: () => Promise<void>,
      failures: string[],
    ) => {
      if (!isCurrentModuleLoad()) return;
      try {
        await load();
      } catch (err) {
        if (!isCurrentModuleLoad()) return;
        failures.push(dataset);
        console.error(
          `Failed to load ${moduleName} dataset "${dataset}": ${getErrorMessage(err)}`,
          err,
        );
      }
    };

    const loadModuleData = async () => {
      let failedDatasets: string[] = [];

      try {
        if (!isCurrentModuleLoad()) return;
        const permissions = currentUser.permissions || [];
        const canViewTimesheets = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('timesheets.tracker', 'view'),
          buildPermission('timesheets.ril', 'view'),
          buildPermission('timesheets.recurring', 'view'),
        ]);
        const canViewHr = hasAnyPermission(permissions, [
          buildPermission('hr.internal', 'view'),
          buildPermission('hr.external', 'view'),
          ...equivalentPermissionsFor('hr.work_units', 'view'),
        ]);
        const canViewConfiguration = hasAnyPermission(permissions, [
          buildPermission('administration.user_management', 'view'),
          buildPermission('administration.user_management_all', 'view'),
          buildPermission('administration.user_management', 'update'),
          buildPermission('administration.roles', 'view'),
          buildPermission('administration.authentication', 'view'),
          buildPermission('administration.general', 'view'),
          buildPermission('administration.email', 'view'),
        ]);
        const canViewCrm = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('crm.clients', 'view'),
          ...equivalentPermissionsFor('crm.suppliers', 'view'),
        ]);
        const canViewSales = hasAnyPermission(permissions, [
          buildPermission('sales.client_quotes', 'view'),
          buildPermission('sales.client_offers', 'view'),
          buildPermission('sales.supplier_quotes', 'view'),
        ]);
        const canViewCatalog = hasPermission(
          permissions,
          buildPermission('catalog.internal_listing', 'view'),
        );
        const canViewAccounting = hasAnyPermission(permissions, [
          buildPermission('accounting.clients_orders', 'view'),
          buildPermission('accounting.clients_invoices', 'view'),
          buildPermission('accounting.supplier_orders', 'view'),
          buildPermission('accounting.supplier_invoices', 'view'),
        ]);
        const canViewProjects = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('projects.tasks', 'view'),
          buildPermission('projects.resales', 'view'),
        ]);
        const canViewSuppliersModule = hasPermission(
          permissions,
          buildPermission('sales.supplier_quotes', 'view'),
        );
        const canListEntries = hasViewAccess(permissions, 'timesheets/tracker');
        const canListClients = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('crm.clients', 'view'),
          ...equivalentPermissionsFor('timesheets.tracker', 'view'),
          buildPermission('timesheets.recurring', 'view'),
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('projects.tasks', 'view'),
          buildPermission('projects.resales', 'view'),
          buildPermission('sales.client_quotes', 'view'),
          buildPermission('sales.client_offers', 'view'),
          // Supplier quotes carry an optional Cliente link (#759), so this view needs the client
          // list too. The backend /clients list route already authorizes this permission.
          buildPermission('sales.supplier_quotes', 'view'),
          buildPermission('accounting.clients_orders', 'view'),
          buildPermission('accounting.clients_invoices', 'view'),
          buildPermission('catalog.internal_listing', 'view'),
        ]);
        const canListProjects = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('projects.tasks', 'view'),
          buildPermission('projects.resales', 'view'),
          ...equivalentPermissionsFor('timesheets.tracker', 'view'),
          buildPermission('timesheets.ril', 'view'),
          buildPermission('timesheets.recurring', 'view'),
        ]);
        const canListTasks = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('projects.tasks', 'view'),
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('timesheets.tracker', 'view'),
          buildPermission('timesheets.recurring', 'view'),
        ]);
        const canListUsers = hasAnyPermission(permissions, [
          buildPermission('administration.user_management', 'view'),
          buildPermission('administration.user_management_all', 'view'),
          buildPermission('administration.user_management', 'update'),
          buildPermission('hr.internal', 'view'),
          buildPermission('hr.external', 'view'),
          ...equivalentPermissionsFor('timesheets.tracker', 'view'),
          buildPermission('timesheets.ril', 'view'),
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('projects.tasks', 'view'),
          buildPermission('projects.resales', 'view'),
          ...equivalentPermissionsFor('hr.work_units', 'view'),
        ]);
        const canListQuotes = hasPermission(
          permissions,
          buildPermission('sales.client_quotes', 'view'),
        );
        const canListClientOffers = hasPermission(
          permissions,
          buildPermission('sales.client_offers', 'view'),
        );
        const canListProducts = hasAnyPermission(permissions, [
          buildPermission('catalog.internal_listing', 'view'),
          buildPermission('sales.supplier_quotes', 'view'),
          buildPermission('sales.client_offers', 'view'),
          buildPermission('accounting.supplier_orders', 'view'),
          buildPermission('accounting.supplier_invoices', 'view'),
        ]);
        const canListSuppliers = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('crm.suppliers', 'view'),
          buildPermission('sales.supplier_quotes', 'view'),
          buildPermission('accounting.supplier_orders', 'view'),
          buildPermission('accounting.supplier_invoices', 'view'),
        ]);
        const canListSupplierQuotes = hasPermission(
          permissions,
          buildPermission('sales.supplier_quotes', 'view'),
        );
        const canListOrders = hasPermission(
          permissions,
          buildPermission('accounting.clients_orders', 'view'),
        );
        const canListProjectOrderOptions = hasAnyPermission(permissions, [
          ...equivalentPermissionsFor('projects.manage', 'view'),
          ...equivalentPermissionsFor('projects.manage', 'create'),
          ...equivalentPermissionsFor('projects.manage', 'update'),
        ]);
        const canListInvoices = hasPermission(
          permissions,
          buildPermission('accounting.clients_invoices', 'view'),
        );
        const canListSupplierOrders = hasPermission(
          permissions,
          buildPermission('accounting.supplier_orders', 'view'),
        );
        const canListSupplierInvoices = hasPermission(
          permissions,
          buildPermission('accounting.supplier_invoices', 'view'),
        );
        const canListWorkUnits = hasViewAccess(permissions, 'hr/work-units');
        const canListResponsibleUsers = hasAnyPermission(permissions, [
          buildPermission('administration.user_management_all', 'view'),
          buildPermission('administration.user_management', 'update'),
          buildPermission('hr.external', 'create'),
          buildPermission('hr.internal', 'update'),
          buildPermission('hr.external', 'update'),
        ]);
        const canManageEmployeeAssignments = hasPermission(
          permissions,
          buildPermission('hr.employee_assignments', 'update'),
        );
        const canViewUserManagement = hasAnyPermission(permissions, [
          buildPermission('administration.user_management', 'view'),
          buildPermission('administration.user_management', 'update'),
          buildPermission('administration.user_management', 'create'),
          buildPermission('administration.user_management_all', 'view'),
        ]);
        const canViewRoles = hasPermission(
          permissions,
          buildPermission('administration.roles', 'view'),
        );
        const canViewAuthentication = hasPermission(
          permissions,
          buildPermission('administration.authentication', 'view'),
        );
        const canViewEmail = hasPermission(
          permissions,
          buildPermission('administration.email', 'view'),
        );
        const canViewCrmClients = hasViewAccess(permissions, 'crm/clients');
        const canViewCrmSuppliers = hasViewAccess(permissions, 'crm/suppliers');
        const canViewCatalogInternal = hasPermission(
          permissions,
          buildPermission('catalog.internal_listing', 'view'),
        );
        const canListResales = hasPermission(
          permissions,
          buildPermission('projects.resales', 'view'),
        );

        switch (module) {
          case 'timesheets': {
            if (!canViewTimesheets) return;
            const requirements = getTimesheetLoadRequirements(activeView);
            // A delegated-user switch has its own catalog request below this effect.
            // Reuse the already-loaded shared catalogs and refresh them only when
            // returning to self or entering the tracker from another view/module.
            const shouldReuseTrackerCatalogDatasets =
              activeView === 'timesheets/tracker' &&
              loadedTimesheetsViewRef.current === activeView &&
              viewingUserId !== currentUser.id;
            const shouldGenerateTrackerRecurrences =
              activeView === 'timesheets/tracker' && !shouldReuseTrackerCatalogDatasets;
            // Only rows that existed when this selected-user load began are part of
            // its authoritative snapshot. Writes that complete while the request is
            // in flight are intentionally absent from this set and must survive merge.
            const baselineEntryIds = new Set<string>();
            if (requirements.entries) {
              for (const entry of entriesRef.current) {
                if (entry.userId === viewingUserId) baselineEntryIds.add(entry.id);
              }
            }
            const streamRemainingEntries = async (cursor: string | null, token: number) => {
              const isCancelled = () =>
                !isCurrentModuleLoad() || entriesStreamTokenRef.current !== token;
              while (cursor) {
                const pageCursor = cursor;
                let result: Awaited<ReturnType<typeof api.entries.listPage>> | null;
                try {
                  result = await retryTransient(
                    () =>
                      api.entries.listPage({
                        userId: viewingUserId,
                        cursor: pageCursor,
                        limit: 500,
                      }),
                    { isCancelled },
                  );
                } catch (err) {
                  if (isCancelled()) return;
                  console.error('Failed to stream remaining entries:', err);
                  appendFailure(module, 'additional entries');
                  toastError(
                    'Some time entries could not be loaded. Displayed data may be incomplete.',
                  );
                  return;
                }
                if (result === null) return;
                // Bind to a const so TS narrowing survives into the setState closure.
                const page = result;
                setEntries((prev) =>
                  mergeTrackerEntryPage(prev, page.entries, {
                    userId: viewingUserId,
                    baselineEntryIds,
                    inputCursor: pageCursor,
                    nextCursor: page.nextCursor,
                  }),
                );
                cursor = page.nextCursor;
              }
            };
            // RIL owns its entry fetch, so it skips the tracker entries dataset below. Start
            // recurring materialization alongside the remaining preload, then await it before
            // RilView mounts and requests the selected month.
            const rilRecurringGeneration =
              activeView === 'timesheets/ril' &&
              hasPermission(permissions, buildPermission('timesheets.recurring', 'create'))
                ? generateRecurringEntries()
                : null;
            failedDatasets = await loadDatasets(
              module,
              [
                {
                  dataset: 'entries',
                  enabled: requirements.entries && canListEntries,
                  load: () => api.entries.listPage({ userId: viewingUserId, limit: 500 }),
                  apply: (page) => {
                    const token = ++entriesStreamTokenRef.current;
                    setEntries((prev) =>
                      mergeTrackerEntryPage(prev, page.entries, {
                        userId: viewingUserId,
                        baselineEntryIds,
                        inputCursor: null,
                        nextCursor: page.nextCursor,
                      }),
                    );
                    if (shouldGenerateTrackerRecurrences) void generateRecurringEntries();
                    if (page.nextCursor) void streamRemainingEntries(page.nextCursor, token);
                  },
                },
                listRequest(
                  'clients',
                  requirements.clients && !shouldReuseTrackerCatalogDatasets && canListClients,
                  () => api.clients.list(),
                  setClients,
                ),
                listRequest(
                  'projects',
                  requirements.projects && !shouldReuseTrackerCatalogDatasets && canListProjects,
                  () => api.projects.list(),
                  setProjects,
                ),
                listRequest(
                  'tasks',
                  requirements.tasks && !shouldReuseTrackerCatalogDatasets && canListTasks,
                  () => api.tasks.list(),
                  setProjectTasks,
                ),
                listRequest(
                  'users',
                  requirements.users && !shouldReuseTrackerCatalogDatasets && canListUsers,
                  () => api.users.list(),
                  setUsers,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            if (rilRecurringGeneration) await rilRecurringGeneration;
            // Recurring generation fetches from the server independently of
            // local entries, so still run it when the initial entries fetch fails.
            if (shouldGenerateTrackerRecurrences && failedDatasets.includes('entries')) {
              void generateRecurringEntries();
            }
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'hr': {
            if (!canViewHr) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest('users', canListUsers, () => api.users.list(), setUsers),
                listRequest(
                  'responsible users',
                  canListResponsibleUsers,
                  () => api.users.getResponsibleOptions(),
                  setResponsibleUserOptions,
                ),
                listRequest(
                  'competence centers',
                  canListWorkUnits,
                  () => api.workUnits.list(),
                  setWorkUnits,
                ),
                listRequest(
                  'clients',
                  canManageEmployeeAssignments && canListClients,
                  () => api.clients.list(),
                  setClients,
                ),
                listRequest(
                  'projects',
                  canManageEmployeeAssignments && canListProjects,
                  () => api.projects.list(),
                  setProjects,
                ),
                listRequest(
                  'tasks',
                  canManageEmployeeAssignments && canListTasks,
                  () => api.tasks.list(),
                  setProjectTasks,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'administration': {
            if (!canViewConfiguration) return;
            const shouldLoadUsers = canViewUserManagement;
            const shouldLoadRoles = canViewRoles || canViewUserManagement;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest(
                  'users',
                  shouldLoadUsers && canListUsers,
                  () => api.users.list(),
                  setUsers,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );

            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            if (shouldLoadRoles) {
              await loadOptionalDataset(module, 'roles', loadRoles, failedDatasets);
            }
            if (canViewAuthentication || canViewUserManagement) {
              await loadOptionalDataset(
                module,
                'authentication',
                loadPublicSsoProviders,
                failedDatasets,
              );
            }
            if (canViewEmail) {
              await loadOptionalDataset(module, 'email settings', loadEmailConfig, failedDatasets);
            }
            break;
          }
          case 'crm': {
            if (!canViewCrm) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest(
                  'clients',
                  canViewCrmClients && canListClients,
                  () => api.clients.list(),
                  setClients,
                ),
                listRequest(
                  'suppliers',
                  canViewCrmSuppliers && canListSuppliers,
                  () => api.suppliers.list(),
                  setSuppliers,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'sales': {
            if (!canViewSales) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest('quotes', canListQuotes, () => api.quotes.list(), setQuotes),
                listRequest(
                  'quote communication channels',
                  canListQuotes || canListSupplierQuotes,
                  () => api.quoteCommunicationChannels.list(),
                  setQuoteCommunicationChannels,
                ),
                listRequest(
                  'client offers',
                  canListClientOffers,
                  () => api.clientOffers.list(),
                  setClientOffers,
                ),
                listRequest(
                  'supplier quotes',
                  canListSupplierQuotes,
                  () => api.supplierQuotes.list(),
                  setSupplierQuotes,
                ),
                listRequest('clients', canListClients, () => api.clients.list(), setClients),
                listRequest(
                  'suppliers',
                  canListSuppliers,
                  () => api.suppliers.list(),
                  setSuppliers,
                ),
                listRequest('products', canListProducts, () => api.products.list(), setProducts),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'accounting': {
            if (!canViewAccounting) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest(
                  'client orders',
                  canListOrders,
                  () => api.clientsOrders.list(),
                  setClientsOrders,
                ),
                listRequest('invoices', canListInvoices, () => api.invoices.list(), setInvoices),
                listRequest(
                  'supplier orders',
                  canListSupplierOrders,
                  () => api.supplierOrders.list(),
                  setSupplierOrders,
                ),
                listRequest(
                  'supplier invoices',
                  canListSupplierInvoices,
                  () => api.supplierInvoices.list(),
                  setSupplierInvoices,
                ),
                listRequest('clients', canListClients, () => api.clients.list(), setClients),
                listRequest(
                  'suppliers',
                  canListSuppliers,
                  () => api.suppliers.list(),
                  setSuppliers,
                ),
                listRequest('products', canListProducts, () => api.products.list(), setProducts),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'catalog': {
            if (!canViewCatalog) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest(
                  'products',
                  canListProducts && canViewCatalogInternal,
                  () => api.products.list(),
                  setProducts,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'projects': {
            if (!canViewProjects) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest('projects', canListProjects, () => api.projects.list(), setProjects),
                listRequest('tasks', canListTasks, () => api.tasks.list(), setProjectTasks),
                listRequest('resales', canListResales, () => api.resales.list(), setResales),
                listRequest(
                  'resale categories',
                  canListResales,
                  () => api.resales.listCategories(),
                  setResaleCategories,
                ),
                listRequest(
                  'resale order options',
                  canListResales,
                  () => api.resales.listOrderOptions(),
                  setResaleOrderOptions,
                ),
                listRequest('clients', canListClients, () => api.clients.list(), setClients),
                listRequest('users', canListUsers, () => api.users.list(), setUsers),
                listRequest(
                  'competence centers',
                  canListWorkUnits,
                  () => api.workUnits.list(),
                  setWorkUnits,
                ),
                listRequest(
                  'client orders',
                  canListProjectOrderOptions,
                  () => api.projects.listOrderOptions(),
                  setClientsOrders,
                ),
                listRequest(
                  'client offers',
                  canListClientOffers,
                  () => api.clientOffers.list(),
                  setClientOffers,
                ),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            break;
          }
          case 'suppliers': {
            if (!canViewSuppliersModule) return;
            failedDatasets = await loadDatasets(
              module,
              [
                listRequest(
                  'suppliers',
                  canListSuppliers,
                  () => api.suppliers.list(),
                  setSuppliers,
                ),
                listRequest(
                  'supplier quotes',
                  canListSupplierQuotes,
                  () => api.supplierQuotes.list(),
                  setSupplierQuotes,
                ),
                listRequest('products', canListProducts, () => api.products.list(), setProducts),
              ],
              { shouldApply: isCurrentModuleLoad },
            );
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
          case 'inventory':
          case 'reports': {
            // Reports pages fetch their own data as needed, but they still depend on global settings
            // (e.g. AI Reporting enablement).
            await loadOptionalDataset(
              module,
              'general settings',
              loadGeneralSettings,
              failedDatasets,
            );
            break;
          }
        }
      } catch (err) {
        if (!isCurrentModuleLoad()) return;
        console.error('Failed to load module data:', err);
        failedDatasets.push('module data');
      } finally {
        if (isCurrentModuleLoad()) {
          const uniqueFailures = Array.from(new Set(failedDatasets));
          recordFailures(module, uniqueFailures);
          if (module === 'timesheets') {
            loadedTimesheetsViewRef.current = activeView;
            loadedTrackerUserIdRef.current = null;
            if (activeView === 'timesheets/tracker') {
              loadedTrackerUserIdRef.current = viewingUserId;
            }
          }
          markModuleLoaded(module);
        }
      }
    };

    void loadModuleData();
    return cancelModuleLoad;
  }, [
    activeView,
    activeLoadModuleRef,
    currentUser,
    isRouteAccessible,
    isModuleLoaded,
    loadDatasets,
    markModuleLoaded,
    invalidateModules,
    recordFailures,
    appendFailure,
    generateRecurringEntries,
    setEntries,
    setClients,
    setProjects,
    setProjectTasks,
    setUsers,
    setWorkUnits,
    setSuppliers,
    setQuotes,
    setQuoteCommunicationChannels,
    setClientOffers,
    setSupplierQuotes,
    setProducts,
    setClientsOrders,
    setInvoices,
    setSupplierOrders,
    setSupplierInvoices,
    setResales,
    setResaleCategories,
    setResaleOrderOptions,
    loadGeneralSettingsOnce,
    setSsoProviders,
    setEmailConfig,
    setRoles,
    setResponsibleUserOptions,
    entriesRef,
    isTimesheetViewLoadCurrent,
    viewingUserId,
  ]);

  // Load target user catalogs when the timesheet user switcher changes.
  useEffect(() => {
    if (!currentUser || !viewingUserId) return;
    if (activeView !== 'timesheets/tracker') return;

    let isCancelled = false;

    const loadCatalogs = async () => {
      if (viewingUserId === currentUser.id) {
        setViewingUserCatalogState({
          userId: viewingUserId,
          catalogs: null,
          isLoading: false,
        });
        return;
      }

      try {
        const canViewCatalogs = hasAnyPermission(currentUser.permissions, [
          buildPermission('hr.employee_assignments', 'update'),
          buildPermission('timesheets.tracker', 'view'),
          buildPermission('timesheets.tracker_all', 'view'),
        ]);

        setViewingUserCatalogState({
          userId: viewingUserId,
          catalogs: null,
          isLoading: true,
        });

        if (!canViewCatalogs) {
          if (!isCancelled) {
            setViewingUserCatalogState({
              userId: viewingUserId,
              catalogs: null,
              isLoading: false,
            });
          }
          return;
        }

        const catalogs = await api.users.getTrackerCatalogs(viewingUserId);
        if (!isCancelled) {
          setViewingUserCatalogState({
            userId: viewingUserId,
            catalogs,
            isLoading: false,
          });
        }
      } catch (err) {
        console.error('Failed to load user tracker catalogs:', err);
        if (!isCancelled) {
          setViewingUserCatalogState({
            userId: viewingUserId,
            catalogs: null,
            isLoading: false,
          });
        }
      }
    };

    loadCatalogs();

    return () => {
      isCancelled = true;
    };
  }, [activeView, currentUser, viewingUserId, setViewingUserCatalogState]);

  // Update viewingUserId when currentUser changes
  useEffect(() => {
    if (currentUser) {
      React.startTransition(() => setViewingUserId(currentUser.id));
    }
  }, [currentUser, setViewingUserId]);

  const readAllIntent = useRef<{ key: string; busy: boolean; started: number } | null>(null);
  const inboxRevision = useRef(0);
  // Profile refreshes for the same account must preserve an uncertain intent.
  useEffect(() => {
    readAllIntent.current = null;
    inboxRevision.current++;
  }, [currentUser?.id]);

  // Load notifications for permitted users
  useEffect(() => {
    if (
      !currentUser ||
      !hasPermission(currentUser.permissions, buildPermission('notifications', 'view'))
    ) {
      setNotificationsState({ items: [], unreadCount: 0 });
      return;
    }

    let isCancelled = false;

    const loadNotifications = async () => {
      const revision = ++inboxRevision.current;
      try {
        const data = await api.notifications.list();
        if (isCancelled || revision !== inboxRevision.current) return;
        setNotificationsState({ items: data.notifications, unreadCount: data.unreadCount });
      } catch (err) {
        if (isCancelled) return;
        console.error('Failed to load notifications:', err);
      }
    };

    // Load immediately and then poll every 60 seconds
    loadNotifications();
    const interval = setInterval(loadNotifications, 60000);
    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [currentUser, setNotificationsState]);

  // Notification handlers
  const handleMarkNotificationAsRead = useCallback(
    async (id: string) => {
      try {
        await api.notifications.markAsRead(id);
        inboxRevision.current++;
        setNotificationsState((prev) => {
          const target = prev.items.find((n) => n.id === id);
          const wasUnread = !!target && !target.isRead;
          return {
            items: prev.items.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
            unreadCount: wasUnread ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
          };
        });
      } catch (err) {
        console.error('Failed to mark notification as read:', err);
      }
    },
    [setNotificationsState],
  );

  const handleMarkAllNotificationsAsRead = useCallback(async () => {
    const previous = readAllIntent.current;
    if (previous?.busy) return;
    const intent = previous ?? { key: createBrowserUuid(), busy: false, started: Date.now() };
    readAllIntent.current = intent;
    intent.busy = true;
    try {
      if (Date.now() - intent.started < 24 * 60 * 60 * 1000) {
        await api.notifications.markAllAsRead(intent.key);
      }
      if (readAllIntent.current !== intent) return;
      // A replay acknowledges the original set. Later deliveries may still be unread.
      const revision = ++inboxRevision.current;
      const data = await api.notifications.list();
      if (revision === inboxRevision.current) {
        setNotificationsState({ items: data.notifications, unreadCount: data.unreadCount });
      }
      if (readAllIntent.current === intent) readAllIntent.current = null;
    } catch (err) {
      if (
        readAllIntent.current === intent &&
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408 &&
        err.status !== 429
      )
        readAllIntent.current = null;
      console.error('Failed to mark all notifications as read:', err);
    } finally {
      intent.busy = false;
    }
  }, [setNotificationsState]);

  const handleDeleteNotification = useCallback(
    async (id: string) => {
      try {
        await api.notifications.delete(id);
        inboxRevision.current++;
        setNotificationsState((prev) => {
          const target = prev.items.find((n) => n.id === id);
          const wasUnread = !!target && !target.isRead;
          return {
            items: prev.items.filter((n) => n.id !== id),
            unreadCount: wasUnread ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
          };
        });
      } catch (err) {
        console.error('Failed to delete notification:', err);
      }
    },
    [setNotificationsState],
  );

  // `users` comes from GET /api/users, which is already scoped server-side to
  // what the caller is allowed to see (self, managed work-unit members,
  // visible internal/external employees, or all users for admins). The server
  // also re-validates every downstream action (view/create/update/delete of
  // entries, assignments, tracker catalogs), so we trust the scoped list here
  // rather than re-filtering by `currentUser.permissions` — a client-side
  // filter cannot tell which users the caller manages and would regress
  // managers who don't have `_all` permissions. Fall back to [currentUser]
  // when /api/users wasn't loaded.
  const availableUsers = useMemo(() => {
    if (!currentUser) return [];
    if (users.length > 0) return users;
    return [currentUser];
  }, [users, currentUser]);

  const trackerCatalogs = useMemo(
    () =>
      filterTrackerCatalogs({
        clients,
        projects,
        projectTasks,
        currentUserId: currentUser?.id ?? '',
        viewingUserId,
        catalogState: viewingUserCatalogState,
      }),
    [clients, projects, projectTasks, currentUser, viewingUserId, viewingUserCatalogState],
  );

  useLayoutEffect(
    () => () => {
      taskUpdateQueueState.generation++;
      taskUpdateQueueState.queuedTaskUpdates.clear();
      taskUpdateQueueState.latestTaskUpdateSeqByField.clear();
      taskUpdateQueueState.pending.clear();
      taskUpdateQueueState.confirmed.clear();
      taskUpdateQueueState.queuedSignatures.clear();
    },
    [taskUpdateQueueState, currentUser?.id, currentUser?.role],
  );
  const taskHandlers = useMemo(
    () =>
      makeTaskHandlers({
        projectTasks,
        setProjectTasks,
        setEntries,
        generateRecurringEntries,
        reconcileLegacyEntries,
        taskUpdateQueueState,
      }),
    [
      projectTasks,
      setProjectTasks,
      setEntries,
      generateRecurringEntries,
      reconcileLegacyEntries,
      taskUpdateQueueState,
    ],
  );

  const handleAddEntry = entryHandlers.add;
  const handleAddBulkEntries = entryHandlers.addBulk;
  const handleDeleteEntry = entryHandlers.delete;
  const handleUpdateEntry = entryHandlers.update;

  const handleTaskAssignmentsSaved = taskHandlers.refreshAssignments;
  const handleUpdateTask = taskHandlers.update;
  const handleMakeRecurring = taskHandlers.makeRecurring;
  const handleRecurringAction = taskHandlers.recurringAction;
  const handleDeleteProjectTask = useCallback(
    async (id: string, deleteVersion: string | undefined, key: string) => {
      if (!deleteVersion) {
        toastError(tApp('projects:tasks.conflict'));
        return false;
      }
      const actor = taskUpdateQueueState.generation;
      try {
        await api.tasks.delete(id, deleteVersion, key);
        if (actor !== taskUpdateQueueState.generation) return false;
        taskUpdateQueueState.confirmed.delete(id);
        taskUpdateQueueState.pending.delete(id);
        setProjectTasks((prev) => prev.filter((task) => task.id !== id));
        setEntries((prev) =>
          prev.map((entry) => (entry.taskId === id ? { ...entry, taskId: null } : entry)),
        );
        return true;
      } catch (err) {
        if (actor === taskUpdateQueueState.generation)
          toastError(
            err instanceof ApiError && err.status === 409
              ? tApp('projects:tasks.conflict')
              : 'Failed to delete task',
          );
        return false;
      }
    },
    [setProjectTasks, setEntries, tApp, taskUpdateQueueState],
  );

  const addClient = clientHandlers.add;
  const addClientsBulk = clientHandlers.addBulk;
  const handleUpdateClient = clientHandlers.update;
  const handleDeleteClient = clientHandlers.delete;
  const handleCreateClientProfileOption = clientHandlers.createProfileOption;
  const handleUpdateClientProfileOption = clientHandlers.updateProfileOption;
  const handleDeleteClientProfileOption = clientHandlers.deleteProfileOption;

  const addProduct = productHandlers.add;
  const handleUpdateProduct = productHandlers.update;
  const handleDeleteProduct = productHandlers.delete;
  const handleCreateInternalCategory = productHandlers.createInternalCategory;
  const handleUpdateInternalCategory = productHandlers.updateInternalCategory;
  const handleDeleteInternalCategory = productHandlers.deleteInternalCategory;
  const handleCreateInternalSubcategory = productHandlers.createInternalSubcategory;
  const handleRenameInternalSubcategory = productHandlers.renameInternalSubcategory;
  const handleDeleteInternalSubcategory = productHandlers.deleteInternalSubcategory;
  const handleCreateProductType = productHandlers.createProductType;
  const handleUpdateProductType = productHandlers.updateProductType;
  const handleDeleteProductType = productHandlers.deleteProductType;

  const refreshQuoteCommunicationChannels = useCallback(async () => {
    const channels = await api.quoteCommunicationChannels.list();
    setQuoteCommunicationChannels(channels);
    return channels;
  }, [setQuoteCommunicationChannels]);

  const handleCreateQuoteCommunicationChannel = useCallback(
    async (data: { name: string; icon: QuoteCommunicationChannelIcon }) => {
      await api.quoteCommunicationChannels.create(data);
      await refreshQuoteCommunicationChannels();
    },
    [refreshQuoteCommunicationChannels],
  );

  const handleUpdateQuoteCommunicationChannel = useCallback(
    async (id: string, updates: { name: string; icon: QuoteCommunicationChannelIcon }) => {
      await api.quoteCommunicationChannels.update(id, updates);
      await refreshQuoteCommunicationChannels();
    },
    [refreshQuoteCommunicationChannels],
  );

  const handleDeleteQuoteCommunicationChannel = useCallback(
    async (id: string) => {
      await api.quoteCommunicationChannels.delete(id);
      await refreshQuoteCommunicationChannels();
    },
    [refreshQuoteCommunicationChannels],
  );
  const canManageQuoteCommunicationChannels =
    currentUser?.permissions?.includes('sales.client_quotes.channels') &&
    hasAnyPermission(currentUser?.permissions || [], [
      'sales.client_quotes.create',
      'sales.client_quotes.update',
      'sales.client_quotes.delete',
      'sales.supplier_quotes.create',
      'sales.supplier_quotes.update',
      'sales.supplier_quotes.delete',
    ]);

  const addQuote = quoteHandlers.addQuote;
  const handleUpdateQuote = quoteHandlers.updateQuote;
  const handleDeleteQuote = quoteHandlers.deleteQuote;
  const handleUpdateClientOffer = quoteHandlers.updateClientOffer;
  const handleRevertClientOfferToDraft = quoteHandlers.revertClientOfferToDraft;
  const handleDeleteClientOffer = quoteHandlers.deleteClientOffer;
  const handleCreateClientOfferFromLegacyQuote = quoteHandlers.createClientOfferFromLegacyQuote;
  const handlePromoteQuoteCandidate = quoteHandlers.promoteQuoteCandidate;
  const handleRollbackQuotePromotion = quoteHandlers.rollbackQuotePromotion;
  const handleUpdateClientsOrder = quoteHandlers.updateClientsOrder;
  const handleDeleteClientsOrder = quoteHandlers.deleteClientsOrder;
  const handleCreateClientsOrderFromOffer = quoteHandlers.createClientsOrderFromOffer;

  const addInvoice = invoiceHandlers.add;
  const handleUpdateInvoice = invoiceHandlers.update;
  const handleDeleteInvoice = invoiceHandlers.delete;

  const addSupplier = supplierHandlers.add;
  const addSuppliersBulk = supplierHandlers.addBulk;
  const handleUpdateSupplier = supplierHandlers.update;
  const handleDeleteSupplier = supplierHandlers.delete;

  const addSupplierQuote = supplierQuoteHandlers.addSupplierQuote;
  const handleUpdateSupplierQuote = supplierQuoteHandlers.updateSupplierQuote;
  const handleDeleteSupplierQuote = supplierQuoteHandlers.deleteSupplierQuote;
  const handleUpdateSupplierOrder = supplierQuoteHandlers.updateSupplierOrder;
  const handleDeleteSupplierOrder = supplierQuoteHandlers.deleteSupplierOrder;
  const handleCreateSupplierOrderFromQuote = supplierQuoteHandlers.createSupplierOrderFromQuote;
  const refreshSupplierOrderFlow = supplierQuoteHandlers.refreshSupplierOrderFlow;

  const handleUpdateSupplierInvoice = supplierInvoiceHandlers.update;
  const handleDeleteSupplierInvoice = supplierInvoiceHandlers.delete;
  const handleCreateSupplierInvoiceFromOrder = supplierInvoiceHandlers.createFromOrder;

  const addInternalEmployee = userHandlers.addInternalEmployee;
  const addExternalEmployee = userHandlers.addExternalEmployee;
  const handleUpdateEmployee = userHandlers.updateEmployee;
  const handleDeleteEmployee = userHandlers.deleteEmployee;

  const addProject = projectHandlers.add;
  const addProjectTask = projectHandlers.addTask;
  const handleUpdateProject = projectHandlers.update;
  const handleDeleteProject = projectHandlers.delete;

  const addResale = resaleHandlers.create;
  const handleDeleteResale = resaleHandlers.delete;
  const handleAddResaleActivity = resaleHandlers.createActivity;
  const handleUpdateResaleActivity = resaleHandlers.updateActivity;
  const handleDeleteResaleActivity = resaleHandlers.deleteActivity;
  const handleCreateResaleCategory = resaleHandlers.createCategory;
  const handleUpdateResaleCategory = resaleHandlers.updateCategory;
  const handleDeleteResaleCategory = resaleHandlers.deleteCategory;

  const handleUpdateUser = userHandlers.updateUser;
  const handleUpdateUserRoles = userHandlers.updateUserRoles;

  const handleBrandingChange = (next: AppBranding) => {
    setBranding(next);
  };

  const applyGeneralSettingsUpdate = (updated: IGeneralSettings) => {
    setGeneralSettings({
      ...updated,
      currency: normalizeCurrency(updated.currency),
      geminiApiKey: updated.geminiApiKey || '',
      aiProvider: updated.aiProvider || 'gemini',
      openrouterApiKey: updated.openrouterApiKey || '',
      anthropicApiKey: updated.anthropicApiKey || '',
      openaiApiKey: updated.openaiApiKey || '',
      localApiKey: updated.localApiKey || '',
      localBaseUrl: updated.localBaseUrl || '',
      geminiModelId: updated.geminiModelId || '',
      openrouterModelId: updated.openrouterModelId || '',
      anthropicModelId: updated.anthropicModelId || '',
      openaiModelId: updated.openaiModelId || '',
      localModelId: updated.localModelId || '',
      defaultLocation: updated.defaultLocation || 'remote',
      rilCompanyName: updated.rilCompanyName || '',
      rilDefaultStartTime: updated.rilDefaultStartTime || DEFAULT_RIL_START_TIME,
      rilDefaultExitTime: updated.rilDefaultExitTime || DEFAULT_RIL_EXIT_TIME,
      rilLunchBreakMinutes: updated.rilLunchBreakMinutes ?? 60,
      rilNoteOptions: normalizeRilNoteOptions(updated.rilNoteOptions),
      rilTransferOptions: normalizeRilTransferOptions(updated.rilTransferOptions),
    });
  };

  const updateGeneralSettings = async (updates: Partial<IGeneralSettings>) => {
    const updated = await api.generalSettings.update(updates);
    applyGeneralSettingsUpdate(updated);
    return updated;
  };

  const handleUpdateGeneralSettings = async (updates: Partial<IGeneralSettings>) => {
    try {
      await updateGeneralSettings(updates);
    } catch (err) {
      handleGeneralSettingsUpdateError(err);
    }
  };

  const handleUpdateGeneralSettingsStrict = async (updates: Partial<IGeneralSettings>) => {
    try {
      await updateGeneralSettings(updates);
    } catch (err) {
      handleGeneralSettingsUpdateError(err);
      throw err;
    }
  };

  const handleUpdateUserSettings = async (updates: Partial<Settings>) => {
    try {
      await updateUserSettings(updates);
    } catch (err) {
      console.error('Failed to update user settings:', err);
      toastError('Failed to update settings');
      throw err;
    }
  };

  const handleUpdateUserPassword = updateUserPassword;
  const handleListMcpTokens = listMcpTokens;
  const handleCreateMcpToken = createMcpToken;
  const handleRevokeMcpToken = revokeMcpToken;

  const handleGetPersonalAccessToken = useCallback(
    async (): Promise<PersonalAccessToken> => api.settings.getPersonalAccessToken(),
    [],
  );

  const handleRenewPersonalAccessToken = useCallback(
    async (): Promise<PersonalAccessToken> => api.settings.renewPersonalAccessToken(),
    [],
  );

  const handleNotFoundReturn = () => {
    setActiveView(getNotFoundReturnView(currentUser?.permissions || [], VALID_VIEWS));
  };

  const handleSaveEmailConfig = async (config: EmailConfig) => {
    try {
      const updated = await api.email.updateConfig(config);
      setEmailConfig(updated);
    } catch (err) {
      console.error('Failed to save email config:', err);
      throw err;
    }
  };

  const handleTestEmail = testEmail;

  const handleAddUser = userHandlers.addUser;
  const handleDeleteUser = userHandlers.deleteUser;
  const addWorkUnit = userHandlers.addWorkUnit;
  const updateWorkUnit = userHandlers.updateWorkUnit;
  const deleteWorkUnit = userHandlers.deleteWorkUnit;
  const fetchWorkUnits = userHandlers.fetchWorkUnits;
  const handleCreateRole = userHandlers.createRole;
  const handleRenameRole = userHandlers.renameRole;
  const handleUpdateRolePermissions = userHandlers.updateRolePermissions;
  const handleDeleteRole = userHandlers.deleteRole;

  const { activeModuleLoadFailures, reportsSettingsFailed, isActiveModulePending } =
    getActiveModuleStatus({
      activeView,
      moduleLoadErrors,
      hasLoadedGeneralSettings,
      loadedModules,
      isModuleLoading,
      isTimesheetViewLoadCurrent,
    });

  return {
    tApp,
    users,
    clients,
    projects,
    projectTasks,
    resales,
    resaleCategories,
    resaleOrderOptions,
    products,
    quotes,
    quoteCommunicationChannels,
    clientOffers,
    clientsOrders,
    invoices,
    suppliers,
    supplierQuotes,
    supplierOrders,
    supplierInvoices,
    entries,
    workUnits,
    responsibleUserOptions,
    setQuotes,
    setClientOffers,
    setClientsOrders,
    setSupplierQuotes,
    generalSettings,
    branding,
    ssoProviders,
    emailConfig,
    roles,
    hasLoadedGeneralSettings,
    notifications,
    unreadNotificationCount,
    activeView,
    userSettingsTab,
    clientQuoteFilterId,
    clientOfferFilterId,
    supplierQuoteFilterId,
    supplierOrderFilterId,
    clientsOrderFilterId,
    productFilterId,
    selectedProjectId,
    viewingUserId,
    setClientQuoteFilterId,
    setClientOfferFilterId,
    setSupplierQuoteFilterId,
    setClientsOrderFilterId,
    setSelectedProjectId,
    setViewingUserId,
    setActiveView,
    setUserSettingsTab,
    setProjectsViewTab,
    initialProjectOrder,
    setInitialProjectOrder,
    currentUser,
    allowAutoSso: allowAutoSso && entry.allowAutoSso,
    ssoReturnHash: allowAutoSso ? entry.returnHash : '',
    isLoading,
    logoutReason,
    clearLogoutReason,
    userSettings,
    serverUnreachable,
    dismissServerUnreachable,
    handleLogin,
    handleLogout,
    handleSwitchRole,
    supplierQuoteHandlers,
    quoteIdsWithOffers,
    quoteOfferStatuses,
    offerIdsWithOrders,
    orderIdsWithInvoices,
    isRouteAccessible,
    handleMarkNotificationAsRead,
    handleMarkAllNotificationsAsRead,
    handleDeleteNotification,
    availableUsers,
    trackerCatalogs,
    handleAddEntry,
    handleAddBulkEntries,
    handleDeleteEntry,
    handleUpdateEntry,
    handleTaskAssignmentsSaved,
    handleUpdateTask,
    handleMakeRecurring,
    handleRecurringAction,
    handleDeleteProjectTask,
    addClient,
    addClientsBulk,
    handleUpdateClient,
    handleDeleteClient,
    handleCreateClientProfileOption,
    handleUpdateClientProfileOption,
    handleDeleteClientProfileOption,
    addProduct,
    handleUpdateProduct,
    handleDeleteProduct,
    handleCreateInternalCategory,
    handleUpdateInternalCategory,
    handleDeleteInternalCategory,
    handleCreateInternalSubcategory,
    handleRenameInternalSubcategory,
    handleDeleteInternalSubcategory,
    handleCreateProductType,
    handleUpdateProductType,
    handleDeleteProductType,
    handleCreateQuoteCommunicationChannel,
    handleUpdateQuoteCommunicationChannel,
    handleDeleteQuoteCommunicationChannel,
    canManageQuoteCommunicationChannels,
    addQuote,
    handleUpdateQuote,
    handleDeleteQuote,
    handleUpdateClientOffer,
    handleRevertClientOfferToDraft,
    handleDeleteClientOffer,
    handleCreateClientOfferFromLegacyQuote,
    handlePromoteQuoteCandidate,
    handleRollbackQuotePromotion,
    handleUpdateClientsOrder,
    handleDeleteClientsOrder,
    handleCreateClientsOrderFromOffer,
    addInvoice,
    handleUpdateInvoice,
    handleDeleteInvoice,
    addSupplier,
    addSuppliersBulk,
    handleUpdateSupplier,
    handleDeleteSupplier,
    addSupplierQuote,
    handleUpdateSupplierQuote,
    handleDeleteSupplierQuote,
    handleUpdateSupplierOrder,
    handleDeleteSupplierOrder,
    handleCreateSupplierOrderFromQuote,
    refreshSupplierOrderFlow,
    handleUpdateSupplierInvoice,
    handleDeleteSupplierInvoice,
    handleCreateSupplierInvoiceFromOrder,
    addInternalEmployee,
    addExternalEmployee,
    handleUpdateEmployee,
    handleDeleteEmployee,
    addProject,
    addProjectTask,
    handleUpdateProject,
    handleDeleteProject,
    addResale,
    handleDeleteResale,
    handleAddResaleActivity,
    handleUpdateResaleActivity,
    handleDeleteResaleActivity,
    handleCreateResaleCategory,
    handleUpdateResaleCategory,
    handleDeleteResaleCategory,
    handleUpdateUser,
    handleUpdateUserRoles,
    handleBrandingChange,
    handleUpdateGeneralSettings,
    handleUpdateGeneralSettingsStrict,
    handleUpdateUserSettings,
    isLoadingUserSettings,
    handleUpdateUserPassword,
    handleListMcpTokens,
    handleCreateMcpToken,
    handleRevokeMcpToken,
    handleGetPersonalAccessToken,
    handleRenewPersonalAccessToken,
    handleNotFoundReturn,
    handleSaveEmailConfig,
    handleTestEmail,
    handleAddUser,
    handleDeleteUser,
    addWorkUnit,
    updateWorkUnit,
    deleteWorkUnit,
    fetchWorkUnits,
    handleCreateRole,
    handleRenameRole,
    handleUpdateRolePermissions,
    handleDeleteRole,
    activeModuleLoadFailures,
    reportsSettingsFailed,
    isActiveModulePending,
  };
};

type AppContentController = ReturnType<typeof useAppContentController>;
type AuthenticatedAppContentController = AppContentController & { currentUser: User };

const isAuthenticatedAppContentController = (
  controller: AppContentController,
): controller is AuthenticatedAppContentController => Boolean(controller.currentUser);

const AppContent: React.FC = () => {
  const controller = useAppContentController();
  return <AppContentView controller={controller} />;
};

const AppContentView: React.FC<{ controller: AppContentController }> = ({ controller }) => {
  const { activeView, currentUser, isLoading } = controller;

  if (isLoading) return <AppLoadingScreen />;
  if (activeView === 'docs/api') return <TechnicalDocsRoute controller={controller} />;
  if (!currentUser) return <LoginRoute controller={controller} />;

  return <AuthenticatedAppShell controller={controller} />;
};

const AppLoadingScreen: React.FC = () => {
  const { t } = useTranslation('common');

  return (
    <div className="min-h-screen bg-zinc-100 flex items-center justify-center">
      <div className="text-center">
        <i className="fa-solid fa-circle-notch fa-spin text-4xl text-praetor mb-4"></i>
        <p className="text-zinc-600 font-medium">{t('common:states.loading')}</p>
      </div>
    </div>
  );
};

const TechnicalDocsRoute: React.FC<{ controller: AppContentController }> = ({ controller }) => (
  <>
    {controller.currentUser && (
      <SessionTimeoutHandler
        onLogout={controller.handleLogout}
        sessionIdleTimeoutMinutes={controller.generalSettings.sessionIdleTimeoutMinutes}
      />
    )}
    <Suspense fallback={<AppLoadingScreen />}>
      <ApiDocsView />
    </Suspense>
  </>
);

const LoginRoute: React.FC<{ controller: AppContentController }> = ({ controller }) => {
  const {
    branding,
    clearLogoutReason,
    dismissServerUnreachable,
    handleLogin,
    logoutReason,
    serverUnreachable,
  } = controller;
  return (
    <Login
      onLogin={handleLogin}
      allowAutoSso={controller.allowAutoSso}
      ssoReturnHash={controller.ssoReturnHash}
      logoutReason={logoutReason}
      onClearLogoutReason={clearLogoutReason}
      serverUnreachable={serverUnreachable}
      onDismissServerUnreachable={dismissServerUnreachable}
      companyName={branding.companyName}
      logoUrl={branding.logoUrl}
    />
  );
};

const AuthenticatedAppShell: React.FC<{ controller: AppContentController }> = ({ controller }) => {
  const settingsReturnFocus = useRef<HTMLElement | null>(null);
  if (!isAuthenticatedAppContentController(controller)) return null;

  const {
    activeView,
    branding,
    currentUser,
    generalSettings,
    handleDeleteNotification,
    handleLogout,
    handleMarkAllNotificationsAsRead,
    handleMarkNotificationAsRead,
    handleSwitchRole,
    handleCreateMcpToken,
    handleGetPersonalAccessToken,
    handleListMcpTokens,
    handleRenewPersonalAccessToken,
    handleRevokeMcpToken,
    handleUpdateUserPassword,
    handleUpdateUserSettings,
    hasLoadedGeneralSettings,
    isLoadingUserSettings,
    isRouteAccessible,
    notifications,
    roles,
    setActiveView,
    setUserSettingsTab,
    unreadNotificationCount,
    userSettingsTab,
    userSettings,
  } = controller;
  const canViewRil = hasViewAccess(currentUser.permissions, 'timesheets/ril');
  const openSettings = (tab: UserSettingsTab, returnFocus: HTMLElement | null) => {
    settingsReturnFocus.current = returnFocus;
    setUserSettingsTab(tab);
  };

  return (
    <ActionContext.Provider value={currentUser.permissions ?? []}>
      <CurrentUserIdProvider
        userId={currentUser.id}
        defaultTableRowsPerPage={userSettings.defaultTableRowsPerPage}
      >
        <SessionTimeoutHandler
          onLogout={handleLogout}
          sessionIdleTimeoutMinutes={generalSettings.sessionIdleTimeoutMinutes}
        />
        <Layout
          activeView={!isRouteAccessible ? 'timesheets/tracker' : (activeView as View)}
          onViewChange={setActiveView}
          currentUser={currentUser}
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          roles={roles}
          isNotFound={!isRouteAccessible}
          isAiReportingEnabled={hasLoadedGeneralSettings && generalSettings.enableAiReporting}
          companyName={branding.companyName}
          logoUrl={branding.logoUrl}
          notifications={notifications}
          unreadNotificationCount={unreadNotificationCount}
          onMarkNotificationAsRead={handleMarkNotificationAsRead}
          onMarkAllNotificationsAsRead={handleMarkAllNotificationsAsRead}
          onDeleteNotification={handleDeleteNotification}
          onOpenUserSettings={(returnFocus) => openSettings('profile', returnFocus)}
          onOpenRilPreferences={
            canViewRil ? (returnFocus) => openSettings('ril', returnFocus) : undefined
          }
        >
          <AuthenticatedRouteContent controller={controller} />
        </Layout>
        <UserSettingsDialog
          open={userSettingsTab !== null}
          onOpenChange={(open) => {
            if (!open) setUserSettingsTab(null);
          }}
          onCloseAutoFocus={(event) => {
            const trigger = settingsReturnFocus.current;
            settingsReturnFocus.current = null;
            const target = trigger?.isConnected
              ? trigger
              : document.querySelector<HTMLElement>('[data-slot="page-scroll"]');
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          settings={userSettings}
          loginEmail={currentUser.loginEmail}
          authMethod={currentUser.authMethod ?? 'local'}
          authProviderName={currentUser.authProviderName ?? null}
          isLoading={isLoadingUserSettings}
          rilTransferOptions={canViewRil ? generalSettings.rilTransferOptions : undefined}
          selectedTab={userSettingsTab ?? undefined}
          onSelectedTabChange={setUserSettingsTab}
          onUpdate={handleUpdateUserSettings}
          onUpdatePassword={handleUpdateUserPassword}
          onListMcpTokens={handleListMcpTokens}
          onCreateMcpToken={handleCreateMcpToken}
          onRevokeMcpToken={handleRevokeMcpToken}
          onGetPersonalAccessToken={handleGetPersonalAccessToken}
          onRenewPersonalAccessToken={handleRenewPersonalAccessToken}
        />
      </CurrentUserIdProvider>
    </ActionContext.Provider>
  );
};

const AuthenticatedRouteContent: React.FC<{
  controller: AuthenticatedAppContentController;
}> = ({ controller }) => {
  const {
    activeModuleLoadFailures,
    activeView,
    handleNotFoundReturn,
    isActiveModulePending,
    isRouteAccessible,
  } = controller;

  if (!isRouteAccessible) return <NotFound onReturn={handleNotFoundReturn} />;
  if (isActiveModulePending) return <ModulePendingScreen />;

  return (
    <>
      <ModuleFailureBanner failures={activeModuleLoadFailures} />
      {activeView === 'docs' && <DocsHubView />}
      <TimesheetRoutes controller={controller} />
      <CustomerAndCatalogRoutes controller={controller} />
      <SalesRoutes controller={controller} />
      <AccountingRoutes controller={controller} />
      <HrRoutes controller={controller} />
      {(activeView === 'inventory/personal' ||
        activeView === 'inventory/internal' ||
        activeView === 'inventory/subscriptions') && (
        <InventoryView
          key={[
            activeView,
            controller.currentUser.id,
            controller.currentUser.role,
            ...(controller.currentUser.permissions ?? []),
          ].join(':')}
          view={activeView}
          permissions={controller.currentUser.permissions ?? []}
          currency={controller.generalSettings.currency}
        />
      )}
      <ProjectRoutes controller={controller} />
      <AdministrationRoutes controller={controller} />
      <ReportsRoutes controller={controller} />
    </>
  );
};

const ModulePendingScreen: React.FC = () => {
  const { t } = useTranslation('common');

  return (
    <div className="flex h-[calc(100vh-180px)] min-h-[420px] items-center justify-center rounded-lg border border-border bg-card text-card-foreground shadow-sm">
      <div className="text-center">
        <i className="fa-solid fa-circle-notch fa-spin text-3xl text-primary mb-3" />
        <p className="text-sm font-medium text-muted-foreground">{t('common:states.loading')}</p>
      </div>
    </div>
  );
};

const ModuleFailureBanner: React.FC<{ failures: string[] }> = ({ failures }) => {
  if (failures.length === 0) return null;

  return (
    <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm">
      <div className="flex items-start gap-3">
        <i className="fa-solid fa-triangle-exclamation mt-0.5 text-amber-500" />
        <p className="font-medium">Failed to load: {failures.join(', ')}.</p>
      </div>
    </div>
  );
};

const TimesheetRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const {
    activeView,
    addProjectTask,
    availableUsers,
    clients,
    currentUser,
    entries,
    generalSettings,
    handleAddBulkEntries,
    handleAddEntry,
    handleDeleteEntry,
    handleMakeRecurring,
    handleRecurringAction,
    handleUpdateEntry,
    projects,
    projectTasks,
    setViewingUserId,
    trackerCatalogs,
    userSettings,
    viewingUserId,
  } = controller;

  return (
    <>
      {activeView === 'timesheets/tracker' && (
        <TrackerView
          entries={entries.filter((e) => e.userId === viewingUserId)}
          clients={trackerCatalogs.clients}
          projects={trackerCatalogs.projects}
          projectTasks={trackerCatalogs.projectTasks}
          onAddEntry={handleAddEntry}
          onDeleteEntry={handleDeleteEntry}
          onUpdateEntry={handleUpdateEntry}
          startOfWeek={generalSettings.startOfWeek}
          treatSaturdayAsHoliday={generalSettings.treatSaturdayAsHoliday}
          allowWeekendSelection={true}
          onMakeRecurring={handleMakeRecurring}
          permissions={currentUser.permissions || []}
          viewingUserId={viewingUserId}
          onViewUserChange={setViewingUserId}
          availableUsers={availableUsers}
          currentUser={currentUser}
          dailyGoal={generalSettings.dailyLimit}
          onAddBulkEntries={handleAddBulkEntries}
          onRecurringAction={handleRecurringAction}
          defaultLocation={generalSettings.defaultLocation}
          onAddCustomTask={addProjectTask}
          currency={generalSettings.currency}
        />
      )}
      {activeView === 'timesheets/ril' && (
        <RilView
          currentUser={currentUser}
          availableUsers={availableUsers}
          viewingUserId={viewingUserId}
          onViewUserChange={setViewingUserId}
          settings={generalSettings}
          weekdayTransferDefaults={userSettings.rilWeekdayTransferDefaults}
        />
      )}
      {activeView === 'timesheets/recurring' && (
        <RecurringManager
          tasks={projectTasks}
          projects={projects}
          clients={clients}
          onAction={handleRecurringAction}
          onUpdate={handleMakeRecurring}
        />
      )}
    </>
  );
};

const CustomerAndCatalogRoutes: React.FC<{
  controller: AuthenticatedAppContentController;
}> = ({ controller }) => {
  const {
    activeView,
    addClient,
    addClientsBulk,
    addProduct,
    addSupplier,
    addSuppliersBulk,
    clients,
    currentUser,
    generalSettings,
    handleCreateClientProfileOption,
    handleCreateInternalCategory,
    handleCreateInternalSubcategory,
    handleCreateProductType,
    handleDeleteClient,
    handleDeleteClientProfileOption,
    handleDeleteInternalCategory,
    handleDeleteInternalSubcategory,
    handleDeleteProduct,
    handleDeleteProductType,
    handleDeleteSupplier,
    handleRenameInternalSubcategory,
    handleUpdateClient,
    handleUpdateClientProfileOption,
    handleUpdateInternalCategory,
    handleUpdateProduct,
    handleUpdateProductType,
    handleUpdateSupplier,
    productFilterId,
    products,
    suppliers,
  } = controller;

  return (
    <>
      {hasViewAccess(currentUser.permissions, 'crm/clients') && activeView === 'crm/clients' && (
        <ClientsView
          clients={clients}
          onAddClient={addClient}
          onAddClientsBulk={addClientsBulk}
          onUpdateClient={handleUpdateClient}
          onDeleteClient={handleDeleteClient}
          onCreateClientProfileOption={handleCreateClientProfileOption}
          onUpdateClientProfileOption={handleUpdateClientProfileOption}
          onDeleteClientProfileOption={handleDeleteClientProfileOption}
          permissions={currentUser.permissions || []}
        />
      )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['catalog/internal-listing']) &&
        activeView === 'catalog/internal-listing' && (
          <InternalListingView
            products={products}
            productFilterId={productFilterId}
            onAddProduct={addProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            currency={generalSettings.currency}
            onCreateInternalCategory={handleCreateInternalCategory}
            onUpdateInternalCategory={handleUpdateInternalCategory}
            onDeleteInternalCategory={handleDeleteInternalCategory}
            onCreateInternalSubcategory={handleCreateInternalSubcategory}
            onRenameInternalSubcategory={handleRenameInternalSubcategory}
            onDeleteInternalSubcategory={handleDeleteInternalSubcategory}
            onCreateProductType={handleCreateProductType}
            onUpdateProductType={handleUpdateProductType}
            onDeleteProductType={handleDeleteProductType}
          />
        )}
      {hasViewAccess(currentUser.permissions, 'crm/suppliers') &&
        activeView === 'crm/suppliers' && (
          <SuppliersView
            suppliers={suppliers}
            key={currentUser.id}
            loadSentTotals={api.supplierOrders.listSentTotals}
            currency={generalSettings.currency}
            onAddSupplier={addSupplier}
            onAddSuppliersBulk={addSuppliersBulk}
            onUpdateSupplier={handleUpdateSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            permissions={currentUser.permissions || []}
          />
        )}
    </>
  );
};

const SalesRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const {
    activeView,
    addQuote,
    addSupplierQuote,
    canManageQuoteCommunicationChannels,
    clientOfferFilterId,
    clientOffers,
    clientQuoteFilterId,
    clients,
    currentUser,
    generalSettings,
    handleCreateClientOfferFromLegacyQuote,
    handlePromoteQuoteCandidate,
    handleRollbackQuotePromotion,
    handleCreateClientsOrderFromOffer,
    handleCreateQuoteCommunicationChannel,
    handleCreateSupplierOrderFromQuote,
    handleDeleteClientOffer,
    handleDeleteQuote,
    handleDeleteQuoteCommunicationChannel,
    handleDeleteSupplierQuote,
    handleRevertClientOfferToDraft,
    handleUpdateClientOffer,
    handleUpdateQuote,
    handleUpdateQuoteCommunicationChannel,
    handleUpdateSupplierQuote,
    offerIdsWithOrders,
    products,
    quoteCommunicationChannels,
    quoteIdsWithOffers,
    quoteOfferStatuses,
    quotes,
    setActiveView,
    setClientOfferFilterId,
    setClientQuoteFilterId,
    setClientOffers,
    setClientsOrderFilterId,
    setClientsOrders,
    setQuotes,
    setSupplierQuoteFilterId,
    setSupplierQuotes,
    supplierQuoteFilterId,
    supplierQuoteHandlers,
    supplierQuotes,
    suppliers,
  } = controller;

  return (
    <>
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['sales/client-quotes']) &&
        activeView === 'sales/client-quotes' && (
          <ClientQuotesView
            quotes={quotes}
            clients={clients}
            products={products}
            supplierQuotes={supplierQuotes}
            canEditRevisionTitles={
              hasPermission(currentUser.permissions, 'sales.client_quotes.retitle') &&
              hasPermission(
                currentUser.permissions,
                buildPermission('sales.client_quotes', 'update'),
              )
            }
            communicationChannels={quoteCommunicationChannels}
            canManageCommunicationChannels={canManageQuoteCommunicationChannels}
            onCreateCommunicationChannel={handleCreateQuoteCommunicationChannel}
            onUpdateCommunicationChannel={handleUpdateQuoteCommunicationChannel}
            onDeleteCommunicationChannel={handleDeleteQuoteCommunicationChannel}
            onAddQuote={addQuote}
            onUpdateQuote={handleUpdateQuote}
            onQuoteRestored={async (restored) => {
              // Captured before the patch: a restore that REMOVES the last sourced line drops
              // the now-unsourced supplier quote back to draft server-side, so the pre-restore
              // sourcing also matters — not just the restored snapshot's lines (#779 follow-up).
              const wasSourcing = sourcesSupplierQuote(quotes.find((q) => q.id === restored.id));
              // Patch the restored quote eagerly so the modal reflects it instantly,
              // then refetch the whole flow because restore can also delete draft
              // linked sales server-side.
              setQuotes((prev) => prev.map((q) => (q.id === restored.id ? restored : q)));
              const [quotesData, offersData, ordersData] = await Promise.all([
                api.quotes.list(),
                api.clientOffers.list(),
                api.clientsOrders.list(),
              ]);
              setQuotes(quotesData);
              setClientOffers(offersData);
              setClientsOrders(ordersData);
              // A restore rewrites the snapshot's lines/status, so a supplier quote those
              // lines source (or USED to source) has a mirrored derived status that can change
              // too (#779 follow-up: linkage is line-sourced). Best-effort: a refresh failure
              // must not fail the completed restore.
              if (wasSourcing || sourcesSupplierQuote(restored)) {
                try {
                  await supplierQuoteHandlers.refreshSupplierQuoteFlow();
                } catch (refreshErr) {
                  console.error('Failed to refresh supplier data:', refreshErr);
                }
              }
            }}
            onDeleteQuote={handleDeleteQuote}
            onCreateOfferFromLegacyQuote={
              currentUser.permissions?.includes('sales.client_offers.create')
                ? handleCreateClientOfferFromLegacyQuote
                : undefined
            }
            onPromoteCandidate={
              currentUser.permissions?.includes('sales.client_quotes.promote')
                ? handlePromoteQuoteCandidate
                : undefined
            }
            onRollbackPromotion={
              currentUser.permissions?.includes('sales.client_quotes.rollback')
                ? handleRollbackQuotePromotion
                : undefined
            }
            offers={clientOffers}
            onViewOffer={(offerId) => {
              setClientQuoteFilterId(null);
              setClientOfferFilterId(offerId);
              setActiveView('sales/client-offers');
            }}
            quoteFilterId={clientQuoteFilterId}
            quoteIdsWithOffers={quoteIdsWithOffers}
            quoteOfferStatuses={quoteOfferStatuses}
            currency={generalSettings.currency}
            canViewSupplierQuotes={hasViewAccess(currentUser.permissions, 'sales/supplier-quotes')}
            canViewInternalListing={hasViewAccess(
              currentUser.permissions,
              'catalog/internal-listing',
            )}
            onViewOffers={(quoteId) => {
              setClientOfferFilterId(null);
              setClientQuoteFilterId(quoteId);
              setActiveView('sales/client-offers');
            }}
          />
        )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['sales/client-offers']) &&
        activeView === 'sales/client-offers' && (
          <ClientOffersView
            offers={clientOffers}
            quotes={quotes}
            clients={clients}
            products={products}
            supplierQuotes={supplierQuotes}
            canEditRevisionTitles={
              hasPermission(currentUser.permissions, 'sales.client_offers.retitle') &&
              hasPermission(
                currentUser.permissions,
                buildPermission('sales.client_offers', 'update'),
              )
            }
            offerIdsWithOrders={offerIdsWithOrders}
            onUpdateOffer={handleUpdateClientOffer}
            onRevertOfferToDraft={handleRevertClientOfferToDraft}
            canRevertTerminalStatus={
              currentUser.role === TOP_MANAGER_ROLE_ID || currentUser.role === ADMIN_ROLE_ID
            }
            onOfferRestored={async () => {
              setClientOffers(await api.clientOffers.list());
            }}
            onDeleteOffer={handleDeleteClientOffer}
            onCreateClientsOrder={
              hasPermission(currentUser.permissions, 'accounting.clients_orders.create')
                ? handleCreateClientsOrderFromOffer
                : undefined
            }
            onViewOrder={
              hasViewAccess(currentUser.permissions, 'accounting/clients-orders')
                ? (id) => {
                    setClientsOrderFilterId(id);
                    setActiveView('accounting/clients-orders');
                  }
                : undefined
            }
            onViewQuote={(quoteId) => {
              setClientOfferFilterId(null);
              setClientQuoteFilterId(quoteId);
              setActiveView('sales/client-quotes');
            }}
            currency={generalSettings.currency}
            canViewSupplierQuotes={hasViewAccess(currentUser.permissions, 'sales/supplier-quotes')}
            canViewInternalListing={hasViewAccess(
              currentUser.permissions,
              'catalog/internal-listing',
            )}
            quoteFilterId={clientQuoteFilterId}
            offerFilterId={clientOfferFilterId}
          />
        )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['sales/supplier-quotes']) &&
        activeView === 'sales/supplier-quotes' && (
          <SupplierQuotesView
            quotes={supplierQuotes}
            suppliers={suppliers}
            clients={clients}
            products={products}
            canEditRevisionTitles={
              hasPermission(currentUser.permissions, 'sales.supplier_quotes.retitle') &&
              hasPermission(
                currentUser.permissions,
                buildPermission('sales.supplier_quotes', 'update'),
              )
            }
            communicationChannels={quoteCommunicationChannels}
            canManageCommunicationChannels={canManageQuoteCommunicationChannels}
            onCreateCommunicationChannel={handleCreateQuoteCommunicationChannel}
            onUpdateCommunicationChannel={handleUpdateQuoteCommunicationChannel}
            onDeleteCommunicationChannel={handleDeleteQuoteCommunicationChannel}
            onAddQuote={addSupplierQuote}
            onUpdateQuote={handleUpdateSupplierQuote}
            onQuoteRestored={(restored) => {
              // Patch the restored quote eagerly so the modal reflects it instantly.
              // No linked-order refetch needed: restore is rejected when an order exists.
              setSupplierQuotes((prev) => prev.map((q) => (q.id === restored.id ? restored : q)));
            }}
            onDeleteQuote={handleDeleteSupplierQuote}
            onCreateOrder={handleCreateSupplierOrderFromQuote}
            quoteFilterId={supplierQuoteFilterId}
            currency={generalSettings.currency}
            onViewOrders={(quoteId) => {
              setSupplierQuoteFilterId(quoteId);
              setActiveView('accounting/supplier-orders');
            }}
          />
        )}
    </>
  );
};

const AccountingRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const {
    activeView,
    addInvoice,
    clientOffers,
    clientOfferFilterId,
    clients,
    clientsOrderFilterId,
    clientsOrders,
    currentUser,
    generalSettings,
    handleCreateSupplierInvoiceFromOrder,
    handleDeleteClientsOrder,
    handleDeleteInvoice,
    handleDeleteSupplierInvoice,
    handleDeleteSupplierOrder,
    handleUpdateClientsOrder,
    handleUpdateInvoice,
    handleUpdateSupplierInvoice,
    handleUpdateSupplierOrder,
    invoices,
    orderIdsWithInvoices,
    products,
    refreshSupplierOrderFlow,
    setActiveView,
    setClientOfferFilterId,
    setClientQuoteFilterId,
    setClientsOrders,
    setInitialProjectOrder,
    setSupplierQuoteFilterId,
    supplierInvoices,
    supplierOrderFilterId,
    supplierOrders,
    supplierQuotes,
    supplierQuoteFilterId,
    suppliers,
  } = controller;
  const { permissions } = currentUser;
  const canCreateProjectFromOrder =
    hasViewAccess(permissions, 'projects/manage') &&
    hasScopedActionPermission(permissions, 'projects.manage', 'create');
  const canCreateProjectForAnyClient =
    hasPermission(permissions, 'projects.manage_all.create') ||
    hasPermission(permissions, 'crm.clients_all.view');

  return (
    <>
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['accounting/clients-orders']) &&
        activeView === 'accounting/clients-orders' && (
          <ClientsOrdersView
            orders={clientsOrders}
            offers={clientOffers}
            clients={clients}
            products={products}
            supplierOrders={supplierOrders}
            onUpdateClientsOrder={handleUpdateClientsOrder}
            onDeleteClientsOrder={handleDeleteClientsOrder}
            onOrderRestored={(restored) => {
              setClientsOrders((prev) =>
                prev.map((o) =>
                  o.id === restored.id
                    ? { ...restored, linkedProjectCount: o.linkedProjectCount }
                    : o,
                ),
              );
            }}
            currency={generalSettings.currency}
            canViewInternalListing={hasViewAccess(
              currentUser.permissions,
              'catalog/internal-listing',
            )}
            canViewSupplierOrders={hasViewAccess(
              currentUser.permissions,
              'accounting/supplier-orders',
            )}
            onViewOffer={(offerId) => {
              setClientQuoteFilterId(null);
              setClientOfferFilterId(offerId);
              setActiveView('sales/client-offers');
            }}
            offerFilterId={clientOfferFilterId}
            getCreateProjectFromOrderAction={
              canCreateProjectFromOrder
                ? (order) => {
                    // The clients endpoint returns assigned clients for scoped users.
                    if (
                      !canCreateProjectForAnyClient &&
                      !clients.some((client) => client.id === order.clientId)
                    ) {
                      return undefined;
                    }
                    return () => {
                      setInitialProjectOrder({
                        id: order.id,
                        clientId: order.clientId,
                        clientName: order.clientName,
                      });
                      setActiveView('projects/manage');
                    };
                  }
                : undefined
            }
            orderFilterId={clientsOrderFilterId}
          />
        )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['accounting/clients-invoices']) &&
        activeView === 'accounting/clients-invoices' && (
          <ClientsInvoicesView
            invoices={invoices}
            clients={clients}
            products={products}
            onAddInvoice={addInvoice}
            onUpdateInvoice={handleUpdateInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            currency={generalSettings.currency}
            canViewInternalListing={hasViewAccess(
              currentUser.permissions,
              'catalog/internal-listing',
            )}
          />
        )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['accounting/supplier-orders']) &&
        activeView === 'accounting/supplier-orders' && (
          <SupplierOrdersView
            orders={supplierOrders}
            quotes={supplierQuotes}
            suppliers={suppliers}
            products={products}
            orderIdsWithInvoices={orderIdsWithInvoices}
            onUpdateOrder={handleUpdateSupplierOrder}
            onDeleteOrder={handleDeleteSupplierOrder}
            onCreateInvoice={handleCreateSupplierInvoiceFromOrder}
            onViewQuote={(quoteId) => {
              setSupplierQuoteFilterId(quoteId);
              setActiveView('sales/supplier-quotes');
            }}
            onOrderRestored={refreshSupplierOrderFlow}
            currency={generalSettings.currency}
            quoteFilterId={supplierQuoteFilterId}
            orderFilterId={supplierOrderFilterId}
          />
        )}
      {hasPermission(
        currentUser.permissions,
        VIEW_PERMISSION_MAP['accounting/supplier-invoices'],
      ) &&
        activeView === 'accounting/supplier-invoices' && (
          <SupplierInvoicesView
            invoices={supplierInvoices}
            suppliers={suppliers}
            products={products}
            onUpdateInvoice={handleUpdateSupplierInvoice}
            onDeleteInvoice={handleDeleteSupplierInvoice}
            currency={generalSettings.currency}
          />
        )}
    </>
  );
};

const HrRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({ controller }) => {
  const {
    activeView,
    addExternalEmployee,
    addInternalEmployee,
    addWorkUnit,
    clients,
    currentUser,
    deleteWorkUnit,
    fetchWorkUnits,
    generalSettings,
    handleDeleteEmployee,
    handleUpdateEmployee,
    projectTasks,
    projects,
    updateWorkUnit,
    users,
    workUnits,
    responsibleUserOptions,
  } = controller;

  return (
    <>
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['hr/internal']) &&
        activeView === 'hr/internal' && (
          <InternalEmployeesView
            users={users}
            clients={clients}
            projects={projects}
            tasks={projectTasks}
            workUnits={workUnits}
            responsibleUserOptions={responsibleUserOptions}
            onAddEmployee={addInternalEmployee}
            onUpdateEmployee={handleUpdateEmployee}
            onDeleteEmployee={handleDeleteEmployee}
            currency={generalSettings.currency}
            permissions={currentUser.permissions || []}
          />
        )}
      {hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP['hr/external']) &&
        activeView === 'hr/external' && (
          <ExternalEmployeesView
            users={users}
            clients={clients}
            projects={projects}
            tasks={projectTasks}
            workUnits={workUnits}
            responsibleUserOptions={responsibleUserOptions}
            onAddEmployee={addExternalEmployee}
            onUpdateEmployee={handleUpdateEmployee}
            onDeleteEmployee={handleDeleteEmployee}
            currency={generalSettings.currency}
            permissions={currentUser.permissions || []}
          />
        )}
      {hasViewAccess(currentUser.permissions, 'hr/work-units') &&
        activeView === 'hr/work-units' && (
          <WorkUnitsView
            workUnits={workUnits}
            users={users}
            permissions={currentUser.permissions || []}
            onAddWorkUnit={addWorkUnit}
            onUpdateWorkUnit={updateWorkUnit}
            onDeleteWorkUnit={deleteWorkUnit}
            refreshWorkUnits={fetchWorkUnits}
          />
        )}
    </>
  );
};

const ProjectRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const { activeView, currentUser } = controller;

  return (
    <>
      {(activeView === 'projects/manage' || activeView === 'projects/tasks') &&
        hasViewAccess(currentUser.permissions, activeView) && (
          <ProjectsListRoute
            controller={controller}
            activeTab={activeView === 'projects/tasks' ? 'tasks' : 'commissions'}
          />
        )}
      {hasViewAccess(currentUser.permissions, 'projects/detail') &&
        activeView === 'projects/detail' && <ProjectDetailRoute controller={controller} />}
      {hasViewAccess(currentUser.permissions, 'projects/resales') &&
        activeView === 'projects/resales' && <ProjectResalesRoute controller={controller} />}
    </>
  );
};

const ProjectsListRoute: React.FC<{
  controller: AuthenticatedAppContentController;
  activeTab: ProjectsViewTab;
}> = ({ activeTab, controller }) => {
  const {
    addProject,
    addProjectTask,
    availableUsers,
    branding,
    clientOffers,
    clients,
    clientsOrders,
    currentUser,
    generalSettings,
    handleDeleteProject,
    handleDeleteProjectTask,
    handleUpdateProject,
    handleTaskAssignmentsSaved,
    handleUpdateTask,
    initialProjectOrder,
    projectTasks,
    projects,
    roles,
    setActiveView,
    setClientsOrderFilterId,
    setInitialProjectOrder,
    setSelectedProjectId,
    setProjectsViewTab,
  } = controller;
  const canOpenProjectDetails = canViewProjectDetails(currentUser.permissions);

  return (
    <ProjectsView
      projects={projects}
      clients={clients}
      companyName={branding.companyName}
      orders={clientsOrders}
      offers={clientOffers}
      currency={generalSettings.currency}
      permissions={currentUser.permissions || []}
      users={availableUsers}
      roles={roles}
      tasks={projectTasks}
      initialOrder={initialProjectOrder}
      onClearInitialOrder={() => setInitialProjectOrder(null)}
      onAddProject={addProject}
      onUpdateProject={handleUpdateProject}
      onDeleteProject={handleDeleteProject}
      onAddTask={addProjectTask}
      onTaskAssignmentsSaved={handleTaskAssignmentsSaved}
      onUpdateTask={handleUpdateTask}
      onDeleteTask={handleDeleteProjectTask}
      activeTab={activeTab}
      onTabChange={setProjectsViewTab}
      onViewOrder={(orderId) => {
        setClientsOrderFilterId(orderId);
        setActiveView('accounting/clients-orders');
      }}
      onNavigateToProject={
        canOpenProjectDetails
          ? (projectId) => {
              setSelectedProjectId(projectId);
              setActiveView('projects/detail');
            }
          : undefined
      }
    />
  );
};

const ProjectDetailRoute: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const { t } = useTranslation('projects');
  const {
    addProjectTask,
    availableUsers,
    branding,
    clientOffers,
    clients,
    clientsOrders,
    currentUser,
    generalSettings,
    handleDeleteProject,
    handleDeleteProjectTask,
    handleUpdateProject,
    handleTaskAssignmentsSaved,
    handleUpdateTask,
    projectTasks,
    roles,
    selectedProjectId,
    setActiveView,
    setClientsOrderFilterId,
  } = controller;
  const [loadedProject, setLoadedProject] = useState<{
    projectId: string;
    project: Project;
  } | null>(null);

  useEffect(() => {
    if (!selectedProjectId) {
      // react-doctor-disable-next-line react-doctor/no-prop-callback-in-effect -- This is a route redirect for an absent id, not local state mirrored into the parent.
      setActiveView('projects/manage');
      return;
    }

    const abortController = new AbortController();
    api.projects
      .get(selectedProjectId, abortController.signal)
      .then((project) => {
        if (!abortController.signal.aborted) {
          setLoadedProject({ projectId: selectedProjectId, project });
        }
      })
      .catch((error) => {
        if (abortController.signal.aborted) return;
        console.error('Failed to load project details:', error);
        toastError(t('projects:detail.loadFailed'));
        setActiveView('projects/manage');
      });

    return () => abortController.abort();
  }, [selectedProjectId, setActiveView, t]);

  const updateLoadedProject = useCallback(
    async (id: string, updates: Partial<Project>, draft?: symbol) => {
      const updated = await handleUpdateProject(id, updates, draft);
      if (updated) {
        setLoadedProject((current) =>
          current?.projectId === id ? { projectId: id, project: updated } : current,
        );
      }
      return updated;
    },
    [handleUpdateProject],
  );

  const selectedProject =
    loadedProject?.projectId === selectedProjectId ? loadedProject.project : null;
  if (!selectedProject) return <ModulePendingScreen />;

  return (
    <Suspense fallback={<ModulePendingScreen />}>
      <ProjectDetailView
        key={selectedProject.id}
        project={selectedProject}
        clients={clients}
        companyName={branding.companyName}
        orders={clientsOrders}
        offers={clientOffers}
        users={availableUsers}
        roles={roles}
        permissions={currentUser.permissions || EMPTY_PERMISSIONS}
        currency={generalSettings.currency}
        tasks={projectTasks}
        onBack={() => setActiveView('projects/manage')}
        onUpdateProject={updateLoadedProject}
        onDeleteProject={handleDeleteProject}
        onAddTask={addProjectTask}
        onTaskAssignmentsSaved={handleTaskAssignmentsSaved}
        onUpdateTask={handleUpdateTask}
        onDeleteTask={handleDeleteProjectTask}
        onViewOrder={(orderId) => {
          setClientsOrderFilterId(orderId);
          setActiveView('accounting/clients-orders');
        }}
      />
    </Suspense>
  );
};

const ProjectResalesRoute: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const {
    addResale,
    currentUser,
    generalSettings,
    handleAddResaleActivity,
    handleCreateResaleCategory,
    handleDeleteResale,
    handleDeleteResaleActivity,
    handleDeleteResaleCategory,
    handleUpdateResaleActivity,
    handleUpdateResaleCategory,
    resaleCategories,
    resaleOrderOptions,
    resales,
  } = controller;

  return (
    <ResalesView
      resales={resales}
      categories={resaleCategories}
      orderOptions={resaleOrderOptions}
      permissions={currentUser.permissions || EMPTY_PERMISSIONS}
      currency={generalSettings.currency}
      onAddResale={addResale}
      onDeleteResale={handleDeleteResale}
      onAddActivity={handleAddResaleActivity}
      onUpdateActivity={handleUpdateResaleActivity}
      onDeleteActivity={handleDeleteResaleActivity}
      onCreateCategory={handleCreateResaleCategory}
      onUpdateCategory={handleUpdateResaleCategory}
      onDeleteCategory={handleDeleteResaleCategory}
    />
  );
};

const AdministrationRoutes: React.FC<{ controller: AuthenticatedAppContentController }> = ({
  controller,
}) => {
  const {
    activeView,
    branding,
    currentUser,
    emailConfig,
    generalSettings,
    handleAddUser,
    handleBrandingChange,
    handleCreateRole,
    handleDeleteRole,
    handleDeleteUser,
    handleRenameRole,
    handleSaveEmailConfig,
    handleTestEmail,
    handleUpdateGeneralSettings,
    handleUpdateGeneralSettingsStrict,
    handleUpdateRolePermissions,
    handleUpdateUser,
    handleUpdateUserRoles,
    roles,
    ssoProviders,
    users,
  } = controller;

  const isActiveAdminView = (view: keyof typeof VIEW_PERMISSION_MAP) =>
    activeView === view && hasPermission(currentUser.permissions, VIEW_PERMISSION_MAP[view]);

  return (
    <>
      {hasViewAccess(currentUser.permissions, 'administration/user-management') &&
        activeView === 'administration/user-management' && (
          <UserManagement
            users={users}
            onAddUser={handleAddUser}
            onDeleteUser={handleDeleteUser}
            onUpdateUser={handleUpdateUser}
            onUpdateUserRoles={handleUpdateUserRoles}
            currentUserId={currentUser.id}
            permissions={currentUser.permissions || []}
            roles={roles}
            ssoProviders={ssoProviders}
          />
        )}
      {isActiveAdminView('administration/general') && (
        <GeneralSettings
          settings={generalSettings}
          onUpdate={handleUpdateGeneralSettings}
          branding={branding}
          onBrandingChange={handleBrandingChange}
        />
      )}
      {isActiveAdminView('administration/authentication') && (
        <AuthSettings
          providers={ssoProviders}
          sessionIdleTimeoutMinutes={generalSettings.sessionIdleTimeoutMinutes}
          onSetSessionIdleTimeoutMinutes={(value) =>
            handleUpdateGeneralSettingsStrict({ sessionIdleTimeoutMinutes: value })
          }
          canManageSession={hasPermission(currentUser.permissions, 'administration.general.update')}
        />
      )}
      {isActiveAdminView('administration/roles') && (
        <RolesView
          roles={roles}
          permissions={currentUser.permissions || []}
          onCreateRole={handleCreateRole}
          onRenameRole={handleRenameRole}
          onUpdateRolePermissions={handleUpdateRolePermissions}
          onDeleteRole={handleDeleteRole}
        />
      )}
      {isActiveAdminView('administration/webhooks') && (
        <WebhooksView permissions={currentUser.permissions || []} />
      )}
      {isActiveAdminView('administration/logs') && (
        <LogsView
          startOfWeek={generalSettings.startOfWeek}
          treatSaturdayAsHoliday={generalSettings.treatSaturdayAsHoliday}
          canUpdateSiem={hasPermission(currentUser.permissions, 'administration.logs.update')}
        />
      )}
      {isActiveAdminView('administration/email') && (
        <EmailSettings
          config={emailConfig}
          onSave={handleSaveEmailConfig}
          onTestEmail={handleTestEmail}
        />
      )}
    </>
  );
};

const ReportsRoutes: React.FC<{
  controller: AuthenticatedAppContentController;
}> = ({ controller }) => {
  const {
    activeView,
    addProjectTask,
    currentUser,
    generalSettings,
    handleUpdateEntry,
    reportsSettingsFailed,
    tApp,
  } = controller;

  return (
    <>
      {activeView === 'reports/time-report' && (
        <TimeReportView
          permissions={currentUser.permissions || []}
          currency={generalSettings.currency}
          startOfWeek={generalSettings.startOfWeek}
          onUpdateEntry={handleUpdateEntry}
          onAddCustomTask={addProjectTask}
          currentUserId={currentUser.id}
        />
      )}
      {activeView === 'reports/ai-reporting' &&
        (reportsSettingsFailed ? (
          <ReportsSettingsError message={tApp('reports:aiReporting.settingsFailedToLoad')} />
        ) : (
          <AiReportingView
            key={`${currentUser.id}|${generalSettings.enableAiReporting ? 'enabled' : 'disabled'}`}
            currentUserId={currentUser.id}
            permissions={currentUser.permissions || []}
            enableAiReporting={generalSettings.enableAiReporting}
          />
        ))}
    </>
  );
};

const ReportsSettingsError: React.FC<{ message: string }> = ({ message }) => (
  <div className="flex h-[calc(100vh-180px)] min-h-[560px] items-center justify-center">
    <div className="text-center">
      <i className="fa-solid fa-triangle-exclamation text-3xl text-amber-500 mb-3" />
      <p className="text-zinc-700 font-medium">{message}</p>
    </div>
  </div>
);

const App: React.FC = () => (
  <>
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
    {/* Outside the boundary so toasts keep rendering if the boundary trips. */}
    <Toaster {...appToasterProps} />
  </>
);

export default App;

function getActiveModuleStatus({
  activeView,
  moduleLoadErrors,
  hasLoadedGeneralSettings,
  loadedModules,
  isModuleLoading,
  isTimesheetViewLoadCurrent,
}: {
  activeView: View | '404';
  moduleLoadErrors: Partial<Record<string, string[]>>;
  hasLoadedGeneralSettings: boolean;
  loadedModules: Set<string>;
  isModuleLoading: (moduleName: string) => boolean;
  isTimesheetViewLoadCurrent: boolean;
}) {
  const activeModule = activeView === '404' ? null : getModuleFromView(activeView);
  const activeModuleLoadFailures = activeModule ? (moduleLoadErrors[activeModule] ?? []) : [];
  const reportsSettingsFailed =
    activeView === 'reports/ai-reporting' &&
    !hasLoadedGeneralSettings &&
    activeModuleLoadFailures.includes('general settings');
  // Until generalSettings is loaded we don't yet know whether enableAiReporting
  // is true; keep the route in the generic pending state so ai-reporting chrome
  // doesn't flash before the 404 redirect fires.
  const isActiveModulePending =
    Boolean(
      activeModule &&
      (!loadedModules.has(activeModule) ||
        isModuleLoading(activeModule) ||
        (activeModule === 'timesheets' && !isTimesheetViewLoadCurrent)),
    ) ||
    (activeView === 'reports/ai-reporting' && !hasLoadedGeneralSettings && !reportsSettingsFailed);
  return { activeModuleLoadFailures, reportsSettingsFailed, isActiveModulePending };
}
