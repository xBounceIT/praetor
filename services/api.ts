/**
 * API Service Layer
 * Facade preserving the previous public API while implementation is split by domain.
 */

export { aiApi } from './api/ai';
export { authApi } from './api/auth';
export { brandingApi } from './api/branding';
export { ApiError, getApiBase } from './api/client';
export { clientOffersApi } from './api/clientOffers';
export { clientQuotesApi } from './api/clientQuotes';
export { clientsApi } from './api/clients';
export { clientsOrdersApi } from './api/clientsOrders';
export type {
  PersonalAccessToken,
  RilDraft,
  RilDraftRow,
  RilWeekday,
  RilWeekdayTransferDefaults,
  Settings,
  SettingsUpdate,
} from './api/contracts';
export { documentCodeTemplatesApi } from './api/documentCodeTemplates';
export { emailApi } from './api/email';
export { employeesApi } from './api/employees';
export { entriesApi } from './api/entries';
export { generalSettingsApi } from './api/generalSettings';
export { invoicesApi } from './api/invoices';
export { logsApi } from './api/logs';
export { notificationsApi } from './api/notifications';
export { productsApi } from './api/products';
export { projectRulesApi } from './api/projectRules';
export { projectsApi } from './api/projects';
export { quoteCommunicationChannelsApi } from './api/quoteCommunicationChannels';
export { reportsApi } from './api/reports';
export { inventoryApi } from './api/inventory';
export { resalesApi } from './api/resales';
export { revisionCodeTemplateApi } from './api/revisionCodeTemplate';
export { rilDraftsApi } from './api/rilDrafts';
export { rolesApi } from './api/roles';
export type { CreatedMcpToken, McpToken, McpTokenScope } from './api/settings';
export { MCP_TOKEN_SCOPES, settingsApi } from './api/settings';
export { supplierInvoicesApi } from './api/supplierInvoices';
export { supplierOrdersApi } from './api/supplierOrders';
export { supplierQuotesApi } from './api/supplierQuotes';
export { suppliersApi } from './api/suppliers';
export { tasksApi } from './api/tasks';
export { usersApi } from './api/users';
export type {
  CreateViewBody,
  SavedViewAccess,
  SavedViewDto,
  SavedViewKind,
  SavedViewPermission,
  UpdateViewPatch,
  ViewDirectoryUser,
  ViewShare,
} from './api/views';
export { viewsApi } from './api/views';
export { webhooksApi } from './api/webhooks';
export { workUnitsApi } from './api/workUnits';

import { aiApi } from './api/ai';
import { authApi } from './api/auth';
import { brandingApi } from './api/branding';
import { getApiBase } from './api/client';
import { clientOffersApi } from './api/clientOffers';
import { clientQuotesApi } from './api/clientQuotes';
import { clientsApi } from './api/clients';
import { clientsOrdersApi } from './api/clientsOrders';
import { documentCodeTemplatesApi } from './api/documentCodeTemplates';
import { emailApi } from './api/email';
import { employeesApi } from './api/employees';
import { entriesApi } from './api/entries';
import { generalSettingsApi } from './api/generalSettings';
import { inventoryApi } from './api/inventory';
import { invoicesApi } from './api/invoices';
import { logsApi } from './api/logs';
import { notificationsApi } from './api/notifications';
import { productsApi } from './api/products';
import { projectRulesApi } from './api/projectRules';
import { projectsApi } from './api/projects';
import { quoteCommunicationChannelsApi } from './api/quoteCommunicationChannels';
import { reportsApi } from './api/reports';
import { resalesApi } from './api/resales';
import { revisionCodeTemplateApi } from './api/revisionCodeTemplate';
import { rilDraftsApi } from './api/rilDrafts';
import { rolesApi } from './api/roles';
import { settingsApi } from './api/settings';
import { supplierInvoicesApi } from './api/supplierInvoices';
import { supplierOrdersApi } from './api/supplierOrders';
import { supplierQuotesApi } from './api/supplierQuotes';
import { suppliersApi } from './api/suppliers';
import { tasksApi } from './api/tasks';
import { usersApi } from './api/users';
import { viewsApi } from './api/views';
import { webhooksApi } from './api/webhooks';
import { workUnitsApi } from './api/workUnits';

export default {
  auth: authApi,
  ai: aiApi,
  branding: brandingApi,
  reports: reportsApi,
  users: usersApi,
  employees: employeesApi,
  clients: clientsApi,
  projects: projectsApi,
  inventory: inventoryApi,
  resales: resalesApi,
  tasks: tasksApi,
  entries: entriesApi,
  rilDrafts: rilDraftsApi,
  products: productsApi,
  projectRules: projectRulesApi,
  quoteCommunicationChannels: quoteCommunicationChannelsApi,
  quotes: clientQuotesApi,
  clientOffers: clientOffersApi,
  clientsOrders: clientsOrdersApi,
  documentCodeTemplates: documentCodeTemplatesApi,
  revisionCodeTemplate: revisionCodeTemplateApi,
  invoices: invoicesApi,
  suppliers: suppliersApi,
  supplierQuotes: supplierQuotesApi,
  supplierOrders: supplierOrdersApi,
  supplierInvoices: supplierInvoicesApi,
  notifications: notificationsApi,
  workUnits: workUnitsApi,
  views: viewsApi,
  webhooks: webhooksApi,
  settings: settingsApi,
  generalSettings: generalSettingsApi,
  email: emailApi,
  roles: rolesApi,
  logs: logsApi,
  getApiBase,
};
