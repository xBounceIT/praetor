import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  DENSITIES,
  type Density,
  TABLE_PAGE_SIZES,
  type TablePageSize,
} from '../db/schema/settings.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requireSessionAuth } from '../middleware/auth.ts';
import * as mcpTokensRepo from '../repositories/mcpTokensRepo.ts';
import * as personalAccessTokensRepo from '../repositories/personalAccessTokensRepo.ts';
import * as rolesRepo from '../repositories/rolesRepo.ts';
import * as settingsRepo from '../repositories/settingsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import {
  generatePersonalAccessToken,
  getPersonalAccessTokenDisplayPrefix,
  hashPersonalAccessToken,
} from '../utils/personal-access-token.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  forbidden,
  optionalEmail,
  optionalEnum,
  optionalNonEmptyString,
  requireNonEmptyString,
} from '../utils/validation.ts';

const MAX_RIL_TRANSFER_VALUE_LENGTH = 64;

const rilWeekdayTransferDefaultsSchema = {
  type: 'object',
  properties: Object.fromEntries(
    settingsRepo.RIL_WEEKDAYS.map((day) => [
      day,
      { type: 'string', maxLength: MAX_RIL_TRANSFER_VALUE_LENGTH },
    ]),
  ),
  additionalProperties: false,
} as const;

// Set of valid weekday keys for O(1) membership checks inside the sanitizer loop below.
const RIL_WEEKDAY_SET: ReadonlySet<string> = new Set(settingsRepo.RIL_WEEKDAYS);

// Sanitize the per-weekday default-transfer map: drop unknown keys, trim values, and omit
// blanks (a blank means "no default for that day"). `undefined` means the field was not sent,
// so the existing column is preserved; an object (even `{}`) replaces the stored value.
const parseRilWeekdayTransferDefaults = (
  value: unknown,
):
  | { ok: true; value: settingsRepo.RilWeekdayTransferDefaults | null }
  | { ok: false; message: string } => {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, message: 'rilWeekdayTransferDefaults must be an object' };
  }
  const out: settingsRepo.RilWeekdayTransferDefaults = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!RIL_WEEKDAY_SET.has(key)) {
      return { ok: false, message: `rilWeekdayTransferDefaults has an invalid weekday: ${key}` };
    }
    if (typeof raw !== 'string') {
      return { ok: false, message: `rilWeekdayTransferDefaults.${key} must be a string` };
    }
    const trimmed = raw.trim();
    if (trimmed.length > MAX_RIL_TRANSFER_VALUE_LENGTH) {
      return { ok: false, message: `rilWeekdayTransferDefaults.${key} is too long` };
    }
    if (trimmed) out[key] = trimmed;
  }
  return { ok: true, value: out };
};

const defaultTableRowsPerPageSchema = {
  type: 'integer',
  nullable: true,
  enum: [...TABLE_PAGE_SIZES, null],
  description: 'Default rows per page for tables without an override; null uses the table default',
} as const;

const settingsSchema = {
  type: 'object',
  properties: {
    fullName: { type: 'string' },
    email: { type: 'string' },
    language: { type: 'string', enum: [...settingsRepo.LANGUAGES] },
    rilWeekdayTransferDefaults: rilWeekdayTransferDefaultsSchema,
    defaultTableRowsPerPage: defaultTableRowsPerPageSchema,
    density: { type: 'string', enum: [...DENSITIES] },
  },
  required: [
    'fullName',
    'email',
    'language',
    'rilWeekdayTransferDefaults',
    'defaultTableRowsPerPage',
    'density',
  ],
} as const;

const settingsUpdateBodySchema = {
  type: 'object',
  properties: {
    expectedRilWeekdayTransferDefaults: {
      ...rilWeekdayTransferDefaultsSchema,
      description:
        'For RIL-only edits, send the original defaults. Only changed weekdays are applied. A conflicting weekday returns 409.',
    },
    expectedProfile: {
      type: 'object',
      description:
        'For profile-only edits, send original values of exactly the edited fields. A stale value returns 409 without applying any changes.',
      properties: { fullName: { type: 'string' }, email: { type: 'string' } },
      additionalProperties: false,
      minProperties: 1,
    },
    fullName: { type: 'string', description: 'At most 255 characters after trimming whitespace.' },
    email: { type: 'string' },
    language: { type: 'string', enum: [...settingsRepo.LANGUAGES] },
    rilWeekdayTransferDefaults: rilWeekdayTransferDefaultsSchema,
    defaultTableRowsPerPage: defaultTableRowsPerPageSchema,
    density: { type: 'string', enum: [...DENSITIES] },
  },
} as const;

const mcpTokenSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    roleId: { type: 'string' },
    roleName: { type: 'string' },
    name: { type: 'string' },
    tokenPrefix: { type: 'string' },
    scope: { type: 'string', enum: [...mcpTokensRepo.MCP_TOKEN_SCOPES] },
    createdAt: { type: 'number' },
    lastUsedAt: { type: ['number', 'null'] },
  },
  required: ['id', 'roleId', 'roleName', 'name', 'tokenPrefix', 'scope', 'createdAt', 'lastUsedAt'],
} as const;

const mcpTokenCreateBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    scope: { type: 'string', enum: [...mcpTokensRepo.MCP_TOKEN_SCOPES] },
  },
  required: ['name'],
} as const;

const attachMcpTokenRoleNames = async (tokens: mcpTokensRepo.McpTokenSummary[]) => {
  const roleIds = Array.from(new Set(tokens.map((token) => token.roleId)));
  const rolesById = await rolesRepo.listByIds(roleIds);
  return tokens.map((token) => ({
    ...token,
    roleName: rolesById.get(token.roleId)?.name ?? token.roleId,
  }));
};

const mcpTokenCreateResponseSchema = {
  type: 'object',
  properties: {
    token: mcpTokenSchema,
    rawToken: { type: 'string' },
  },
  required: ['token', 'rawToken'],
} as const;

const MAX_ACTIVE_MCP_TOKENS_PER_USER = 20;

const personalAccessTokenSchema = {
  type: 'object',
  properties: {
    tokenPrefix: { type: 'string' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
    lastUsedAt: { type: 'string', format: 'date-time', nullable: true },
    token: { type: 'string' },
  },
  required: ['tokenPrefix', 'createdAt', 'updatedAt', 'lastUsedAt'],
} as const;

const toIsoString = (value: Date | string) =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapPersonalAccessTokenResponse = (
  record: personalAccessTokensRepo.PersonalAccessTokenRecord,
  token?: string,
) => ({
  tokenPrefix: record.tokenPrefix,
  createdAt: toIsoString(record.createdAt),
  updatedAt: toIsoString(record.updatedAt),
  lastUsedAt: record.lastUsedAt ? toIsoString(record.lastUsedAt) : null,
  ...(token ? { token } : {}),
});

const buildTokenParts = () => {
  const token = generatePersonalAccessToken();
  return {
    token,
    tokenHash: hashPersonalAccessToken(token),
    tokenPrefix: getPersonalAccessTokenDisplayPrefix(token),
  };
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - Get current user's settings
  fastify.get(
    '/',
    {
      onRequest: [fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT), authenticateToken],
      schema: {
        tags: ['settings'],
        summary: 'Get current user settings',
        response: {
          200: settingsSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      return settingsRepo.getOrCreateForUser(request.user.id, {
        fullName: request.user.name ?? null,
        email: `${request.user.username}@example.com`,
      });
    },
  );

  // PUT / - Update settings
  fastify.put(
    '/',
    {
      preHandler: requireAction('settings.update'),
      onRequest: [authenticateToken],
      schema: {
        tags: ['settings'],
        summary: 'Update settings',
        body: settingsUpdateBodySchema,
        response: {
          200: settingsSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const {
        expectedRilWeekdayTransferDefaults,
        expectedProfile,
        fullName,
        email,
        language,
        rilWeekdayTransferDefaults,
        defaultTableRowsPerPage,
        density,
      } = request.body as {
        expectedRilWeekdayTransferDefaults?: unknown;
        expectedProfile?: settingsRepo.ProfileFields;
        fullName?: string;
        email?: string;
        language?: string;
        rilWeekdayTransferDefaults?: unknown;
        density?: Density;
        defaultTableRowsPerPage?: TablePageSize | null;
      };
      const fullNameResult = optionalNonEmptyString(fullName, 'fullName');
      if (!fullNameResult.ok) return badRequest(reply, fullNameResult.message);
      if (fullNameResult.value && Array.from(fullNameResult.value).length > 255) {
        return badRequest(reply, 'fullName must be at most 255 characters');
      }

      const emailResult = optionalEmail(email, 'email');
      if (!emailResult.ok) return badRequest(reply, emailResult.message);

      const languageResult = optionalEnum(language, settingsRepo.LANGUAGES, 'language');
      if (!languageResult.ok) return badRequest(reply, languageResult.message);

      const weekdayTransferResult = parseRilWeekdayTransferDefaults(rilWeekdayTransferDefaults);
      if (!weekdayTransferResult.ok) return badRequest(reply, weekdayTransferResult.message);

      if (expectedRilWeekdayTransferDefaults !== undefined) {
        const expected = parseRilWeekdayTransferDefaults(expectedRilWeekdayTransferDefaults);
        if (
          !expected.ok ||
          !expected.value ||
          !weekdayTransferResult.value ||
          expectedProfile !== undefined ||
          fullName !== undefined ||
          email !== undefined ||
          language !== undefined ||
          density !== undefined ||
          defaultTableRowsPerPage !== undefined
        ) {
          return badRequest(reply, 'Expected defaults require an RIL-only update');
        }
        const updated = await settingsRepo.updateRilDefaults(
          request.user.id,
          weekdayTransferResult.value,
          expected.value,
        );
        if (!updated)
          return reply.code(409).send({ error: 'Weekday changed. Reload before saving.' });
        return updated;
      }

      // Identity fields (name, email) are mastered by the upstream IdP for
      // non-local users; their UI preferences stay editable.
      if (fullNameResult.value !== null || emailResult.value !== null) {
        const userCore = await usersRepo.findCoreById(request.user.id);
        if (userCore && userCore.authMethod !== 'local') {
          return forbidden(reply, 'Profile is managed by the identity provider');
        }
      }

      if (expectedProfile !== undefined) {
        if (
          language !== undefined ||
          rilWeekdayTransferDefaults !== undefined ||
          density !== undefined ||
          defaultTableRowsPerPage !== undefined ||
          (expectedProfile.fullName !== undefined) !== (fullNameResult.value !== null) ||
          (expectedProfile.email !== undefined) !== (emailResult.value !== null) ||
          (fullNameResult.value === null && emailResult.value === null)
        ) {
          return badRequest(
            reply,
            'Expected original values for exactly the edited profile fields',
          );
        }
        const updated = await settingsRepo.updateProfileForUser(
          request.user.id,
          {
            ...(fullNameResult.value !== null && { fullName: fullNameResult.value }),
            ...(emailResult.value !== null && { email: emailResult.value }),
          },
          expectedProfile,
        );
        if (!updated) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Profile changed. Reload before saving.',
            action: 'settings.update.conflict',
            entityType: 'settings',
          });
        }
        return updated;
      }

      return settingsRepo.upsertForUser(request.user.id, {
        fullName: fullNameResult.value,
        email: emailResult.value,
        language: languageResult.value,
        rilWeekdayTransferDefaults: weekdayTransferResult.value,
        ...(density === undefined ? {} : { density }),
        ...(defaultTableRowsPerPage === undefined ? {} : { defaultTableRowsPerPage }),
      });
    },
  );

  // GET /mcp-tokens - List current user's active MCP tokens
  fastify.get(
    '/mcp-tokens',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireSessionAuth,
      ],
      schema: {
        tags: ['settings'],
        summary: 'List current user MCP tokens (session-only)',
        response: {
          200: { type: 'array', items: mcpTokenSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      return attachMcpTokenRoleNames(await mcpTokensRepo.listForUser(request.user.id));
    },
  );

  // POST /mcp-tokens - Create current user's MCP token
  fastify.post(
    '/mcp-tokens',
    {
      preHandler: requireAction('access.mcp.issue'),
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireSessionAuth,
      ],
      schema: {
        tags: ['settings'],
        summary: 'Create current user MCP token (session-only)',
        description:
          'Requires access.mcp.issue and access.mcp.view. Full scope also requires access.mcp.write. Role grants and token scope are checked on every request.',
        body: mcpTokenCreateBodySchema,
        response: {
          201: mcpTokenCreateResponseSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { name, scope } = request.body as { name?: unknown; scope?: unknown };
      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return badRequest(reply, nameResult.message);
      if (nameResult.value.length > 120) return badRequest(reply, 'name is too long');

      const scopeResult = optionalEnum(scope, mcpTokensRepo.MCP_TOKEN_SCOPES, 'scope');
      if (!scopeResult.ok) return badRequest(reply, scopeResult.message);

      if (
        !request.user.permissions.includes('access.mcp.view') ||
        ((scopeResult.value ?? 'full') === 'full' &&
          !request.user.permissions.includes('access.mcp.write'))
      )
        return reply.code(403).send({ error: 'MCP scope not permitted' });
      const activeTokens = await mcpTokensRepo.listForUser(request.user.id);
      if (activeTokens.length >= MAX_ACTIVE_MCP_TOKENS_PER_USER) {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Maximum active MCP token limit reached',
          action: 'mcp_token.create.conflict',
          entityType: 'mcp_token',
          details: { secondaryLabel: 'token_limit_reached' },
        });
      }

      // Resolve display metadata before the irreversible one-time secret is persisted. If this
      // lookup fails, no token is created whose raw value cannot be returned to the caller.
      const role = await rolesRepo.findById(request.user.role);
      const rawToken = mcpTokensRepo.generateRawToken();
      const token = await mcpTokensRepo.createForUser({
        id: generatePrefixedId('mcp-token'),
        userId: request.user.id,
        roleId: request.user.role,
        name: nameResult.value,
        rawToken,
        scope: scopeResult.value ?? 'full',
      });

      return reply.code(201).send({
        token: { ...token, roleName: role?.name ?? request.user.role },
        rawToken,
      });
    },
  );

  // DELETE /mcp-tokens/:id - Revoke current user's MCP token
  fastify.delete(
    '/mcp-tokens/:id',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireSessionAuth,
      ],
      schema: {
        tags: ['settings'],
        summary: 'Revoke current user MCP token (session-only)',
        params: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        response: {
          204: { type: 'null' },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const { id } = request.params as { id?: unknown };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const revoked = await mcpTokensRepo.revokeForUser(idResult.value, request.user.id);
      if (!revoked) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'MCP token not found',
          action: 'mcp_token.delete.not_found',
          entityType: 'mcp_token',
          entityId: idResult.value,
        });
      }

      return reply.code(204).send();
    },
  );

  // GET /personal-access-token - Get current user's PAT metadata, creating one if missing
  fastify.get(
    '/personal-access-token',
    {
      onRequest: [authenticateToken, requireSessionAuth],
      schema: {
        tags: ['settings'],
        summary: 'Get current user personal access token metadata (session-only)',
        response: {
          200: personalAccessTokenSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const existing = await personalAccessTokensRepo.findByUserId(request.user.id);
      if (existing) return mapPersonalAccessTokenResponse(existing);

      const nextToken = buildTokenParts();
      const { record, created } = await personalAccessTokensRepo.createForUserIfMissing(
        request.user.id,
        nextToken.tokenHash,
        nextToken.tokenPrefix,
      );

      return mapPersonalAccessTokenResponse(record, created ? nextToken.token : undefined);
    },
  );

  // POST /personal-access-token/renew - Rotate current user's PAT
  fastify.post(
    '/personal-access-token/renew',
    {
      preHandler: requireAction('access.personal.renew'),
      onRequest: [authenticateToken, requireSessionAuth],
      schema: {
        tags: ['settings'],
        summary: 'Renew current user personal access token (session-only)',
        response: {
          200: personalAccessTokenSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const nextToken = buildTokenParts();
      const record = await personalAccessTokensRepo.renewForUser(
        request.user.id,
        nextToken.tokenHash,
        nextToken.tokenPrefix,
      );

      return mapPersonalAccessTokenResponse(record, nextToken.token);
    },
  );
}
