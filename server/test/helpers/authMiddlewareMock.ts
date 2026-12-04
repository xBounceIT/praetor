// Wraps the auth middleware so that under Fastify's `inject()` an early `reply.send()` actually
// halts the chain. Two quirks compound: the real middleware does `return reply.send(...)` so
// wrap-thenable.js re-sends the reply, and `reply.sent` lags `raw.headersSent` until the next
// tick so subsequent hooks and the route handler still run. Hijacking after each hook flips
// `reply.sent` synchronously, which Fastify treats as a hard stop.
//
// Used in route tests via `installAuthMiddlewareMock()` in `beforeAll`.

import { mock } from 'bun:test';
import { getSessionCookie } from 'better-auth/cookies';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as actualBetterAuth from '../../auth/betterAuth.ts';
import { AUTH_COOKIE_PREFIX } from '../../auth/config.ts';
import * as realMiddleware from '../../middleware/auth.ts';
import * as actualAuthRepo from '../../repositories/authRepo.ts';
import * as realGeneralSettingsRepo from '../../repositories/generalSettingsRepo.ts';
import { DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES } from '../../utils/sessionTimeout.ts';
import { getSessionFixture } from './sessionFixture.ts';

const middlewareSnap = { ...realMiddleware };
const betterAuthSnap = { ...actualBetterAuth };
const authRepoSnap = { ...actualAuthRepo };
const generalSettingsRepoSnap = { ...realGeneralSettingsRepo };

const wrapHook = (hook: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) => {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (reply.sent || reply.raw.headersSent) return;
    await hook(req, reply);
    if (reply.raw.headersSent && !reply.sent) reply.hijack();
  };
};

export const installAuthMiddlewareMock = () => {
  mock.module('../../repositories/generalSettingsRepo.ts', () => ({
    ...generalSettingsRepoSnap,
    get: async () => ({ sessionIdleTimeoutMinutes: DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES }),
  }));

  mock.module('../../auth/betterAuth.ts', () => ({
    ...betterAuthSnap,
    getAuth: () => ({
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const fixture = getSessionFixture(
            getSessionCookie(headers, { cookiePrefix: AUTH_COOKIE_PREFIX }) ?? '',
          );
          return fixture
            ? {
                session: {
                  id: fixture.userId,
                  activeRole: fixture.activeRole,
                },
                user: { id: fixture.userId },
              }
            : null;
        },
      },
    }),
  }));
  mock.module('../../repositories/authRepo.ts', () => ({
    ...authRepoSnap,
    getPortalActivity: async () => ({
      lastActivityAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }),
  }));

  mock.module('../../middleware/auth.ts', () => ({
    ...middlewareSnap,
    authenticateToken: wrapHook(async (request, reply) => {
      const fixture = request.headers.authorization?.slice('Bearer '.length);
      if (fixture && getSessionFixture(fixture)) {
        delete request.headers.authorization;
        request.headers.cookie = `${AUTH_COOKIE_PREFIX}.session_token=${fixture}`;
        request.headers.origin ??= actualBetterAuth.authConfiguration().origin;
      }
      return middlewareSnap.authenticateToken(request, reply);
    }),
    requireRole: (...args: Parameters<typeof middlewareSnap.requireRole>) =>
      wrapHook(middlewareSnap.requireRole(...args)),
    requirePermission: (...args: Parameters<typeof middlewareSnap.requirePermission>) =>
      wrapHook(middlewareSnap.requirePermission(...args)),
    requireAnyPermission: (...args: Parameters<typeof middlewareSnap.requireAnyPermission>) =>
      wrapHook(middlewareSnap.requireAnyPermission(...args)),
    requireSessionAuth: wrapHook(middlewareSnap.requireSessionAuth),
  }));
};

export const restoreAuthMiddlewareMock = () => {
  mock.module('../../repositories/generalSettingsRepo.ts', () => generalSettingsRepoSnap);
  mock.module('../../auth/betterAuth.ts', () => betterAuthSnap);
  mock.module('../../repositories/authRepo.ts', () => authRepoSnap);
  mock.module('../../middleware/auth.ts', () => middlewareSnap);
};
