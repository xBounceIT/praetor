import { beforeEach, expect, mock, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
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
const getSettings = mock(async () => ({ fullName: user.name, email: '', language: 'en' }));

mock.module('../../services/api', () => ({
  default: {
    auth: { me: () => me(), logout: () => logout(), switchRole: (id: string) => switchRole(id) },
    settings: { get: () => getSettings() },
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
  getSettings.mockClear();
});

test('restores a browser session by asking for the current Praetor user', async () => {
  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.currentUser).toEqual(user);
  expect(getSettings).toHaveBeenCalledTimes(1);
});

test('shows sign-in for an unauthenticated browser', async () => {
  me.mockRejectedValue(new ApiErrorStub('Authentication required', 401));
  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.currentUser).toBeNull();
  expect(result.current.serverUnreachable).toBe(false);
  expect(getSettings).not.toHaveBeenCalled();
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
