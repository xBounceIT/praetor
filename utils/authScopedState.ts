// Auth-scoped state lives on App.tsx and must be reset on login/logout so
// stale data from a previous session never bleeds into the next one. The
// helper below iterates a typed setter map so adding a new piece of
// auth-scoped state forces a compile error (via the `Record` below) until
// the App.tsx setters map registers it — instead of silently leaking on
// the next login/logout.
//
// Mirrors `utils/moduleScopedState.ts`, which solves the equivalent
// problem for module-navigation transitions.

export type AuthScopedStateKey =
  | 'hasLoadedGeneralSettings'
  | 'generalSettings'
  | 'hasLoadedEmailConfig'
  | 'emailConfig'
  | 'hasLoadedSsoProviders'
  | 'ssoProviders'
  | 'hasLoadedRoles'
  | 'roles'
  | 'users'
  | 'clients'
  | 'projects'
  | 'projectTasks'
  | 'resales'
  | 'resaleCategories'
  | 'resaleOrderOptions'
  | 'products'
  | 'quoteCommunicationChannels'
  | 'quotes'
  | 'clientOffers'
  | 'clientsOrders'
  | 'invoices'
  | 'suppliers'
  | 'supplierQuotes'
  | 'supplierOrders'
  | 'supplierInvoices'
  | 'entries'
  | 'workUnits'
  | 'responsibleUserOptions'
  | 'viewingUserCatalogState';

export const ALL_AUTH_SCOPED_KEYS: readonly AuthScopedStateKey[] = [
  'hasLoadedGeneralSettings',
  'generalSettings',
  'hasLoadedEmailConfig',
  'emailConfig',
  'hasLoadedSsoProviders',
  'ssoProviders',
  'hasLoadedRoles',
  'roles',
  'users',
  'clients',
  'projects',
  'projectTasks',
  'resales',
  'resaleCategories',
  'resaleOrderOptions',
  'products',
  'quoteCommunicationChannels',
  'quotes',
  'clientOffers',
  'clientsOrders',
  'invoices',
  'suppliers',
  'supplierQuotes',
  'supplierOrders',
  'supplierInvoices',
  'entries',
  'workUnits',
  'responsibleUserOptions',
  'viewingUserCatalogState',
];

// `Record` (not `Partial`) so a new union member that lacks a registered
// setter is a compile error — the entire point of the refactor.
export type AuthScopedStateResetters = Record<AuthScopedStateKey, () => void>;

export function clearAuthScopedState(resetters: AuthScopedStateResetters): void {
  for (const key of ALL_AUTH_SCOPED_KEYS) {
    resetters[key]();
  }
}

export function bindAuthScopedSetter<Scope, Value>(
  activeScope: { readonly current: Scope },
  scope: Scope,
  set: (value: Value) => void,
): (value: Value) => void {
  return (value) => {
    if (activeScope.current === scope) set(value);
  };
}
