import { ssoClient } from '@better-auth/sso/client';
import { createAuthClient } from 'better-auth/react';
import type { PublicSsoProvider, User } from '../../types';
import { ApiError, fetchApi, rotateSession } from './client';

const auth = createAuthClient({
  basePath: '/api/auth',
  plugins: [ssoClient()],
  fetchOptions: { timeout: 30_000 },
});

const fromAuth = async <T>(
  result: Promise<{
    data: T | null;
    error: { message?: string; status: number; code?: string } | null;
  }>,
) => {
  const { data, error } = await result;
  if (error)
    throw new ApiError(error.message ?? 'Authentication failed', error.status, false, error.code);
  if (!data) throw new ApiError('Authentication response was empty', 500);
  return data;
};

export const authApi = {
  login: (email: string, password: string) =>
    fromAuth(auth.signIn.email({ email: email.trim().toLowerCase(), password })),
  listProviders: () => fetchApi<PublicSsoProvider[]>('/auth/providers'),
  signInWithSso: (providerId: string) =>
    fromAuth(auth.signIn.sso({ providerId, callbackURL: '/', errorCallbackURL: '/?ssoError=1' })),
  updatePassword: (currentPassword: string, newPassword: string) =>
    rotateSession(() =>
      fromAuth(auth.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })),
    ),
  me: () => fetchApi<User>('/auth/me'),
  recordActivity: () => fetchApi<void>('/auth/activity', { method: 'POST' }),
  switchRole: (roleId: string) =>
    fetchApi<User>('/auth/switch-role', {
      method: 'POST',
      body: JSON.stringify({ roleId }),
    }),
  logout: () => fromAuth(auth.signOut()),
};
