import { beforeEach, expect, mock, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Settings } from '../../services/api/contracts';
import type { User } from '../../types';
import { ApiErrorStub } from '../helpers/apiErrorStub';

const user: User = {
  id: 'u1',
  name: 'Test User',
  username: 'test',
  role: 'user',
  avatarInitials: 'TU',
};
const me = mock(async () => user);
const switchRole = mock(async (_id: string) => user);
const logout = mock(async () => {});
const settings: Settings = { fullName: user.name, email: '', language: 'en' };
const getSettings = mock(async () => settings);
const updateSettings = mock<(_patch: Partial<Settings>) => Promise<Settings>>();

mock.module('../../services/api', () => ({
  default: {
    auth: { me: () => me(), logout: () => logout(), switchRole: (id: string) => switchRole(id) },
    settings: {
      get: () => getSettings(),
      update: (patch: Partial<Settings>) => updateSettings(patch),
    },
  },
  ApiError: ApiErrorStub,
}));

const { useAuth } = await import('../../hooks/useAuth');

beforeEach(() => {
  me.mockReset();
  me.mockResolvedValue(user);
  switchRole.mockReset();
  switchRole.mockResolvedValue(user);
  logout.mockReset();
  logout.mockResolvedValue(undefined);
  getSettings.mockReset();
  getSettings.mockResolvedValue(settings);
  updateSettings.mockReset();
});

test('a settings response after unmount cannot overwrite the active language', async () => {
  const pending = Promise.withResolvers<Settings>();
  getSettings.mockReturnValueOnce(pending.promise);
  const { unmount } = renderHook(() => useAuth());
  await waitFor(() => expect(getSettings).toHaveBeenCalled());
  unmount();
  localStorage.setItem('i18nextLng', 'en');
  try {
    await act(async () => {
      pending.resolve({ ...settings, language: 'it' });
      await pending.promise;
    });
    expect(localStorage.getItem('i18nextLng')).toBe('en');
  } finally {
    localStorage.removeItem('i18nextLng');
  }
});

test('restores a browser session by asking for the current Praetor user', async () => {
  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.currentUser).toEqual(user);
  expect(result.current.allowAutoSso).toBe(false);
  expect(getSettings).toHaveBeenCalledTimes(1);
});

test('shows sign-in for an unauthenticated browser', async () => {
  me.mockRejectedValue(new ApiErrorStub('Authentication required', 401));
  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.currentUser).toBeNull();
  expect(result.current.serverUnreachable).toBe(false);
  expect(getSettings).not.toHaveBeenCalled();
  expect(result.current.allowAutoSso).toBe(true);
  await act(() => result.current.login(user));
  act(() => result.current.logout());
  await waitFor(() => expect(result.current.currentUser).toBeNull());
  expect(result.current.allowAutoSso).toBe(false);
});

test.each([
  new ApiErrorStub('Expired', 401, false, 'session_expired'),
  new ApiErrorStub('Revoked', 401, false, 'session_revoked'),
  new ApiErrorStub('Disabled', 403, false, 'account_disabled'),
  new ApiErrorStub('Forbidden', 403),
  new ApiErrorStub('Unavailable', 503),
])('never starts automatic SSO for a failed or rejected session check: %s', async (failure) => {
  me.mockRejectedValue(failure);
  const { result } = renderHook(() => useAuth({ retryDelaysMs: [] }));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.allowAutoSso).toBe(false);
});

test('retries a transient session check and restores the user', async () => {
  me.mockRejectedValueOnce(new ApiErrorStub('Server unavailable', 503));
  const { result } = renderHook(() => useAuth({ retryDelaysMs: [1] }));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(me).toHaveBeenCalledTimes(2);
  expect(result.current.currentUser).toEqual(user);
});

test('calls the server to sign out and clears the active user', async () => {
  const onLogout = mock();
  const { result } = renderHook(() => useAuth({ onLogout }));
  await waitFor(() => expect(result.current.currentUser).toEqual(user));
  act(() => result.current.logout('inactivity'));
  await waitFor(() => expect(result.current.currentUser).toBeNull());
  expect(logout).toHaveBeenCalledTimes(1);
  expect(onLogout).toHaveBeenCalledWith('inactivity');
});

test('role switching uses the returned Praetor role and clears auth-scoped state', async () => {
  const reviewer = { ...user, role: 'reviewer' };
  switchRole.mockResolvedValue(reviewer);
  const onLogin = mock();
  const { result } = renderHook(() => useAuth({ onLogin }));
  await waitFor(() => expect(result.current.currentUser).toEqual(user));
  await act(() => result.current.switchRole('reviewer'));
  expect(result.current.currentUser).toEqual(reviewer);
  expect(onLogin).toHaveBeenCalledWith(reviewer);
});

test('a role switch for the same account retains its settings and in-flight preference save', async () => {
  const reviewer = { ...user, role: 'reviewer' };
  switchRole.mockResolvedValue(reviewer);
  getSettings.mockResolvedValueOnce({ ...settings, defaultTableRowsPerPage: 20 });
  getSettings.mockRejectedValueOnce(new ApiErrorStub('Server unavailable', 503));
  const { promise, resolve } = Promise.withResolvers<Settings>();
  updateSettings.mockReturnValueOnce(promise);

  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  const save = result.current.updateUserSettings({ defaultTableRowsPerPage: 50 });

  await act(() => result.current.switchRole('reviewer'));
  expect(result.current.currentUser).toEqual(reviewer);
  expect(result.current.userSettings.defaultTableRowsPerPage).toBe(20);
  await act(async () => {
    resolve({ ...settings, defaultTableRowsPerPage: 50 });
    await save;
  });
  expect(result.current.userSettings.defaultTableRowsPerPage).toBe(50);
});

test('ignores a pending settings save when another account signs in', async () => {
  const otherUser = { ...user, id: 'u2', name: 'Another User' };
  const otherSettings = { ...settings, fullName: otherUser.name, defaultTableRowsPerPage: null };
  getSettings.mockResolvedValueOnce({ ...settings, defaultTableRowsPerPage: 20 });
  getSettings.mockResolvedValueOnce(otherSettings);
  const { promise, resolve } = Promise.withResolvers<Settings>();
  updateSettings.mockReturnValueOnce(promise);

  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.userSettings.defaultTableRowsPerPage).toBe(20);

  const pending = result.current.updateUserSettings({ defaultTableRowsPerPage: 50 });
  await act(() => result.current.login(otherUser));
  await act(async () => {
    resolve({ ...settings, defaultTableRowsPerPage: 50 });
    await pending;
  });
  expect(result.current.userSettings).toEqual(otherSettings);
});

test('ignores a late role switch from a previous account', async () => {
  const otherUser = { ...user, id: 'u2', name: 'Another User' };
  const otherSettings = {
    ...settings,
    fullName: otherUser.name,
    defaultTableRowsPerPage: 5 as const,
  };
  getSettings.mockResolvedValueOnce(settings);
  getSettings.mockResolvedValueOnce(otherSettings);
  const { promise, resolve } = Promise.withResolvers<User>();
  switchRole.mockReturnValueOnce(promise);

  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  const pending = result.current.switchRole('reviewer');
  await act(() => result.current.login(otherUser));
  await act(async () => {
    resolve({ ...user, role: 'reviewer' });
    await pending;
  });
  expect(result.current.currentUser).toEqual(otherUser);
  expect(result.current.userSettings).toEqual(otherSettings);
});
