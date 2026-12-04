import type { FastifyReply, FastifyRequest } from 'fastify';
import { authConfiguration, getAuth } from '../auth/betterAuth.ts';
import { authHeaders, hasTrustedOrigin } from '../auth/http.ts';
import * as authRepo from '../repositories/authRepo.ts';
import * as generalSettingsRepo from '../repositories/generalSettingsRepo.ts';
import * as personalAccessTokensRepo from '../repositories/personalAccessTokensRepo.ts';
import * as rolesRepo from '../repositories/rolesRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { isTotpMandatory } from '../services/totpEnforcement.ts';
import { logAudit } from '../utils/audit.ts';
import {
  equivalentPermissionsFor,
  getRolePermissions,
  hasAnyPermission,
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from '../utils/permissions.ts';
import { hashPersonalAccessToken, isPersonalAccessToken } from '../utils/personal-access-token.ts';
import { resolvePositiveDurationMs } from '../utils/runtimeConfig.ts';
import {
  normalizeSessionIdleTimeoutMinutes,
  sessionIdleTimeoutMinutesToMs,
} from '../utils/sessionTimeout.ts';
import { authenticateMcpToken, isMcpToken } from './mcpAuth.ts';

const DEFAULT_PAT_IDLE_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

let cachedPatIdleTimeoutMs: number | null = null;
const getPatIdleTimeoutMs = (): number => {
  if (cachedPatIdleTimeoutMs === null) {
    cachedPatIdleTimeoutMs = resolvePositiveDurationMs(
      'PAT_IDLE_TIMEOUT_MS',
      DEFAULT_PAT_IDLE_TIMEOUT_MS,
    );
  }
  return cachedPatIdleTimeoutMs;
};

export const __resetPatIdleTimeoutCacheForTests = () => {
  cachedPatIdleTimeoutMs = null;
};

export const getConfiguredSessionIdleTimeoutMinutes = async (): Promise<number> => {
  const settings = await generalSettingsRepo.get();
  return normalizeSessionIdleTimeoutMinutes(settings?.sessionIdleTimeoutMinutes);
};

type NonEmptyGuardArgs = [string, ...string[]];

export const readBrowserSession = (request: FastifyRequest) =>
  getAuth().api.getSession({ headers: authHeaders(request), query: { disableRefresh: true } });

export const checkBrowserAccess = async (
  request: FastifyRequest,
  reply: FastifyReply,
  options: { allowEnrollment?: boolean; optional?: boolean } = {},
) => {
  const identity = request.headers.cookie ? await readBrowserSession(request) : null;
  if (!identity) {
    if (!options.optional) await reply.code(401).send({ error: 'Authentication required' });
    return null;
  }

  const user = await usersRepo.findAuthUserById(identity.user.id);
  if (!user || user.isDisabled) {
    await reply.code(403).send({ error: 'Account disabled', errorCode: 'account_disabled' });
    return null;
  }

  if (
    (user.authMethod === 'oidc' || user.authMethod === 'saml') &&
    !authConfiguration().providers.some(
      (provider) =>
        provider.id === user.authProviderId &&
        provider.protocol === user.authMethod &&
        provider.issuer === user.authIssuer,
    )
  ) {
    await reply
      .code(403)
      .send({ error: 'Identity provider is unavailable', errorCode: 'session_expired' });
    return null;
  }

  if (identity.user.twoFactorEnabled && !identity.session.secondFactorVerified) {
    await reply
      .code(401)
      .send({ error: 'Sign in with two-factor authentication', errorCode: 'session_expired' });
    return null;
  }

  const idleMs = sessionIdleTimeoutMinutesToMs(await getConfiguredSessionIdleTimeoutMinutes());
  const activity = await authRepo.getPortalActivity(
    identity.session.id,
    new Date(Date.now() - idleMs),
    request.routeOptions.config.passiveBrowserSession === true,
  );
  if (!activity) {
    await reply.code(401).send({ error: 'Session expired', errorCode: 'session_expired' });
    return null;
  }

  if (
    !options.allowEnrollment &&
    !identity.user.twoFactorEnabled &&
    (await isTotpMandatory(user))
  ) {
    await reply.code(403).send({
      error: 'Two-factor enrollment is required',
      errorCode: 'totp_enrollment_required',
    });
    return null;
  }

  return {
    identity,
    user,
    expiresAt: activity.expiresAt,
    idleExpiresAt: new Date(activity.lastActivityAt.getTime() + idleMs),
  };
};

const loadAuthenticatedUserContext = async (
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  options: { activeRole?: string; expectedTokenVersion?: number; user?: usersRepo.AuthUser } = {},
) => {
  const user = options.user ?? (await usersRepo.findAuthUserById(userId));
  if (!user) {
    await reply.code(401).send({ error: 'User not found' });
    return null;
  }
  if (user.isDisabled) {
    await reply.code(403).send({ error: 'Account disabled', errorCode: 'account_disabled' });
    return null;
  }
  if (
    options.expectedTokenVersion !== undefined &&
    user.tokenVersion !== options.expectedTokenVersion
  ) {
    await reply.code(403).send({ error: 'Token revoked', errorCode: 'token_revoked' });
    return null;
  }

  const effectiveRole = options.activeRole ?? user.role;
  const [permissions, hasRole] = await Promise.all([
    getRolePermissions(effectiveRole),
    rolesRepo.userHasRole(user.id, effectiveRole, {
      requireEnabledUser: true,
      expectedTokenVersion: options.expectedTokenVersion,
    }),
  ]);
  if (!hasRole) {
    await reply.code(403).send({ error: 'Inactive role or revoked credential' });
    return null;
  }

  request.user = {
    id: user.id,
    name: user.name,
    username: user.username,
    role: effectiveRole,
    avatarInitials: user.avatarInitials,
    authMethod: user.authMethod,
    permissions,
  };
  return request.user;
};

export const authenticateToken = async (request: FastifyRequest, reply: FastifyReply) => {
  if (request.headers.authorization) {
    const [, token] = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization) ?? [];
    if (token && isPersonalAccessToken(token))
      return authenticatePersonalAccessToken(request, reply, token);
    if (token && isMcpToken(token)) return authenticateMcpToken(request, reply);
    return reply.code(401).send({ error: 'Invalid machine credential' });
  }

  if (
    request.headers.cookie &&
    !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
    !hasTrustedOrigin(request)
  ) {
    return reply.code(403).send({ error: 'Untrusted origin' });
  }
  const access = await checkBrowserAccess(request, reply);
  if (!access) return;

  const { identity, user, expiresAt, idleExpiresAt } = access;
  if (
    !(await loadAuthenticatedUserContext(request, reply, user.id, {
      user,
      activeRole: identity.session.activeRole ?? undefined,
    }))
  )
    return;

  request.auth = {
    userId: user.id,
    sessionId: identity.session.id,
    source: 'session',
    twoFactorEnabled: identity.user.twoFactorEnabled ?? false,
    expiresAt,
  };
  reply.header('x-session-expires-at', String(expiresAt.getTime()));
  reply.header('x-session-idle-expires-at', String(idleExpiresAt.getTime()));
};

const authenticatePersonalAccessToken = async (
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
) => {
  try {
    const tokenHash = hashPersonalAccessToken(token);
    const tokenRecord = await personalAccessTokensRepo.findByTokenHash(tokenHash);
    if (!tokenRecord) {
      return reply.code(403).send({ error: 'Invalid or expired token' });
    }

    // Idle timeout: fall back to updatedAt for tokens that haven't been used yet, so a
    // freshly-issued PAT isn't compared against epoch 0. updatedAt — not createdAt — is the
    // correct anchor because renewForUser bumps updatedAt and clears lastUsedAt while leaving
    // createdAt alone, so a renewed token with an old createdAt would otherwise 403 instantly.
    const idleReference = tokenRecord.lastUsedAt ?? tokenRecord.updatedAt;
    if (Date.now() - idleReference.getTime() > getPatIdleTimeoutMs()) {
      return reply.code(403).send({ error: 'Invalid or expired token' });
    }

    request.auth = { userId: tokenRecord.userId, source: 'personalAccessToken' };

    const userContext = await loadAuthenticatedUserContext(request, reply, tokenRecord.userId, {
      expectedTokenVersion: tokenRecord.tokenVersionAtIssue,
    });
    if (!userContext) return;

    try {
      await personalAccessTokensRepo.markUsed(tokenHash);
    } catch (err) {
      request.log?.warn({ err }, 'Failed to update personal access token last-used timestamp');
    }
  } catch {
    return reply.code(403).send({ error: 'Invalid or expired token' });
  }
};

// Emits an `auth.permission_denied` audit row for an authenticated request that fails a
// role/permission guard, then sends the standard 403. `authenticateToken` runs first and sets
// `request.user`, so the audit entry always has a userId in this path. The 401 branches above
// do not audit (no user identity).
const denyForbidden = async (
  request: FastifyRequest,
  reply: FastifyReply,
  reason: 'role' | 'permission',
  required: string[],
) => {
  const routeLabel = `${request.method} ${(request as { routeOptions?: { url?: string } }).routeOptions?.url ?? request.url}`;
  await logAudit({
    request,
    action: 'auth.permission_denied',
    entityType: 'route',
    entityId: routeLabel,
    details: {
      targetLabel: routeLabel,
      secondaryLabel: reason,
      changedFields: required.toSorted(),
    },
  });
  return reply.code(403).send({ error: 'Insufficient permissions' });
};

export const requireRole = (...roles: NonEmptyGuardArgs) => {
  if (roles.length === 0) {
    throw new Error('requireRole requires at least one role');
  }

  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }

    if (!roles.includes(request.user.role)) {
      return denyForbidden(request, reply, 'role', roles);
    }
  };
};

export const requirePermission = (...permissions: NonEmptyGuardArgs) => {
  if (permissions.length === 0) {
    throw new Error('requirePermission requires at least one permission');
  }

  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }

    const userPermissions = request.user.permissions || [];
    const hasAll = permissions.every((permission) => hasPermission(userPermissions, permission));
    if (!hasAll) {
      return denyForbidden(request, reply, 'permission', permissions);
    }
  };
};

export const requireAnyPermission = (...permissions: string[]) => {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }

    const userPermissions = request.user.permissions || [];
    const hasAny = hasAnyPermission(userPermissions, permissions);
    if (!hasAny) {
      return denyForbidden(request, reply, 'permission', permissions);
    }
  };
};

export const requireScopedPermission = (resource: PermissionResource, action: PermissionAction) =>
  requireAnyPermission(...equivalentPermissionsFor(resource, action));

export const requireSessionAuth = async (request: FastifyRequest, reply: FastifyReply) => {
  if (request.auth?.source !== 'session') {
    await reply.code(403).send({ error: 'Session authentication required' });
  }
};
