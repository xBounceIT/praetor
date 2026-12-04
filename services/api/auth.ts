import { ssoClient } from '@better-auth/sso/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import QRCode from 'qrcode';
import type { PublicSsoProvider, User } from '../../types';
import { ApiError, fetchApi } from './client';

const auth = createAuthClient({
  basePath: '/api/auth',
  plugins: [twoFactorClient(), ssoClient()],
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
  login: async (email: string, password: string) => {
    const result = await fromAuth(
      auth.signIn.email({ email: email.trim().toLowerCase(), password }),
    );
    return {
      twoFactorRequired: 'twoFactorRedirect' in result && result.twoFactorRedirect === true,
    };
  },
  listProviders: () => fetchApi<PublicSsoProvider[]>('/auth/providers'),
  signInWithSso: (providerId: string) =>
    fromAuth(auth.signIn.sso({ providerId, callbackURL: '/', errorCallbackURL: '/?ssoError=1' })),
  verifyTwoFactor: async (code: string, backupCode: boolean) => {
    if (backupCode) {
      await fromAuth(auth.twoFactor.verifyBackupCode({ code }));
    } else {
      await fromAuth(auth.twoFactor.verifyTotp({ code }));
    }
  },
  totpSetup: async (password: string) => {
    const result = await fromAuth(auth.twoFactor.enable({ password }));
    if (result.method !== 'totp') throw new ApiError('Authenticator setup was unavailable', 500);
    return {
      secret: new URL(result.totpURI).searchParams.get('secret') ?? '',
      otpauthUri: result.totpURI,
      qrDataUri: await QRCode.toDataURL(result.totpURI, { margin: 2 }),
      backupCodes: result.backupCodes,
    };
  },
  totpConfirm: (code: string) => fromAuth(auth.twoFactor.verifyTotp({ code })),
  totpDisable: (password: string, code: string) =>
    fromAuth(auth.$fetch('/two-factor/disable', { method: 'POST', body: { password, code } })),
  regenerateTotpBackupCodes: (password: string, code: string) =>
    fromAuth(
      auth.$fetch<{ backupCodes: string[] }>('/two-factor/generate-backup-codes', {
        method: 'POST',
        body: { password, code },
      }),
    ),
  getTotpStatus: () =>
    fetchApi<{
      enabled: boolean;
      applicable: boolean;
      featureEnabled: boolean;
      required: boolean;
    }>('/auth/mfa-policy'),
  updatePassword: (currentPassword: string, newPassword: string) =>
    fromAuth(auth.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })),
  me: () => fetchApi<User>('/auth/me'),
  recordActivity: () => fetchApi<void>('/auth/activity', { method: 'POST' }),
  switchRole: (roleId: string) =>
    fetchApi<User>('/auth/switch-role', {
      method: 'POST',
      body: JSON.stringify({ roleId }),
    }),
  logout: () => fromAuth(auth.signOut()),
};
