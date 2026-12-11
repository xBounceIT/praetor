import { describe, expect, mock, test } from 'bun:test';
import {
  ALL_AUTH_SCOPED_KEYS,
  type AuthScopedStateKey,
  type AuthScopedStateResetters,
  bindAuthScopedSetter,
  clearAuthScopedState,
} from '../../utils/authScopedState';

const EXPECTED_KEYS: readonly AuthScopedStateKey[] = [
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

const buildResetters = (recorder: (key: AuthScopedStateKey) => void): AuthScopedStateResetters => {
  const entries = EXPECTED_KEYS.map((key) => [key, () => recorder(key)] as const);
  return Object.fromEntries(entries) as AuthScopedStateResetters;
};

// Every registered key must have a resetter.
type MissingUser =
  Omit<AuthScopedStateResetters, 'users'> extends AuthScopedStateResetters ? true : false;
const allowsMissingUser: MissingUser = false;
void allowsMissingUser;

describe('authScopedState', () => {
  test('ignores writes from an earlier role and applies writes for the active role', () => {
    const manager = { id: 'user', role: 'manager' };
    const reviewer = { id: 'user', role: 'reviewer' };
    const activeScope = { current: manager };
    const setCount = mock((_count: number) => {});
    const applyManagerCount = bindAuthScopedSetter(activeScope, manager, setCount);

    applyManagerCount(3);
    activeScope.current = reviewer;
    const applyReviewerCount = bindAuthScopedSetter(activeScope, reviewer, setCount);
    applyReviewerCount(0);
    applyManagerCount(2);

    expect(setCount.mock.calls).toEqual([[3], [0]]);
  });

  describe('ALL_AUTH_SCOPED_KEYS', () => {
    test('contains exactly the keys in the AuthScopedStateKey union', () => {
      // If the union grows but the array doesn't (or vice versa), this fails.
      // The Record<...> type elsewhere already catches a missing setter at
      // compile time; this runtime check guards the array/union themselves.
      expect([...ALL_AUTH_SCOPED_KEYS].sort()).toEqual([...EXPECTED_KEYS].sort());
    });

    test('has no duplicate keys', () => {
      expect(new Set(ALL_AUTH_SCOPED_KEYS).size).toBe(ALL_AUTH_SCOPED_KEYS.length);
    });
  });

  describe('clearAuthScopedState', () => {
    test('invokes every registered setter exactly once', () => {
      const calls: AuthScopedStateKey[] = [];
      clearAuthScopedState(buildResetters((key) => calls.push(key)));

      expect(calls.length).toBe(ALL_AUTH_SCOPED_KEYS.length);
      for (const key of ALL_AUTH_SCOPED_KEYS) {
        expect(calls.filter((k) => k === key).length).toBe(1);
      }
    });
  });
});
