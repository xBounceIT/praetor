import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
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
import { useEffect, useEffectEvent, useMemo, useReducer, useRef } from 'react';
import { Controller, type UseFormReturn, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { getShadcnThemeClassName, useBrowserTheme } from '@/components/ui/use-shadcn-theme';
import { cn } from '@/lib/utils';
import { clearSsoEntry, rememberSsoEntry } from '@/utils/ssoEntry';
import type { ResolvedTheme } from '@/utils/theme';
import api, { ApiError } from '../services/api';
import type { LogoutNotice, PublicSsoProvider, User } from '../types';
import { initialLoginUiState, loginUiReducer } from './loginUiReducer';

export interface LoginProps {
  onLogin: (user: User) => void;
  allowAutoSso?: boolean;
  ssoReturnHash?: string;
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
  allowAutoSso = false,
  ssoReturnHash = '',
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
  const [{ showPassword, error, isLoading, ssoProviders, failedLogoUrl }, dispatchLoginUi] =
    useReducer(loginUiReducer, initialLoginUiState);
  // Fall back to the bundled logo if a custom logoUrl fails to load (the server returns 404 for a
  // logo whose file is missing on disk). Tracking the failed URL (vs a boolean + reset effect)
  // retries automatically when logoUrl changes and can't loop on a failing fallback.
  const usingCustomLogo = Boolean(logoUrl) && logoUrl !== failedLogoUrl;
  const resolvedLogoUrl = logoUrl && logoUrl !== failedLogoUrl ? logoUrl : '/praetor-logo.png';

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

  const skipAutoSso = useRef(false);

  const handleSsoLogin = async (provider: PublicSsoProvider, automatic = false) => {
    skipAutoSso.current = true;
    if (automatic || ssoProviders.some((item) => item.autoRedirect)) {
      const saved = rememberSsoEntry(ssoReturnHash);
      if (automatic && !saved) return;
    }

    dispatchLoginUi({ type: 'setError', error: '' });
    dispatchLoginUi({ type: 'setLoading', isLoading: true });
    try {
      await api.auth.signInWithSso(provider.id);
    } catch {
      clearSsoEntry();
      dispatchLoginUi({ type: 'setError', error: t('auth:admin.sso.loginErrors.generic') });
    } finally {
      dispatchLoginUi({ type: 'setLoading', isLoading: false });
    }
  };

  const onProvidersLoaded = useEffectEvent((providers: PublicSsoProvider[]) => {
    dispatchLoginUi({ type: 'setSsoProviders', providers });
    const selected = providers.find((provider) => provider.autoRedirect === true);
    if (selected && allowAutoSso && !skipAutoSso.current) void handleSsoLogin(selected, true);
  });

  useEffect(() => {
    let cancelled = false;
    const url = new URL(window.location.href);
    if (url.searchParams.has('ssoError')) {
      skipAutoSso.current = true;
      dispatchLoginUi({ type: 'setError', error: t('auth:admin.sso.loginErrors.generic') });
      url.searchParams.delete('ssoError');
      url.searchParams.delete('error');
      url.searchParams.delete('error_description');
      window.history.replaceState({}, '', url);
    }

    void api.auth
      .listProviders()
      .then((providers) => {
        if (!cancelled) onProvidersLoaded(providers);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [t]);

  const submitLogin = form.handleSubmit(async ({ email, password }) => {
    try {
      await api.auth.login(email, password);
      form.resetField('password');
      onLogin(await api.auth.me());
    } catch (err) {
      dispatchLoginUi({
        type: 'setError',
        error:
          err instanceof ApiError && (err.status === 401 || err.status === 403)
            ? t('auth:login.errors.invalidCredentials')
            : t('auth:login.errors.unknownError'),
      });
    }
  });

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    dispatchLoginUi({ type: 'setError', error: '' });
    skipAutoSso.current = true;
    void submitLogin(e);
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
      {(logoutReason === 'inactivity' || logoutReason === 'expired') && (
        <div className="mt-6 flex w-full items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 animate-in fade-in slide-in-from-top-2">
          <Clock aria-hidden="true" className="size-4 mt-0.5 text-amber-500 dark:text-amber-400" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
              {t('auth:session.expired')}
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {logoutReason === 'expired'
                ? t('auth:login.errors.sessionExpired')
                : t('auth:session.expiredMessage')}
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
              <FieldLabel
                htmlFor={`login-${field.name}`}
                className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                {t('common:labels.email')}
              </FieldLabel>
              <Input
                {...field}
                id={`login-${field.name}`}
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
              <FieldLabel
                htmlFor={`login-${field.name}`}
                className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                {t('common:labels.password')}
              </FieldLabel>
              <div className="relative">
                <Input
                  {...field}
                  id={`login-${field.name}`}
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
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs font-bold text-destructive animate-in fade-in slide-in-from-top-1"
          >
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

export default Login;
