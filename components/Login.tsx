import { zodResolver } from '@hookform/resolvers/zod';
import { REGEXP_ONLY_DIGITS } from 'input-otp';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  TriangleAlert,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Controller, type UseFormReturn, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Separator } from '@/components/ui/separator';
import { getShadcnThemeClassName, useBrowserTheme } from '@/components/ui/use-shadcn-theme';
import { cn } from '@/lib/utils';
import type { ResolvedTheme } from '@/utils/theme';
import api, { ApiError } from '../services/api';
import type { LogoutNotice, PublicSsoProvider, User } from '../types';
import { initialLoginUiState, loginUiReducer } from './loginUiReducer';
import TotpSetupWizard, { type TotpSetupResult } from './TotpSetupWizard';

export interface LoginProps {
  onLogin: (user: User) => void;
  enrollmentRequired?: boolean;
  logoutReason?: LogoutNotice | null;
  onClearLogoutReason?: () => void;
  serverUnreachable?: boolean;
  onDismissServerUnreachable?: () => void;
  companyName?: string | null;
  logoUrl?: string | null;
}

interface LoginFormValues {
  email: string;
  password: string;
}

const OTP_LENGTH = 6;

// Faint dotted-grid overlay from the shadcn login-02 block; driven by the theme's
// `--card-foreground` token so it adapts to every theme.
const gridOverlayStyle: React.CSSProperties = {
  backgroundImage: `
    linear-gradient(to right, color-mix(in srgb, var(--card-foreground) 8%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in srgb, var(--card-foreground) 8%, transparent) 1px, transparent 1px)
  `,
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 0',
  maskImage: `
    repeating-linear-gradient(to right, black 0px, black 3px, transparent 3px, transparent 8px),
    repeating-linear-gradient(to bottom, black 0px, black 3px, transparent 3px, transparent 8px),
    radial-gradient(ellipse 70% 50% at 50% 0%, #000 60%, transparent 100%)
  `,
  WebkitMaskImage: `
    repeating-linear-gradient(to right, black 0px, black 3px, transparent 3px, transparent 8px),
    repeating-linear-gradient(to bottom, black 0px, black 3px, transparent 3px, transparent 8px),
    radial-gradient(ellipse 70% 50% at 50% 0%, #000 60%, transparent 100%)
  `,
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
};

const Login: React.FC<LoginProps> = ({
  onLogin,
  enrollmentRequired,
  logoutReason,
  onClearLogoutReason,
  serverUnreachable,
  onDismissServerUnreachable,
  companyName,
  logoUrl,
}) => {
  const { t } = useTranslation(['auth', 'common', 'notifications']);
  // The login screen follows the OS/browser color scheme rather than any saved
  // user preference — the signed-in user isn't known yet at this point.
  const browserTheme = useBrowserTheme();
  // In dark mode the page sits on pure black and the multi-color logo is flattened
  // to solid white (`brightness-0` blacks every pixel, `invert` flips it to white)
  // so it reads cleanly on the dark card. Light mode keeps the original artwork.
  const isDark = browserTheme === 'dark';
  const [
    {
      showPassword,
      error,
      isLoading,
      ssoProviders,
      failedLogoUrl,
      phase,
      totpCode,
      useBackupCode,
      totpError,
      verifyingTotp,
    },
    dispatchLoginUi,
  ] = useReducer(loginUiReducer, initialLoginUiState, (state) =>
    enrollmentRequired ? { ...state, phase: 'enroll' as const } : state,
  );
  // Fall back to the bundled logo if a custom logoUrl fails to load (the server returns 404 for a
  // logo whose file is missing on disk). Tracking the failed URL (vs a boolean + reset effect)
  // retries automatically when logoUrl changes and can't loop on a failing fallback.
  const usingCustomLogo = Boolean(logoUrl) && logoUrl !== failedLogoUrl;
  const resolvedLogoUrl = logoUrl && logoUrl !== failedLogoUrl ? logoUrl : '/praetor-logo.png';

  const pendingRef = useRef<User | null>(null);
  const [enrollmentPassword, setEnrollmentPassword] = useState('');
  const [confirmedPassword, setConfirmedPassword] = useState('');

  const formSchema = useMemo(
    () =>
      z.object({
        email: z.email(t('common:validation.invalidEmail')),
        password: z.string().min(1, t('common:validation.passwordRequired')),
      }),
    [t],
  );

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', password: '' },
  });

  const busy = isLoading || form.formState.isSubmitting;

  useEffect(() => {
    let cancelled = false;
    const url = new URL(window.location.href);
    if (url.searchParams.has('ssoError')) {
      dispatchLoginUi({ type: 'setError', error: t('auth:admin.sso.loginErrors.generic') });
      url.searchParams.delete('ssoError');
      url.searchParams.delete('error');
      url.searchParams.delete('error_description');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }

    void api.auth
      .listProviders()
      .then((providers) => {
        if (!cancelled) dispatchLoginUi({ type: 'setSsoProviders', providers });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [t]);

  const finishSignIn = async (password?: string) => {
    try {
      onLogin(await api.auth.me());
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'totp_enrollment_required') {
        pendingRef.current = null;
        setConfirmedPassword(password ?? '');
        dispatchLoginUi({ type: 'beginEnrollment' });
        return;
      }
      throw err;
    }
  };

  const submitLogin = form.handleSubmit(async ({ email, password }) => {
    try {
      const result = await api.auth.login(email, password);
      form.resetField('password');
      if (result.twoFactorRequired) {
        dispatchLoginUi({ type: 'beginTotpChallenge' });
        return;
      }
      await finishSignIn(password);
    } catch (err) {
      dispatchLoginUi({
        type: 'setError',
        error: (err as Error).message || t('auth:login.errors.invalidCredentials'),
      });
    }
  });

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    dispatchLoginUi({ type: 'setError', error: '' });
    void submitLogin(e);
  };

  const resetToCredentials = async () => {
    pendingRef.current = null;
    setEnrollmentPassword('');
    setConfirmedPassword('');
    if (phase === 'enroll') {
      try {
        await api.auth.logout();
      } catch {
        dispatchLoginUi({
          type: 'resetCredentials',
          error: t('auth:session.logoutIncompleteMessage'),
        });
        return;
      }
    }
    dispatchLoginUi({ type: 'resetCredentials', error: '' });
  };

  const submitTotpChallenge = async (submittedCode: string) => {
    const code = submittedCode.trim();
    if (verifyingTotp || !code) return;
    dispatchLoginUi({ type: 'setVerifyingTotp', verifying: true });
    dispatchLoginUi({ type: 'setTotpError', error: '' });
    try {
      await api.auth.verifyTwoFactor(code, useBackupCode);
      await finishSignIn();
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'INVALID_TWO_FACTOR_COOKIE') {
        dispatchLoginUi({ type: 'resetCredentials', error: t('auth:totpChallenge.expired') });
      } else {
        dispatchLoginUi({
          type: 'setTotpError',
          error: (err as Error).message || t('auth:totpChallenge.invalidCode'),
        });
        dispatchLoginUi({ type: 'setTotpCode', code: '' });
      }
    } finally {
      dispatchLoginUi({ type: 'setVerifyingTotp', verifying: false });
    }
  };

  const onTotpSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitTotpChallenge(totpCode);
  };

  // Toggle between the 6-digit authenticator code and a recovery backup code.
  // The two inputs have different shapes, so reset the entry on every switch.
  const toggleBackupCode = () => {
    dispatchLoginUi({ type: 'toggleBackupCode' });
  };

  const handleEnrollConfirm = async (code: string) => {
    await api.auth.totpConfirm(code);
    pendingRef.current = await api.auth.me();
    setEnrollmentPassword('');
  };

  const handleEnrollFinished = () => {
    if (pendingRef.current) onLogin(pendingRef.current);
  };

  const handleSsoLogin = async (provider: PublicSsoProvider) => {
    dispatchLoginUi({ type: 'setError', error: '' });
    dispatchLoginUi({ type: 'setLoading', isLoading: true });
    try {
      await api.auth.signInWithSso(provider.id);
    } catch {
      dispatchLoginUi({ type: 'setError', error: t('auth:admin.sso.loginErrors.generic') });
    } finally {
      dispatchLoginUi({ type: 'setLoading', isLoading: false });
    }
  };

  return (
    <LoginShell browserTheme={browserTheme} isDark={isDark}>
      <LoginLogo
        src={resolvedLogoUrl}
        alt={companyName ? `${companyName} logo` : 'Praetor Logo'}
        isDark={isDark}
        usingCustomLogo={usingCustomLogo}
        onError={() => {
          if (logoUrl) dispatchLoginUi({ type: 'logoFailed', url: logoUrl });
        }}
      />
      <p className="mt-2 text-sm text-muted-foreground">{t('auth:login.title')}</p>

      <LoginStatusAlerts
        logoutReason={logoutReason}
        onClearLogoutReason={onClearLogoutReason}
        serverUnreachable={serverUnreachable}
        onDismissServerUnreachable={onDismissServerUnreachable}
      />

      {phase === 'credentials' && (
        <CredentialsLoginPanel
          form={form}
          ssoProviders={ssoProviders}
          busy={busy}
          showPassword={showPassword}
          error={error}
          onSubmit={onSubmit}
          onSsoLogin={handleSsoLogin}
          onTogglePassword={() => dispatchLoginUi({ type: 'togglePassword' })}
        />
      )}

      {phase === 'totp' && (
        <TotpChallengePanel
          totpCode={totpCode}
          useBackupCode={useBackupCode}
          totpError={totpError}
          verifyingTotp={verifyingTotp}
          onSubmit={onTotpSubmit}
          onCodeChange={(code) =>
            dispatchLoginUi({
              type: 'setTotpCode',
              code,
              clearError: Boolean(totpError),
            })
          }
          onComplete={(code) => void submitTotpChallenge(code)}
          onToggleBackupCode={toggleBackupCode}
          onBack={() => resetToCredentials()}
        />
      )}

      {phase === 'enroll' && (
        <TotpEnrollmentPanel
          password={confirmedPassword}
          passwordInput={enrollmentPassword}
          onPasswordChange={setEnrollmentPassword}
          onPasswordSubmit={() => setConfirmedPassword(enrollmentPassword)}
          onSetup={() => api.auth.totpSetup(confirmedPassword)}
          onConfirm={handleEnrollConfirm}
          onFinished={handleEnrollFinished}
          onCancel={() => void resetToCredentials()}
        />
      )}
    </LoginShell>
  );
};

interface LoginShellProps {
  browserTheme: ResolvedTheme;
  isDark: boolean;
  children: React.ReactNode;
}

const LoginShell: React.FC<LoginShellProps> = ({ browserTheme, isDark, children }) => (
  <div
    data-shadcn-theme-scope
    data-shadcn-theme={browserTheme}
    className={cn(
      'shadcn-theme-bridge flex min-h-screen items-center justify-center p-4',
      isDark ? 'bg-black' : 'bg-muted/70',
      getShadcnThemeClassName(browserTheme),
    )}
  >
    <div className="relative w-full max-w-md overflow-hidden rounded-xl border bg-card p-8 text-card-foreground shadow-lg">
      <div className="absolute inset-0 -top-px -left-px z-0" style={gridOverlayStyle} />
      <div className="relative isolate flex w-full flex-col items-center">{children}</div>
    </div>
  </div>
);

interface LoginLogoProps {
  src: string;
  alt: string;
  isDark: boolean;
  usingCustomLogo: boolean;
  onError: () => void;
}

const LoginLogo: React.FC<LoginLogoProps> = ({ src, alt, isDark, usingCustomLogo, onError }) => (
  <img
    src={src}
    alt={alt}
    onError={onError}
    // Only the bundled multi-color Praetor logo is flattened to white in dark mode; a
    // custom uploaded logo is shown as-is so its own colors are preserved. If a custom logo
    // fails to load we fall back to the bundled logo, which again gets the dark treatment.
    className={cn('h-24 object-contain', isDark && !usingCustomLogo && 'brightness-0 invert')}
  />
);

interface LoginStatusAlertsProps {
  logoutReason?: LogoutNotice | null;
  onClearLogoutReason?: () => void;
  serverUnreachable?: boolean;
  onDismissServerUnreachable?: () => void;
}

const LoginStatusAlerts: React.FC<LoginStatusAlertsProps> = ({
  logoutReason,
  onClearLogoutReason,
  serverUnreachable,
  onDismissServerUnreachable,
}) => {
  const { t } = useTranslation(['auth', 'common']);

  return (
    <>
      {logoutReason === 'inactivity' && (
        <div className="mt-6 flex w-full items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 animate-in fade-in slide-in-from-top-2">
          <Clock aria-hidden="true" className="size-4 mt-0.5 text-amber-500 dark:text-amber-400" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
              {t('auth:session.expired')}
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {t('auth:session.expiredMessage')}
            </p>
          </div>
          {onClearLogoutReason && (
            <button
              type="button"
              onClick={onClearLogoutReason}
              aria-label={t('common:buttons.close')}
              className="text-amber-400 transition-colors hover:text-amber-600 dark:hover:text-amber-300"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      )}

      {logoutReason === 'logout-incomplete' && (
        <Alert className="mt-6 border-amber-500/30 bg-amber-500/10 pr-12 text-amber-800 animate-in fade-in slide-in-from-top-2 dark:text-amber-300">
          <TriangleAlert />
          <AlertTitle>{t('auth:session.logoutIncompleteTitle')}</AlertTitle>
          <AlertDescription className="text-amber-700 dark:text-amber-400">
            {t('auth:session.logoutIncompleteMessage')}
          </AlertDescription>
          {onClearLogoutReason && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onClearLogoutReason}
              aria-label={t('common:buttons.close')}
              className="absolute top-2 right-2 text-amber-700 hover:bg-amber-500/15 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100"
            >
              <X />
            </Button>
          )}
        </Alert>
      )}

      {serverUnreachable && (
        <div
          role="alert"
          className="mt-6 flex w-full items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 animate-in fade-in slide-in-from-top-2"
        >
          <TriangleAlert
            aria-hidden="true"
            className="size-4 mt-0.5 text-red-500 dark:text-red-400"
          />
          <div className="flex-1">
            <p className="text-sm font-bold text-red-800 dark:text-red-300">
              {t('auth:session.serverUnreachableTitle')}
            </p>
            <p className="text-xs text-red-600 dark:text-red-400">
              {t('auth:session.serverUnreachableMessage')}
            </p>
          </div>
          {onDismissServerUnreachable && (
            <button
              type="button"
              aria-label={t('common:buttons.close')}
              onClick={onDismissServerUnreachable}
              className="text-red-400 transition-colors hover:text-red-600 dark:hover:text-red-300"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      )}
    </>
  );
};

interface CredentialsLoginPanelProps {
  form: UseFormReturn<LoginFormValues>;
  ssoProviders: PublicSsoProvider[];
  busy: boolean;
  showPassword: boolean;
  error: string;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onSsoLogin: (provider: PublicSsoProvider) => void;
  onTogglePassword: () => void;
}

const CredentialsLoginPanel: React.FC<CredentialsLoginPanelProps> = ({
  form,
  ssoProviders,
  busy,
  showPassword,
  error,
  onSubmit,
  onSsoLogin,
  onTogglePassword,
}) => {
  const { t } = useTranslation(['auth', 'common']);

  return (
    <>
      {ssoProviders.length > 0 && (
        <div className="mt-8 w-full space-y-3">
          {ssoProviders.map((provider) => (
            <Button
              key={`${provider.protocol}-${provider.id}`}
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => onSsoLogin(provider)}
              disabled={busy}
            >
              {provider.protocol === 'saml' ? (
                <Building2 aria-hidden="true" />
              ) : (
                <KeyRound aria-hidden="true" />
              )}
              {provider.name}
            </Button>
          ))}
          <div className="flex w-full items-center justify-center overflow-hidden">
            <Separator />
            <span className="px-2 text-sm whitespace-nowrap text-muted-foreground">
              {t('auth:login.orPassword', 'or use password')}
            </span>
            <Separator />
          </div>
        </div>
      )}

      <form
        onSubmit={onSubmit}
        className={`w-full space-y-5 ${ssoProviders.length > 0 ? 'mt-0' : 'mt-8'}`}
      >
        <Controller
          control={form.control}
          name="email"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t('common:labels.email')}
              </FieldLabel>
              <Input
                {...field}
                type="email"
                autoComplete="username"
                aria-invalid={fieldState.invalid}
                placeholder={t('common:labels.email')}
                aria-label={t('common:labels.email')}
                disabled={busy}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <Controller
          control={form.control}
          name="password"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t('common:labels.password')}
              </FieldLabel>
              <div className="relative">
                <Input
                  {...field}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-invalid={fieldState.invalid}
                  className="pr-9"
                  placeholder={t('auth:login.password')}
                  aria-label={t('common:labels.password')}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={onTogglePassword}
                  aria-label={t(
                    showPassword ? 'common:labels.hidePassword' : 'common:labels.showPassword',
                  )}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" className="size-4" />
                  ) : (
                    <Eye aria-hidden="true" className="size-4" />
                  )}
                </button>
              </div>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        {error && (
          <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs font-bold text-destructive animate-in fade-in slide-in-from-top-1">
            <AlertCircle aria-hidden="true" className="size-4" />
            {error}
          </div>
        )}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? (
            <>
              <Loader2 aria-hidden="true" className="animate-spin" />
              {t('auth:login.signingIn')}
            </>
          ) : (
            <>
              {t('auth:login.signIn')} <ArrowRight aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </>
  );
};

interface TotpChallengePanelProps {
  totpCode: string;
  useBackupCode: boolean;
  totpError: string;
  verifyingTotp: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onCodeChange: (code: string) => void;
  onComplete: (code: string) => void;
  onToggleBackupCode: () => void;
  onBack: () => void;
}

const TotpChallengePanel: React.FC<TotpChallengePanelProps> = ({
  totpCode,
  useBackupCode,
  totpError,
  verifyingTotp,
  onSubmit,
  onCodeChange,
  onComplete,
  onToggleBackupCode,
  onBack,
}) => {
  const { t } = useTranslation('auth');

  return (
    <div className="mt-8 w-full space-y-5">
      <div className="space-y-1 text-center">
        <h2 className="text-lg font-semibold text-foreground">{t('totpChallenge.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('totpChallenge.description')}</p>
      </div>

      <form onSubmit={onSubmit} className="w-full space-y-5">
        {useBackupCode ? (
          <Field>
            <FieldLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t('totpChallenge.useBackupCode')}
            </FieldLabel>
            <Input
              type="text"
              autoComplete="one-time-code"
              autoFocus
              value={totpCode}
              onChange={(event) => onCodeChange(event.target.value)}
              aria-invalid={totpError ? true : undefined}
              aria-label={t('totpChallenge.useBackupCode')}
              disabled={verifyingTotp}
            />
          </Field>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t('totpChallenge.codeLabel')}
            </span>
            <InputOTP
              maxLength={OTP_LENGTH}
              value={totpCode}
              onChange={onCodeChange}
              onComplete={onComplete}
              pattern={REGEXP_ONLY_DIGITS}
              disabled={verifyingTotp}
              autoFocus
              aria-invalid={totpError ? true : undefined}
              aria-label={t('totpChallenge.codeLabel')}
              containerClassName="justify-center"
            >
              <InputOTPGroup>
                {Array.from({ length: OTP_LENGTH }, (_, index) => (
                  <InputOTPSlot
                    key={index}
                    index={index}
                    aria-invalid={totpError ? true : undefined}
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
        )}

        {totpError && (
          <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs font-bold text-destructive animate-in fade-in slide-in-from-top-1">
            <AlertCircle aria-hidden="true" className="size-4" />
            {totpError}
          </div>
        )}

        <Button
          type="submit"
          className="w-full"
          disabled={
            verifyingTotp ||
            (useBackupCode ? totpCode.trim().length === 0 : totpCode.length !== OTP_LENGTH)
          }
        >
          {verifyingTotp ? (
            <>
              <Loader2 aria-hidden="true" className="animate-spin" />
              {t('totpChallenge.verifying')}
            </>
          ) : (
            t('totpChallenge.verify')
          )}
        </Button>
      </form>

      <div className="flex flex-col items-center gap-3">
        <Button
          type="button"
          variant="link"
          className="h-auto p-0 text-sm"
          onClick={onToggleBackupCode}
          disabled={verifyingTotp}
        >
          {t(useBackupCode ? 'totpChallenge.useAuthenticator' : 'totpChallenge.useBackupCode')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-sm text-muted-foreground"
          onClick={onBack}
          disabled={verifyingTotp}
        >
          <ArrowLeft aria-hidden="true" />
          {t('totpChallenge.back')}
        </Button>
      </div>
    </div>
  );
};

interface TotpEnrollmentPanelProps {
  password: string;
  passwordInput: string;
  onPasswordChange: (value: string) => void;
  onPasswordSubmit: () => void;
  onSetup: () => Promise<TotpSetupResult>;
  onConfirm: (code: string) => Promise<void>;
  onFinished: () => void;
  onCancel: () => void;
}

const TotpEnrollmentPanel: React.FC<TotpEnrollmentPanelProps> = ({
  password,
  passwordInput,
  onPasswordChange,
  onPasswordSubmit,
  onSetup,
  onConfirm,
  onFinished,
  onCancel,
}) => {
  const { t } = useTranslation('auth');

  return (
    <div className="mt-8 w-full space-y-5">
      <div className="space-y-1 text-center">
        <h2 className="text-lg font-semibold text-foreground">{t('totpEnroll.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('totpEnroll.description')}</p>
      </div>

      {password ? (
        <TotpSetupWizard
          onSetup={onSetup}
          onConfirm={onConfirm}
          onFinished={onFinished}
          onCancel={onCancel}
        />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            onPasswordSubmit();
          }}
        >
          <Field>
            <FieldLabel htmlFor="enrollment-password">{t('common:labels.password')}</FieldLabel>
            <Input
              id="enrollment-password"
              type="password"
              autoComplete="current-password"
              value={passwordInput}
              onChange={(event) => onPasswordChange(event.target.value)}
              required
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit">{t('totpEnroll.title')}</Button>
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('totpChallenge.back')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};

export default Login;
