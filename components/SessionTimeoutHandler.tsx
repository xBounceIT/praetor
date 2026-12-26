import { Clock, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import api from '../services/api';
import { getAbsoluteSessionExpiry, getSessionExpiry } from '../services/api/client';
import type { SessionEndReason } from '../types';
import { getSessionTimeoutThresholds } from '../utils/sessionTimeout';

const INTERACTION_EVENTS = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'] as const;
const ACTIVITY_INTERVAL_MS = 30_000;

export interface SessionTimeoutHandlerProps {
  onLogout: (reason?: SessionEndReason) => void;
  warnAfterMs?: number;
  logoutAfterMs?: number;
  absoluteSessionExpiresAtMs?: number | null;
  sessionIdleTimeoutMinutes?: number;
  expiryProvider?: () => number | null;
}

const SessionTimeoutHandler: React.FC<SessionTimeoutHandlerProps> = ({
  onLogout,
  warnAfterMs = 20 * 60 * 1000,
  logoutAfterMs = 30 * 60 * 1000,
  absoluteSessionExpiresAtMs = null,
  sessionIdleTimeoutMinutes,
  expiryProvider = getSessionExpiry,
}) => {
  const { t } = useTranslation('auth');
  const [warning, setWarning] = useState<SessionEndReason | null>(null);
  const showWarning = warning !== null;
  const dismissedExpiry = useRef<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const warningTimerRef = useRef<NodeJS.Timeout | null>(null);
  const logoutTimerRef = useRef<NodeJS.Timeout | null>(null);
  const showWarningRef = useRef(false);
  const lastActivitySentAtRef = useRef(0);
  const resetTimersRef = useRef<() => void>(() => {});
  const onLogoutRef = useRef(onLogout);

  useEffect(() => {
    showWarningRef.current = showWarning;
  }, [showWarning]);

  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  const resolveThresholds = useCallback(() => {
    if (sessionIdleTimeoutMinutes === undefined) {
      return { warnAfterMs, logoutAfterMs, absoluteSessionExpiresAtMs };
    }
    return getSessionTimeoutThresholds(sessionIdleTimeoutMinutes, expiryProvider());
  }, [
    absoluteSessionExpiresAtMs,
    logoutAfterMs,
    sessionIdleTimeoutMinutes,
    expiryProvider,
    warnAfterMs,
  ]);

  const resetTimers = useCallback(() => {
    setWarning(null);

    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);

    const thresholds = resolveThresholds();
    const deadline = thresholds.absoluteSessionExpiresAtMs;
    const remaining = deadline === null ? Infinity : Math.max(0, deadline - Date.now());
    const effectiveLogoutAfterMs = Math.min(thresholds.logoutAfterMs, remaining);
    const warningLeadMs = Math.max(0, thresholds.logoutAfterMs - thresholds.warnAfterMs);
    const effectiveWarnAfterMs = Math.max(0, effectiveLogoutAfterMs - warningLeadMs);

    // The server reports both limits. Only the earlier deadline drives the timers.
    const absolute =
      sessionIdleTimeoutMinutes === undefined
        ? absoluteSessionExpiresAtMs
        : getAbsoluteSessionExpiry();
    const reason =
      remaining <= thresholds.logoutAfterMs && deadline === absolute ? 'expired' : 'inactivity';
    if (reason === 'inactivity' || dismissedExpiry.current !== deadline) {
      warningTimerRef.current = setTimeout(() => setWarning(reason), effectiveWarnAfterMs);
    }
    logoutTimerRef.current = setTimeout(() => onLogoutRef.current(reason), effectiveLogoutAfterMs);
  }, [absoluteSessionExpiresAtMs, resolveThresholds, sessionIdleTimeoutMinutes]);

  const clearTimers = useCallback(() => {
    const warningTimer = warningTimerRef.current;
    const logoutTimer = logoutTimerRef.current;
    if (warningTimer) clearTimeout(warningTimer);
    if (logoutTimer) clearTimeout(logoutTimer);
    warningTimerRef.current = null;
    logoutTimerRef.current = null;
  }, []);

  useEffect(() => {
    resetTimersRef.current = resetTimers;
    resetTimers();
  }, [resetTimers]);

  useEffect(() => {
    const handleExpiryUpdate = () => resetTimersRef.current();
    const handleInteraction = () => {
      const now = Date.now();
      if (showWarningRef.current || now - lastActivitySentAtRef.current < ACTIVITY_INTERVAL_MS)
        return;
      lastActivitySentAtRef.current = now;
      void api.auth.recordActivity().catch(() => {
        // The authorized request reports revocation through the shared client.
        // A transient failure leaves the existing warning and expiry timers in place.
      });
    };
    window.addEventListener('praetor-session-expiry', handleExpiryUpdate);
    for (const event of INTERACTION_EVENTS) {
      window.addEventListener(event, handleInteraction, { passive: true });
    }
    return () => {
      window.removeEventListener('praetor-session-expiry', handleExpiryUpdate);
      for (const event of INTERACTION_EVENTS) {
        window.removeEventListener(event, handleInteraction);
      }
      clearTimers();
    };
  }, [clearTimers]);

  const handleStayLoggedIn = async () => {
    if (warning === 'expired') {
      dismissedExpiry.current = resolveThresholds().absoluteSessionExpiresAtMs;
      setWarning(null);
      return;
    }
    setIsRefreshing(true);
    try {
      await api.auth.recordActivity();
      resetTimers();
    } catch (err) {
      console.error('Failed to extend session:', err);
      onLogoutRef.current('expired');
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <Dialog open={showWarning}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[100] bg-black/60 backdrop-blur-sm"
        className="z-[101] gap-0 overflow-hidden p-0 sm:max-w-md"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <div className="border-b border-border bg-muted/40 px-6 py-5">
          <DialogHeader className="gap-0 text-left">
            <div className="flex items-start gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                <Clock className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base leading-6">
                  {t('sessionTimeout.title')}
                </DialogTitle>
                <DialogDescription className="mt-1 leading-6">
                  {warning === 'expired'
                    ? t('sessionTimeout.absoluteMessage')
                    : t('sessionTimeout.message')}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="px-6 py-5">
          <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t('sessionTimeout.secure')}</span>
          </div>
        </div>

        <DialogFooter className="flex-col border-t border-border bg-muted/20 px-6 py-4 sm:flex-row">
          <Button type="button" onClick={handleStayLoggedIn} disabled={isRefreshing}>
            {isRefreshing ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <ShieldCheck data-icon="inline-start" />
            )}
            {warning === 'expired'
              ? t('sessionTimeout.continue')
              : t('sessionTimeout.stayLoggedIn')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onLogoutRef.current()}>
            <LogOut data-icon="inline-start" />
            {t('sessionTimeout.logout')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default SessionTimeoutHandler;
