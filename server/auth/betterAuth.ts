import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { type SSOOptions, sso } from '@better-auth/sso';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin } from 'better-auth/plugins/admin';
import { type DbExecutor, db } from '../db/drizzle.ts';
import * as schema from '../db/schema/betterAuth.ts';
import { users } from '../db/schema/users.ts';
import * as authRepo from '../repositories/authRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { logAudit } from '../utils/audit.ts';
import { LOCAL_BOOTSTRAP_ADMIN_PASSWORD } from '../utils/runtimeConfig.ts';
import {
  AUTH_BASE_PATH,
  AUTH_COOKIE_PREFIX,
  allowsLocalBootstrapPassword,
  isValidPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  readAuthConfig,
} from './config.ts';
import { bindPendingOidcUser, isPendingOidcSubject } from './oidcBinding.ts';

const authSchema = {
  user: schema.authUser,
  session: schema.authSession,
  account: schema.authAccount,
  verification: schema.authVerification,
  rateLimit: schema.authRateLimit,
  ssoProvider: schema.authSsoProvider,
  praetorUser: users,
};

export const authConfiguration = () => (config ??= readAuthConfig());
let config: ReturnType<typeof readAuthConfig> | undefined;

export const publicSsoProviders = () => {
  const { providers, autoRedirectProviderId } = authConfiguration();
  return providers.map((provider) => ({
    id: provider.id,
    name: provider.name,
    protocol: provider.protocol,
    ...(provider.protocol === 'oidc' && provider.bindOnFirstLogin && { bindOnFirstLogin: true }),
    ...(provider.id === autoRedirectProviderId && { autoRedirect: true }),
  }));
};

const createAuth = (exec: DbExecutor, provisionedUserId?: string) => {
  const { origin, providers, secret, secureCookies, sessionMaxSeconds, autoRedirectProviderId } =
    authConfiguration();
  const defaultSSO: NonNullable<SSOOptions['defaultSSO']> = providers.map((provider) => {
    const common = { providerId: provider.id, domain: provider.domain };
    if (provider.protocol === 'oidc') {
      return {
        ...common,
        oidcConfig: {
          issuer: provider.issuer,
          discoveryEndpoint: `${provider.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
          authorizationEndpoint: provider.authorizationEndpoint,
          tokenEndpoint: provider.tokenEndpoint,
          jwksEndpoint: provider.jwksEndpoint,
          userInfoEndpoint: provider.userInfoEndpoint,
          clientId: provider.clientId,
          tokenEndpointAuthentication: provider.tokenEndpointAuthentication,
          clientSecret: provider.clientSecret,
          scopes: ['openid', 'email', 'profile'],
          pkce: true,
        },
      };
    }
    const entityId = new URL(`${AUTH_BASE_PATH}/sso/saml2/sp/metadata`, origin);
    entityId.searchParams.set('providerId', provider.id);
    return {
      ...common,
      samlConfig: {
        issuer: entityId.href,
        entryPoint: provider.entryPoint,
        idpMetadata: { entityID: provider.issuer, cert: provider.certificate },
        wantAssertionsSigned: true,
        mapping: { email: provider.emailAttribute },
      },
    };
  });

  return betterAuth({
    appName: 'Praetor',
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    secret,
    trustedOrigins: [origin],
    // Invalid/expired OAuth state may have no errorCallbackURL to return to.
    onAPIError: autoRedirectProviderId ? { errorURL: `${origin}/?ssoError=1` } : undefined,
    database: drizzleAdapter(exec, {
      provider: 'pg',
      schema: authSchema,
      transaction: exec === db,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
    },
    account: {
      accountLinking: { enabled: false },
      encryptOAuthTokens: true,
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      useSecureCookies: secureCookies,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      ipAddress: { ipAddressHeaders: ['x-praetor-client-ip'] },
      database: {
        generateId: ({ model }) =>
          model === 'user' && provisionedUserId ? provisionedUserId : crypto.randomUUID(),
      },
    },
    session: {
      expiresIn: sessionMaxSeconds,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        activeRole: { type: 'string', required: false, input: false, returned: true },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 8 },
        '/change-password': { window: 60, max: 8 },
      },
    },
    logger: { disabled: true },
    plugins: [
      admin(),
      {
        id: 'praetor-oidc-binding',
        // Map the existing application table so the resolver can pin a subject in its transaction.
        schema: {
          praetorUser: {
            fields: {
              name: { type: 'string' },
              role: { type: 'string' },
              avatarInitials: { type: 'string' },
              username: { type: 'string' },
              employeeType: { type: 'string' },
              isDisabled: { type: 'boolean' },
              authMethod: { type: 'string' },
              authProviderId: { type: 'string', required: false },
              authIssuer: { type: 'string', required: false },
              authSubject: { type: 'string', required: false },
            },
          },
        },
      },
      sso({
        providersLimit: 0,
        defaultSSO,
        disableImplicitSignUp: true,
        organizationProvisioning: { disabled: true },
        saml: {
          allowIdpInitiated: false,
          enableInResponseToValidation: true,
          requireTimestamps: true,
        },
        resolveUser: async (input, { database }) => {
          const { protocol, providerId, accountKey, providerReference } = input;
          const provider = providers.find((item) => item.id === providerId);
          if (
            providerReference.source.type !== 'configured' ||
            provider?.protocol !== protocol ||
            provider.issuer !== accountKey.issuer ||
            (protocol === 'oidc' && isPendingOidcSubject(accountKey.accountId))
          )
            return { action: 'reject', code: 'identity_not_authorized' };

          let user: { id: string } | null = await authRepo.findSsoUser(
            protocol,
            providerId,
            accountKey.issuer,
            accountKey.accountId,
            exec,
          );
          if (
            !user &&
            input.protocol === 'oidc' &&
            provider.protocol === 'oidc' &&
            provider.bindOnFirstLogin
          ) {
            user = await bindPendingOidcUser(input, database);
          }
          return user
            ? { action: 'link', userId: user.id, profile: 'preserve' }
            : { action: 'reject', code: 'identity_not_authorized' };
        },
      }),
      {
        id: 'praetor-audit',
        hooks: {
          after: [
            {
              matcher: () => true,
              handler: createAuthMiddleware(async (ctx) => {
                const session = ctx.context.newSession;
                if (!session || ctx.context.returned instanceof APIError) return;
                if (ctx.path === '/sign-in/email' || ctx.path?.startsWith('/sso/')) {
                  await logAudit({
                    request: { ip: ctx.headers?.get('x-praetor-client-ip') ?? '' },
                    action: 'user.login',
                    entityType: 'user',
                    entityId: session.user.id,
                    userId: session.user.id,
                  });
                }
              }),
            },
          ],
        },
      },
    ],
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const user = await usersRepo.findAuthUserById(session.userId, exec);
            if (!user || user.isDisabled) {
              throw new APIError('FORBIDDEN', {
                code: 'ACCOUNT_DISABLED',
                message: 'Account disabled',
              });
            }
            const previous = context?.context.session?.session;
            const createdAt = previous?.createdAt ?? session.createdAt;
            const expiresAt = new Date(
              Math.min(session.expiresAt.getTime(), createdAt.getTime() + sessionMaxSeconds * 1000),
            );
            return {
              data: {
                ...session,
                createdAt,
                expiresAt,
                activeRole: previous?.activeRole ?? session.activeRole,
              },
            };
          },
        },
      },
      account: {
        update: {
          after: async (account, context) => {
            if (account.providerId === 'credential' && context?.path === '/change-password') {
              await usersRepo.bumpMachineTokenVersion(account.userId, exec);
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path === '/sign-in/email' &&
          ctx.body?.password === LOCAL_BOOTSTRAP_ADMIN_PASSWORD &&
          !allowsLocalBootstrapPassword()
        ) {
          throw new APIError('UNAUTHORIZED', {
            code: 'INVALID_EMAIL_OR_PASSWORD',
            message: 'Invalid email or password',
          });
        }

        if (ctx.path === '/change-password') {
          if (
            !isValidPassword(ctx.body?.newPassword ?? '') ||
            ctx.body.newPassword === ctx.body.currentPassword
          ) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_NEW_PASSWORD',
              message: `Choose a different, nonblank password of up to ${MAX_PASSWORD_LENGTH} characters. Avoid published defaults.`,
            });
          }
          return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
        }

        if (ctx.path !== '/sign-in/sso' && ctx.path !== '/sso/callback/:providerId') return;
        const providerId =
          ctx.path === '/sign-in/sso' ? ctx.body?.providerId : ctx.params?.providerId;
        const provider = providers.find(({ id }) => id === providerId);
        if (provider?.protocol !== 'oidc' || !provider.trustPrivateEndpoints) return;

        const endpoints = new Set(
          [provider.tokenEndpoint, provider.jwksEndpoint, provider.userInfoEndpoint]
            .filter((endpoint): endpoint is string => !!endpoint)
            .map((endpoint) => new URL(endpoint).href),
        );
        const defaultTrust = ctx.context.isTrustedOrigin.bind(ctx.context);
        // SSO checks server-side URLs without settings. Browser redirect checks
        // supply settings and retain Better Auth's normal origin rules.
        const isTrustedOrigin: typeof defaultTrust = (url, settings) =>
          (settings === undefined && endpoints.has(url)) || defaultTrust(url, settings);
        return { context: { context: { isTrustedOrigin } } };
      }),
    },
  });
};

let runtimeAuth: ReturnType<typeof createAuth> | undefined;

export const getAuth = () => (runtimeAuth ??= createAuth(db));
export const authInTransaction = (exec: DbExecutor) => createAuth(exec);

export const provisionAuthUser = async (
  user: { id: string; email: string; name: string; password?: string },
  tx: DbExecutor,
) => {
  const { id, ...body } = user;
  await createAuth(tx, id).api.createUser({ body });
};

export const updateDemoAuthPassword = async (id: string, password: string, tx: DbExecutor) => {
  const { internalAdapter, password: credentials } = await authInTransaction(tx).$context;
  await internalAdapter.updatePassword(id, await credentials.hash(password));
  await internalAdapter.deleteSessions([id]);
};
