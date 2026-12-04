import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { type SSOOptions, sso } from '@better-auth/sso';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, twoFactor } from 'better-auth/plugins';
import { type DbExecutor, db } from '../db/drizzle.ts';
import * as schema from '../db/schema/betterAuth.ts';
import * as authRepo from '../repositories/authRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { logAudit } from '../utils/audit.ts';
import {
  AUTH_BASE_PATH,
  isValidPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  readAuthConfig,
} from './config.ts';

const authSchema = {
  user: schema.authUser,
  session: schema.authSession,
  account: schema.authAccount,
  verification: schema.authVerification,
  twoFactor: schema.authTwoFactor,
  rateLimit: schema.authRateLimit,
  ssoProvider: schema.authSsoProvider,
};

export const authConfiguration = () => (config ??= readAuthConfig());
let config: ReturnType<typeof readAuthConfig> | undefined;

export const publicSsoProviders = () =>
  authConfiguration().providers.map(({ id, name, protocol }) => ({ id, name, protocol }));

const createAuth = (exec: DbExecutor, provisionedUserId?: string) => {
  const { origin, providers, secret, secureCookies, sessionMaxSeconds } = authConfiguration();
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
      cookiePrefix: 'praetor',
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
        secondFactorVerified: {
          type: 'boolean',
          defaultValue: false,
          input: false,
          returned: true,
        },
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
      twoFactor({ issuer: 'Praetor', trustDeviceMaxAge: 0 }),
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
        resolveUser: async ({ protocol, providerId, accountKey, providerReference }) => {
          const provider = providers.find((item) => item.id === providerId);
          if (
            providerReference.source.type !== 'configured' ||
            provider?.protocol !== protocol ||
            provider.issuer !== accountKey.issuer
          )
            return { action: 'reject', code: 'identity_not_authorized' };

          const user = await authRepo.findSsoUser(
            protocol,
            providerId,
            accountKey.issuer,
            accountKey.accountId,
            exec,
          );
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
                const result = ctx.context.returned;
                if (!session || result instanceof APIError) return;
                const path = ctx.path ?? '';
                if (
                  path === '/two-factor/verify-totp' &&
                  ctx.context.session?.user.twoFactorEnabled === false
                ) {
                  await usersRepo.bumpMachineTokenVersion(session.user.id, exec);
                  await authRepo.revokeSessionsForUser(session.user.id, exec, session.session.id);
                  return;
                }
                if (path === '/two-factor/disable') {
                  await usersRepo.bumpMachineTokenVersion(session.user.id, exec);
                  await authRepo.revokeSessionsForUser(session.user.id, exec, session.session.id);
                  return;
                }
                if (typeof result === 'object' && result && 'twoFactorRedirect' in result) return;
                if (
                  path === '/sign-in/email' ||
                  path.startsWith('/sso/') ||
                  path.startsWith('/two-factor/verify-')
                ) {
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
            const path = context?.path;
            const verified =
              path === '/two-factor/verify-totp' || path === '/two-factor/verify-backup-code';
            const previous = context?.context.session?.session;
            const keepVerification =
              path === '/change-password' && previous?.secondFactorVerified === true;
            const createdAt = previous?.createdAt ?? session.createdAt;
            const expiresAt = new Date(
              Math.min(session.expiresAt.getTime(), createdAt.getTime() + sessionMaxSeconds * 1000),
            );
            return {
              data: {
                ...session,
                createdAt,
                expiresAt,
                secondFactorVerified: verified || keepVerification,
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
        if (ctx.path === '/change-password') {
          if (
            !isValidPassword(ctx.body?.newPassword ?? '') ||
            ctx.body.newPassword === ctx.body.currentPassword
          ) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_NEW_PASSWORD',
              message: 'Choose a different password of at least 12 characters',
            });
          }
          return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
        }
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
