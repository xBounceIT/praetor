import { z } from 'zod';
import { readDevelopmentSecret } from '../utils/developmentSecrets.ts';
import {
  INSECURE_DEFAULT_ADMIN_PASSWORDS,
  isInsecureEnvValue,
  resolvePositiveDurationMs,
} from '../utils/runtimeConfig.ts';

export const AUTH_BASE_PATH = '/api/auth';
export const AUTH_COOKIE_PREFIX = 'praetor';
// Better Auth falls back to eight when given zero. Require only a nonempty value.
export const MIN_PASSWORD_LENGTH = 1;
export const MAX_PASSWORD_LENGTH = 128;

// Better Auth's built-in default otherwise meets the length and character checks below.
const DEFAULT_BETTER_AUTH_SECRET = 'better-auth-secret-12345678901234567890';
const DEFAULT_LOCAL_AUTH_ORIGIN = 'http://localhost:3000';

export const isValidPassword = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length >= MIN_PASSWORD_LENGTH &&
  value.length <= MAX_PASSWORD_LENGTH &&
  value.trim().length > 0 &&
  !isInsecureEnvValue(value, INSECURE_DEFAULT_ADMIN_PASSWORDS);

export const normalizeLoginEmail = (value: string) => value.trim().toLowerCase();
export const isValidLoginEmail = (value: string) =>
  value.length <= 254 && z.email().safeParse(value).success;

const isLoopback = (hostname: string) =>
  ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostname);

const parseWebUrl = (value: string, http: 'deny' | 'loopback' | 'allow'): URL | undefined => {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return;
    if (url.protocol === 'https:') return url;
    if (url.protocol !== 'http:' || http === 'deny') return;
    if (http === 'allow' || isLoopback(url.hostname)) return url;
  } catch {
    return;
  }
};

export const allowsLocalBootstrapPassword = (env: NodeJS.ProcessEnv = process.env): boolean => {
  if (env.NODE_ENV !== 'development') return false;
  // Compose supplies its published host address. Standalone Bun uses the listener address.
  const bindAddress = env.PRAETOR_COMPOSE_BIND_ADDRESS ?? env.LISTEN_HOST;
  if (!bindAddress || !isLoopback(bindAddress)) return false;
  const url = parseWebUrl(env.BETTER_AUTH_URL?.trim() || DEFAULT_LOCAL_AUTH_ORIGIN, 'loopback');
  return !!url && isLoopback(url.hostname);
};

const providerFields = {
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,62}$/)
    .refine((id) => id !== 'credential'),
  name: z.string().trim().min(1).max(100),
  domain: z.hostname(),
};

const oidcProvider = z.strictObject({
  ...providerFields,
  protocol: z.literal('oidc'),
  issuer: z.string(),
  authorizationEndpoint: z.string(),
  tokenEndpoint: z.string(),
  jwksEndpoint: z.string(),
  userInfoEndpoint: z.string().optional(),
  trustPrivateEndpoints: z.boolean().optional(),
  bindOnFirstLogin: z.boolean().optional(),
  tokenEndpointAuthentication: z.enum(['client_secret_basic', 'client_secret_post']).optional(),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
});

const samlProvider = z.strictObject({
  ...providerFields,
  protocol: z.literal('saml'),
  issuer: z.string().min(1),
  entryPoint: z.string(),
  certificate: z.string().regex(/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/),
  emailAttribute: z.string().min(1),
});

const providerList = z
  .array(z.discriminatedUnion('protocol', [oidcProvider, samlProvider]))
  .max(20);

export const readAuthConfig = (env: NodeJS.ProcessEnv = process.env) => {
  const development = env.NODE_ENV === 'development';
  const local = development || env.NODE_ENV === 'test';
  const localHttp = local ? 'loopback' : 'deny';
  const configuredOrigin = development
    ? env.BETTER_AUTH_URL?.trim() || undefined
    : env.BETTER_AUTH_URL;
  const origin = configuredOrigin ?? (local ? DEFAULT_LOCAL_AUTH_ORIGIN : '');
  const baseURL = parseWebUrl(origin, development ? 'allow' : localHttp);
  // URL normalizes malformed inputs and decodes wildcards that Better Auth treats as patterns.
  if (!baseURL || !/^https?:\/\/[^/\\@?#\s]+\/?$/i.test(origin) || baseURL.hostname.includes('*')) {
    throw new Error(
      'BETTER_AUTH_URL must be an HTTPS origin, or an HTTP origin in development or on loopback in tests',
    );
  }
  let secret =
    env.BETTER_AUTH_SECRET ??
    (env.NODE_ENV === 'test' ? 'isolated-test-only-better-auth-secret-834163' : '');
  if (
    secret.length < 32 ||
    new Set(secret).size < 12 ||
    secret !== secret.trim() ||
    secret === DEFAULT_BETTER_AUTH_SECRET ||
    /^(change.me|example|replace.me)/i.test(secret)
  ) {
    if (!development) {
      throw new Error(
        'BETTER_AUTH_SECRET must be a stable, high-entropy secret of at least 32 characters',
      );
    }
    secret = readDevelopmentSecret('BETTER_AUTH_SECRET', env);
  }

  let source: unknown;
  try {
    source = JSON.parse(env.BETTER_AUTH_SSO_PROVIDERS || '[]');
  } catch {
    throw new Error('BETTER_AUTH_SSO_PROVIDERS must be a JSON array');
  }
  const providers = providerList.safeParse(source);
  if (
    !providers.success ||
    new Set(providers.data.map(({ id }) => id)).size !== providers.data.length
  ) {
    throw new Error('BETTER_AUTH_SSO_PROVIDERS contains an invalid or duplicate provider');
  }
  for (const provider of providers.data) {
    const urls =
      provider.protocol === 'oidc'
        ? [
            provider.issuer,
            provider.authorizationEndpoint,
            provider.tokenEndpoint,
            provider.jwksEndpoint,
            ...(provider.userInfoEndpoint ? [provider.userInfoEndpoint] : []),
          ]
        : [provider.entryPoint];
    if (urls.some((value) => !parseWebUrl(value, localHttp))) {
      throw new Error(
        'BETTER_AUTH_SSO_PROVIDERS requires HTTPS endpoints (HTTP loopback is allowed in development or tests)',
      );
    }
  }

  return {
    origin: baseURL.origin,
    secureCookies: baseURL.protocol === 'https:',
    secret,
    sessionMaxSeconds: Math.max(
      1,
      Math.floor(
        resolvePositiveDurationMs('SESSION_MAX_DURATION_MS', 8 * 60 * 60 * 1000, env) / 1000,
      ),
    ),
    providers: providers.data,
    autoRedirectProviderId:
      env.BETTER_AUTH_SSO_AUTO_REDIRECT === 'true'
        ? providers.data.find(({ id }) => id === env.BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID)?.id
        : undefined,
  };
};
