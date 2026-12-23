import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  authConfiguration,
  authInTransaction,
  getAuth,
  publicSsoProviders,
} from '../auth/betterAuth.ts';
import { AUTH_BASE_PATH, isValidLoginEmail, normalizeLoginEmail } from '../auth/config.ts';
import { authHeaders, hasTrustedOrigin } from '../auth/http.ts';
import { withDbTransaction } from '../db/drizzle.ts';
import {
  authenticateToken,
  checkBrowserAccess,
  readBrowserSession,
  requireSessionAuth,
} from '../middleware/auth.ts';
import * as authRepo from '../repositories/authRepo.ts';
import * as rolesRepo from '../repositories/rolesRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { recordFirstInteractiveLogin } from '../services/firstLogin.ts';
import { logAudit } from '../utils/audit.ts';
import { getRolePermissions, requestHasPermission } from '../utils/permissions.ts';
import { LOGIN_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';

const libraryRoutes = [
  ['GET', '/get-session', 'Read the Better Auth browser session'],
  ['POST', '/sign-in/email', 'Sign in with email and password'],
  ['POST', '/sign-out', 'Sign out and revoke browser sessions'],
  ['POST', '/change-password', 'Change the account password'],
  ['POST', '/sign-in/sso', 'Start single sign-on'],
  ['GET', '/sso/callback/:providerId', 'Complete OIDC sign-in'],
  ['GET', '/sso/saml2/sp/metadata', 'Read SAML service provider metadata'],
  ['POST', '/sso/saml2/sp/acs/:providerId', 'Complete SAML sign-in'],
] as const;

const browserSecurity = [{ cookieAuth: [] }];
const protectedDocumentation = (summary: string) => ({
  tags: ['auth'],
  summary,
  security: browserSecurity,
  description:
    'A revoked browser session cookie returns 401 with `errorCode: session_revoked`. An inactive browser session returns 401 with `errorCode: session_expired`.',
});
const publicDocumentation = (summary: string) => ({
  tags: ['auth'],
  summary,
  security: [],
});

const isSsoConfiguredForPath = (path: string) => {
  const providers = publicSsoProviders();
  if (path === '/sign-in/sso') return providers.length > 0;
  if (path === '/sso/saml2/sp/metadata')
    return providers.some(({ protocol }) => protocol === 'saml');
  return providers.some(({ id, protocol }) =>
    protocol === 'oidc' ? path === `/sso/callback/${id}` : path === `/sso/saml2/sp/acs/${id}`,
  );
};

const getDomainSessionUser = async (request: FastifyRequest) => {
  const user = request.user;
  if (!user) return null;
  const [availableRoles, loginEmail] = await Promise.all([
    rolesRepo.listAvailableRolesForUser(user.id),
    authRepo.getLoginEmail(user.id),
  ]);
  return {
    ...user,
    availableRoles,
    loginEmail,
  };
};

export default async function (fastify: FastifyInstance) {
  fastify.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => done(null, body),
  );

  fastify.get(
    '/providers',
    {
      schema: {
        ...publicDocumentation('List configured SSO providers'),
        description:
          'Returns id, name and protocol. OIDC providers supporting first login binding include bindOnFirstLogin: true. Only the provider selected for automatic sign-in includes autoRedirect: true. This preference grants no access.',
      },
    },
    async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return publicSsoProviders();
    },
  );

  fastify.get(
    '/me',
    {
      schema: protectedDocumentation('Read the current Praetor user'),
      onRequest: [authenticateToken, requireSessionAuth],
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      if (request.user) {
        await recordFirstInteractiveLogin(request.user.id, {
          createRilPreferencesTip: requestHasPermission(request, 'timesheets.ril.view'),
        });
      }
      return getDomainSessionUser(request);
    },
  );

  fastify.post(
    '/activity',
    {
      schema: protectedDocumentation('Record activity for the current browser session'),
      onRequest: [authenticateToken, requireSessionAuth],
    },
    async (_request, reply) => reply.code(204).send(),
  );

  fastify.post(
    '/switch-role',
    {
      onRequest: [authenticateToken, requireSessionAuth],
      schema: {
        ...protectedDocumentation('Switch active Praetor role'),
        body: {
          type: 'object',
          required: ['roleId'],
          properties: { roleId: { type: 'string', minLength: 1, maxLength: 50 } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { roleId } = request.body as { roleId: string };
      const user = request.user;
      const sessionId = request.auth?.sessionId;
      if (!user || !sessionId) return reply.code(401).send({ error: 'Authentication required' });

      if (!(await rolesRepo.userHasRole(user.id, roleId, { requireEnabledUser: true }))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'auth.role_switch.denied',
          entityType: 'role',
          entityId: roleId,
        });
      }
      if (!(await authRepo.setActiveRole(sessionId, roleId))) {
        return reply.code(401).send({ error: 'Session expired', errorCode: 'session_revoked' });
      }
      const previousRole = user.role;
      request.user = { ...user, role: roleId, permissions: await getRolePermissions(roleId) };
      await logAudit({
        request,
        action: 'user.role_switched',
        entityType: 'user',
        entityId: user.id,
        details: { targetLabel: user.name, fromValue: previousRole, toValue: roleId },
      });
      return getDomainSessionUser(request);
    },
  );

  // Keep the existing longer window alongside Better Auth's short-window limits.
  const limitLogin = fastify.rateLimit(LOGIN_RATE_LIMIT);
  for (const [method, route, summary] of libraryRoutes) {
    const requiresSession = route === '/change-password';
    fastify.route({
      method,
      url: route,
      schema: requiresSession ? protectedDocumentation(summary) : publicDocumentation(summary),
      onRequest: route === '/sign-in/email' ? limitLogin : undefined,
      handler: async (request, reply) => {
        const url = new URL(authConfiguration().origin + request.url);
        const path = url.pathname.slice(AUTH_BASE_PATH.length);
        const samlCallback = path.startsWith('/sso/saml2/sp/acs/');
        if (
          (path === '/sign-in/sso' || path.startsWith('/sso/')) &&
          !isSsoConfiguredForPath(path)
        ) {
          return reply.code(404).send({ error: 'Authentication endpoint not found' });
        }

        if (request.method === 'POST' && !samlCallback && !hasTrustedOrigin(request)) {
          return reply.code(403).send({ error: 'Untrusted origin' });
        }

        let actorId: string | undefined;
        if (requiresSession || path === '/get-session') {
          const access = await checkBrowserAccess(request, reply, { optional: !requiresSession });
          if (access) {
            if (requiresSession && access.user.authMethod !== 'local') {
              return reply
                .code(403)
                .send({ error: 'Credentials are managed by the identity provider' });
            }
            actorId = access.user.id;
          } else if (requiresSession || reply.sent) {
            // Optional session reads can continue anonymously. Rejected sessions
            // already have a response from checkBrowserAccess.
            return;
          }
        }

        let browserBody = request.body;
        if (path === '/sign-in/sso') {
          const providerId = (request.body as { providerId?: string } | undefined)?.providerId;
          if (!publicSsoProviders().some(({ id }) => id === providerId)) {
            return reply.code(400).send({ error: 'Select a configured identity provider' });
          }
          browserBody = { providerId, callbackURL: '/', errorCallbackURL: '/?ssoError=1' };
        }
        const authRequest = new Request(url.href, {
          method: request.method,
          headers: authHeaders(request),
          body:
            browserBody == null
              ? undefined
              : typeof browserBody === 'string'
                ? browserBody
                : JSON.stringify(browserBody),
        });
        const auth = getAuth();
        let response: Response;
        if (requiresSession && actorId) {
          const userId = actorId;
          response = await withDbTransaction(async (tx) => {
            if (!(await usersRepo.lockById(userId, tx))) {
              return Response.json({ error: 'User not found' }, { status: 401 });
            }
            const result = await authInTransaction(tx).handler(authRequest);
            if (result.status >= 500) throw result;
            return result;
          }).catch((failure: unknown) => {
            if (failure instanceof Response) return failure;
            throw failure;
          });
        } else {
          const signingOut = path === '/sign-out' && request.headers.cookie;
          if (signingOut) actorId = (await readBrowserSession(authRequest.headers))?.user.id;
          if (signingOut && actorId) {
            const userId = actorId;
            response = await withDbTransaction(async (tx) => {
              await usersRepo.lockById(userId, tx);
              const transactionAuth = authInTransaction(tx);
              const { internalAdapter } = await transactionAuth.$context;
              await internalAdapter.deleteSessions([userId]);
              return transactionAuth.handler(authRequest);
            });
          } else {
            response = await auth.handler(authRequest);
          }
        }

        if (path === '/sign-in/email' && (response.status === 401 || response.status === 403)) {
          const supplied = (request.body as { email?: unknown } | undefined)?.email;
          const email = typeof supplied === 'string' ? normalizeLoginEmail(supplied) : '';
          const userId = isValidLoginEmail(email)
            ? await authRepo.getUserIdByLoginEmail(email)
            : undefined;
          if (userId)
            await logAudit({
              request,
              userId,
              action: 'user.login_failed',
              entityType: 'user',
              entityId: userId,
            });
        }

        if (response.ok && actorId) {
          const action =
            path === '/sign-out'
              ? 'user.logout'
              : path === '/change-password'
                ? 'password.updated'
                : null;
          if (action)
            await logAudit({
              request,
              action,
              entityType: 'user',
              entityId: actorId,
              userId: actorId,
            });
        }

        for (const [name, value] of response.headers) {
          if (name !== 'set-cookie') reply.header(name, value);
        }
        const cookies = response.headers.getSetCookie();
        if (cookies.length) reply.header('set-cookie', cookies);
        reply.header('cache-control', 'no-store');
        reply.header('referrer-policy', 'no-referrer');
        if (!response.body) return reply.code(response.status).send();
        if (response.headers.get('content-type')?.startsWith('application/json')) {
          const payload: unknown = await response.json();
          if (payload && typeof payload === 'object') {
            if ('token' in payload) delete payload.token;
            if (
              'session' in payload &&
              payload.session &&
              typeof payload.session === 'object' &&
              'token' in payload.session
            ) {
              delete payload.session.token;
            }
          }
          return reply.code(response.status).send(payload);
        }
        return reply.code(response.status).send(await response.text());
      },
    });
  }
}
