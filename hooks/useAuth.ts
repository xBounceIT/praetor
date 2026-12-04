import { useCallback, useEffect, useRef, useState } from 'react';
import api, { ApiError, type Settings } from '../services/api';
import { clearSessionExpiry } from '../services/api/client';
import type { LogoutNotice, User } from '../types';
import { applyLanguagePreference } from '../utils/language';
import { isTransientError, RETRY_DELAYS_MS } from '../utils/retry';

const DEFAULT_SETTINGS: Settings = {
  fullName: '',
  email: '',
  language: 'auto',
};

export const AUTH_CHECK_RETRY_DELAYS_MS = RETRY_DELAYS_MS;

const isAuthRejection = (err: unknown): boolean =>
  err instanceof ApiError && (err.status === 401 || err.status === 403);

export type UseAuthOptions = {
  onLogin?: (user: User) => void;
  onLogout?: (reason: 'inactivity' | null) => void;
  retryDelaysMs?: number[];
};

export function useAuth(opts: UseAuthOptions = {}) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [logoutReason, setLogoutReason] = useState<LogoutNotice | null>(null);
  const [enrollmentRequired, setEnrollmentRequired] = useState(false);
  const [userSettings, setUserSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [serverUnreachable, setServerUnreachable] = useState(false);

  const onLoginRef = useRef(opts.onLogin);
  const onLogoutRef = useRef(opts.onLogout);
  const logoutAttemptRef = useRef(0);
  const logoutStartedRef = useRef(false);
  const retryDelaysRef = useRef(opts.retryDelaysMs ?? AUTH_CHECK_RETRY_DELAYS_MS);
  // Tie the ref-sync effect to the callback identities so we don't burn a
  // commit re-running it after every parent render. Consumers that pass stable
  // (memoized) callbacks now pay this cost zero extra times.
  useEffect(() => {
    onLoginRef.current = opts.onLogin;
    onLogoutRef.current = opts.onLogout;
  }, [opts.onLogin, opts.onLogout]);

  const loadUserSettings = useCallback(async () => {
    try {
      const settings = await api.settings.get();
      setUserSettings(settings);
      applyLanguagePreference(settings.language);
    } catch {
      // Settings may not exist yet for a fresh user - non-fatal.
    }
  }, []);

  const dismissServerUnreachable = useCallback(() => {
    setServerUnreachable(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let cancelPendingRetry: (() => void) | null = null;
    const delays = retryDelaysRef.current;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          cancelPendingRetry = null;
          resolve();
        };
        const timer = setTimeout(finish, ms);
        cancelPendingRetry = () => {
          clearTimeout(timer);
          finish();
        };
      });
    const checkAuth = async () => {
      let attempt = 0;
      while (!cancelled) {
        try {
          const user = await api.auth.me();
          if (cancelled) return;
          setCurrentUser(user);
          setServerUnreachable(false);
          await loadUserSettings();
          break;
        } catch (err) {
          if (cancelled) return;
          if (isAuthRejection(err)) {
            setEnrollmentRequired(
              err instanceof ApiError && err.errorCode === 'totp_enrollment_required',
            );
            setServerUnreachable(false);
            break;
          }
          if (!isTransientError(err) || attempt >= delays.length) {
            console.error('Initial auth check failed:', err);
            setServerUnreachable(true);
            break;
          }
          await sleep(delays[attempt]);
          attempt += 1;
        }
      }

      if (!cancelled) setIsLoading(false);
    };
    checkAuth();
    return () => {
      cancelled = true;
      cancelPendingRetry?.();
    };
  }, [loadUserSettings]);

  const login = useCallback(
    async (user: User) => {
      // Invalidate any slow response from an earlier logout. It must not redirect or surface
      // a stale warning after the user has already established a new session.
      logoutAttemptRef.current += 1;
      logoutStartedRef.current = false;
      setLogoutReason(null);
      setEnrollmentRequired(false);
      // Run the consumer's reset BEFORE flipping currentUser so any effects keyed on
      // currentUser see the cleaned auth-scoped state in the same render batch - otherwise
      // a login or role-switch can briefly resurface the previous session's data.
      onLoginRef.current?.(user);
      // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- Async login callback queues state after external cleanup; it is not an updater function.
      setCurrentUser(user);
      await loadUserSettings();
    },
    [loadUserSettings],
  );

  const logout = useCallback((reason?: 'inactivity') => {
    if (logoutStartedRef.current) return;
    logoutStartedRef.current = true;
    const logoutAttempt = ++logoutAttemptRef.current;
    void (async () => {
      let finalReason: LogoutNotice | null = reason ?? null;
      try {
        await api.auth.logout();
      } catch {
        finalReason = 'logout-incomplete';
      }
      if (logoutAttemptRef.current !== logoutAttempt) return;
      clearSessionExpiry();
      logoutStartedRef.current = false;
      setEnrollmentRequired(false);
      setCurrentUser(null);
      setLogoutReason(finalReason);
      onLogoutRef.current?.(reason ?? null);
    })();
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const sessionEnded = (event: Event) => {
      const code = (event as CustomEvent<string>).detail;
      clearSessionExpiry();
      setCurrentUser(null);
      setEnrollmentRequired(code === 'totp_enrollment_required');
      const reason = code === 'session_expired' ? 'inactivity' : null;
      setLogoutReason(reason);
      onLogoutRef.current?.(reason);
    };
    window.addEventListener('praetor-session-ended', sessionEnded);
    return () => window.removeEventListener('praetor-session-ended', sessionEnded);
  }, [currentUser]);

  const clearLogoutReason = useCallback(() => {
    setLogoutReason(null);
  }, []);

  const switchRole = useCallback(
    async (roleId: string) => {
      await login(await api.auth.switchRole(roleId));
    },
    [login],
  );

  return {
    currentUser,
    enrollmentRequired,
    setCurrentUser,
    isAuthenticated: currentUser !== null,
    isLoading,
    logoutReason,
    clearLogoutReason,
    userSettings,
    setUserSettings,
    login,
    logout,
    switchRole,
    serverUnreachable,
    dismissServerUnreachable,
  };
}
