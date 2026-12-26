import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import {
  ASSET_SCOPES,
  type AssetScope,
  LICENSE_TYPES,
  PLACEMENTS,
} from '../db/schema/inventory.ts';
import { RESALE_BILLING_FREQUENCIES } from '../db/schema/resales.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requirePermission } from '../middleware/auth.ts';
import * as inventoryRepo from '../repositories/inventoryRepo.ts';
import { standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { archiveImport, type ArchiveImport } from '../schemas/inventoryArchive.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { getUserVisibilityScope } from '../services/userVisibility.ts';
import { stageAudit, type AuditLogParams } from '../utils/audit.ts';
import {
  getForeignKeyViolation,
  getUniqueViolation,
  isTransactionAborted,
} from '../utils/db-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { numericForDb } from '../utils/parse.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { badRequest, forbidden } from '../utils/validation.ts';

const text = (maxLength = 255) => ({ type: 'string', maxLength, pattern: '\\S' });
const optional = (maxLength = 255) => ({ type: ['string', 'null'], maxLength });
const date = { type: ['string', 'null'], format: 'date', pattern: '^(?!0000)' };
const bool = { type: 'boolean' };
const version = { type: 'integer', minimum: 1, maximum: 2147483646 };
const identity = { id: text(50), version };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const array = (items: unknown) => ({ type: 'array', items });
const purchase = {
  supplier: optional(),
  purchasedOn: date,
  invoiceNumber: optional(100),
  notes: optional(4000),
  amount: { type: ['number', 'null'], minimum: 0, maximum: 9999999999999.99 },
};
const placement = {
  placement: { type: 'string', enum: PLACEMENTS },
  destination: optional(),
  effectiveOn: { ...date, type: 'string' },
};
const asset = {
  ...purchase,
  ...placement,
  code: text(100),
  type: text(50),
  userId: optional(50),
  recipientId: optional(50),
  brand: optional(100),
  model: optional(),
  serial: optional(),
  equipment: optional(2000),
  hasOsLicense: { type: ['boolean', 'null'] },
  hasOfficeLicense: { type: ['boolean', 'null'] },
  warrantyUntil: date,
};
const ownAsset = object({
  id: identity.id,
  code: asset.code,
  type: asset.type,
  typeName: text(100),
  brand: asset.brand,
  model: asset.model,
  serial: asset.serial,
  effectiveOn: placement.effectiveOn,
  warrantyUntil: date,
});
const subscription = {
  ...purchase,
  product: text(),
  supplier: text(),
  type: { type: 'string', enum: LICENSE_TYPES },
  active: bool,
  expiresOn: date,
  billingFrequency: { type: 'string', enum: RESALE_BILLING_FREQUENCIES },
};
const register = { type: 'string', enum: ASSET_SCOPES };
const option = {
  kind: { type: 'string', enum: ['flag', 'recipient', 'type'] },
  name: text(100),
  active: bool,
};
const catalogItem = object({
  ...identity,
  ...option,
  scope: { anyOf: [register, { type: 'null' }] },
});
const tags = ['inventory'];
const response = (schema: unknown, status = 200) => ({
  [status]: schema,
  ...standardRateLimitedErrorResponses,
});
const params = object({ id: identity.id });
const scope = (request: FastifyRequest) => {
  if (!request.user) throw new Error('Missing authenticated account');
  return { ...getUserVisibilityScope(request), viewerId: request.user.id };
};

type Body<T> = Omit<T, 'id' | 'amount'> & { amount?: number | null };
type AssetInput = Body<inventoryRepo.AssetWrite>;
type SubscriptionInput = Body<inventoryRepo.SubscriptionWrite>;
type OptionInput = Omit<inventoryRepo.OptionWrite, 'id' | 'scope'> & { scope?: AssetScope };
type Route<T> = { Params: { id: string }; Body: T };

const optionalText = (v?: string | null) => v?.trim() || null;
const purchaseValues = (b: AssetInput | SubscriptionInput) => ({
  supplier: optionalText(b.supplier),
  purchasedOn: b.purchasedOn ?? null,
  invoiceNumber: optionalText(b.invoiceNumber),
  notes: optionalText(b.notes),
  amount: numericForDb(b.amount ?? null),
});
const invalidAmount = (amount?: number | null) =>
  amount != null && Number(amount.toFixed(2)) !== amount;
const resultSchema = object({ id: identity.id });
class Rejected extends Error {
  constructor(readonly reason: 'missing' | 'stale' | 'ineligible' | 'duplicate' | 'typeInUse') {
    super(reason);
  }
}
const failures = {
  missing: [404, 'Asset not found'],
  stale: [409, 'Record changed, reload before saving'],
  ineligible: [400, 'Selection unavailable'],
  duplicate: [409, 'Name or code already in use'],
  typeInUse: [409, 'This type is in use. Reassign all linked assets before deleting it.'],
} as const;

async function mutate<T>(
  request: FastifyRequest,
  reply: FastifyReply,
  write: (
    tx: DbExecutor,
  ) => Promise<{ value: T; resourceId: string; audit?: Omit<AuditLogParams, 'request'> }>,
  acknowledge: (tx: DbExecutor, id: string) => Promise<T>,
) {
  const key = request.headers['idempotency-key'];
  const userId = scope(request).viewerId;
  // Fastify has already validated the JSON body and decoded the route parameters.
  const input = [request.params, request.body] as Parameters<typeof runMutation>[0]['input'];
  for (let attempt = 0; ; attempt++) {
    let notify: (() => Promise<void>) | undefined;
    try {
      const result = await runMutation<T>({
        userId,
        key: typeof key === 'string' ? key : undefined,
        action: request.method + ' ' + request.routeOptions.url,
        input,
        execute: async (tx) => {
          const { audit, ...receipt } = await write(tx);
          if (audit) notify = await stageAudit(tx, { ...audit, request });
          return receipt;
        },
        replay: async (tx, id) => {
          if (!id) throw new Error('Missing inventory receipt identifier');
          return acknowledge(tx, id);
        },
      });
      if (!result.replayed) await notify?.();
      return reply.code(request.method === 'POST' ? 201 : 200).send(result.value);
    } catch (error) {
      if (error instanceof Rejected) {
        const [status, message] = failures[error.reason];
        return reply.code(status).send({ error: message, errorCode: error.reason });
      }
      if (!isTransactionAborted(error)) throw error;
      if (attempt >= 2)
        return reply.code(503).send({ error: 'Concurrent change, retry the operation' });
      await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
    }
  }
}

async function save(
  request: FastifyRequest,
  reply: FastifyReply,
  entityType: string,
  id: string,
  write: (tx: DbExecutor) => Promise<inventoryRepo.WriteResult>,
  label?: string,
) {
  return mutate(
    request,
    reply,
    async (tx) => {
      let result;
      try {
        result = await write(tx);
      } catch (error) {
        if (getUniqueViolation(error)) throw new Rejected('duplicate');
        throw error;
      }
      if (result !== 'saved') throw new Rejected(result);
      return {
        value: { id },
        resourceId: id,
        audit: {
          action: entityType + (request.method === 'POST' ? '.created' : '.updated'),
          entityType,
          entityId: id,
          details: { targetLabel: label },
        },
      };
    },
    async (tx, id) => {
      if (
        entityType === 'internal_asset' &&
        !(await inventoryRepo.canViewAsset(scope(request), id, tx))
      )
        throw new Rejected('missing');
      return { id };
    },
  );
}

export default async function inventoryRoutes(fastify: FastifyInstance) {
  fastify.addHook('onRequest', authenticateToken);
  fastify.addHook('onRequest', fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT));
  const viewAssets = 'inventory.assets.view';
  // Free-text former employees have no account against which to check team visibility.
  const archiveAccess = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!scope(request).canViewAllUsers) return forbidden(reply, 'Full people visibility required');
  };
  const archiveFields = {
    code: asset.code,
    employee: optional(),
    effectiveOn: date,
    returnedOn: date,
  };
  fastify.post<{ Body: ArchiveImport }>(
    '/archive',
    {
      onRequest: [
        requirePermission(viewAssets, 'inventory.assets.history', 'inventory.assets.create'),
        archiveAccess,
      ],
      preValidation: async (request, reply) => {
        // Reject extra live-placement fields and invalid types before Fastify coerces them.
        const result = archiveImport.safeParse(request.body);
        if (!result.success) return badRequest(reply, 'Invalid archive rows');
        request.body = result.data;
      },
      schema: {
        tags,
        headers: mutationHeaders,
        summary:
          'Import historical records only. Omitted or null dates are unknown. Requires full people visibility.',
        body: object({
          rows: { ...array(object(archiveFields, ['code'])), minItems: 1, maxItems: 200 },
        }),
        response: response(
          object({
            id: identity.id,
            inserted: { type: 'integer' },
            duplicates: { type: 'integer' },
          }),
          201,
        ),
      },
    },
    async (request, reply) => {
      const { rows } = request.body;
      if (rows.some((r) => r.effectiveOn && r.returnedOn && r.returnedOn < r.effectiveOn))
        return badRequest(reply, 'Return precedes assignment');
      const id = generatePrefixedId('batch');
      const { viewerId } = scope(request);
      return mutate(
        request,
        reply,
        async (tx) => {
          const counts = await inventoryRepo.importArchive(
            rows.map((row) => ({
              ...row,
              employee: optionalText(row.employee),
              id: generatePrefixedId('arch'),
              batchId: id,
              actorId: viewerId,
            })),
            tx,
          );

          return {
            resourceId: id,
            value: { id, ...counts },
            audit: {
              action: 'asset_archive.imported',
              entityType: 'internal_asset',
              entityId: id,
              details: { counts },
            },
          };
        },
        async (tx, id) => {
          const inserted = await inventoryRepo.countBatch(id, tx);
          return { id, inserted, duplicates: rows.length - inserted };
        },
      );
    },
  );
  fastify.get<{ Querystring: Parameters<typeof inventoryRepo.listArchive>[0] }>(
    '/archive',
    {
      onRequest: [requirePermission(viewAssets, 'inventory.assets.history'), archiveAccess],
      schema: {
        tags,
        summary:
          'Read imported history by code or employee, latest imports first. Requires full people visibility.',
        querystring: object(
          {
            search: text(),
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 25 },
            offset: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 },
          },
          [],
        ),
        response: response(
          object({
            items: array(
              object({
                ...archiveFields,
                id: identity.id,
                recordedAt: { type: 'string', format: 'date-time' },
              }),
            ),
            nextOffset: { type: ['integer', 'null'] },
          }),
        ),
      },
    },
    async (request, reply) => {
      const { limit, offset } = request.query;
      const items = await inventoryRepo.listArchive({ ...request.query, limit: limit + 1 });
      return reply.header('Cache-Control', 'private, no-store').send({
        items: items.slice(0, limit),
        nextOffset: items.length > limit ? offset + limit : null,
      });
    },
  );
  const viewSubscriptions = 'inventory.subscriptions.view';
  const viewOwn = requirePermission('inventory.own_assets.view');
  fastify.get<{ Querystring: Parameters<typeof inventoryRepo.ownAssets>[1] }>(
    '/me/assets',
    {
      onRequest: [viewOwn],
      schema: {
        tags,
        summary: 'Current personal assignments and selected flags of the authenticated account',
        querystring: object(
          {
            id: identity.id,
            type: asset.type,
            userId: identity.id,
            search: text(),
            expiry: { type: 'string', enum: ['expired', 'soon', 'later', 'none'] },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 50 },
            offset: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 },
          },
          [],
        ),
        response: response(
          object({
            assets: array(ownAsset),
            flags: array(object({ id: identity.id, name: option.name, active: bool })),
            nextOffset: { type: ['integer', 'null'] },
          }),
        ),
      },
    },
    async (request, reply) => {
      const { viewerId } = scope(request);
      const { limit, offset } = request.query;
      const [rows, flags] = await Promise.all([
        inventoryRepo.ownAssets(viewerId, { ...request.query, limit: limit + 1 }),
        inventoryRepo.ownFlags(viewerId),
      ]);
      return reply.header('Cache-Control', 'private, no-store').send({
        assets: rows.slice(0, limit),
        flags,
        nextOffset: rows.length > limit ? offset + limit : null,
      });
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/me/assets/:id',
    {
      onRequest: [viewOwn],
      schema: {
        tags,
        params,
        summary: 'One current assignment of the authenticated account',
        response: response(ownAsset),
      },
    },
    async (request, reply) => {
      const [item] = await inventoryRepo.ownAssets(scope(request).viewerId, {
        id: request.params.id,
        limit: 1,
        offset: 0,
      });
      reply.header('Cache-Control', 'private, no-store');
      return item ?? reply.code(404).send({ error: 'Asset not found' });
    },
  );

  fastify.get<{ Querystring: { scope?: AssetScope } }>(
    '/assets',
    {
      onRequest: [requirePermission(viewAssets)],
      schema: {
        tags,
        summary: 'List visible assets, assignment options and personal flags',
        description:
          'Select personal or internal (including transfers) to get the corresponding assets and type choices. Without scope, lists all visible assets without a type directory.',
        querystring: object({ scope: register }, []),
        response: response(
          object({
            assets: array(object({ ...identity, ...asset })),
            fullVisibility: bool,
            catalog: array(catalogItem),
            people: array(
              object({
                id: identity.id,
                name: text(),
                enabled: bool,
                flagIds: array(identity.id),
                flagVersions: { type: 'object', additionalProperties: { type: 'integer' } },
              }),
            ),
          }),
        ),
      },
    },
    async (request) => inventoryRepo.listAssets(scope(request), request.query.scope),
  );

  fastify.get<{ Querystring: Parameters<typeof inventoryRepo.typePage>[0] }>(
    '/types',
    {
      onRequest: [requirePermission(viewAssets)],
      schema: {
        tags,
        summary: 'Page through one asset type catalog, including inactive types',
        description:
          'Filter by a case-insensitive substring of the name before counting and paging.',
        querystring: object(
          {
            scope: register,
            search: { type: 'string', maxLength: 100 },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            offset: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 },
          },
          ['scope'],
        ),
        response: response(object({ items: array(catalogItem), total: { type: 'integer' } })),
      },
    },
    async (request) => inventoryRepo.typePage(request.query),
  );

  fastify.delete<{ Params: { id: string }; Body: { scope: AssetScope; version: number } }>(
    '/options/:id',
    {
      onRequest: [requirePermission(viewAssets, 'inventory.assets.remove_type')],
      schema: {
        tags,
        params,
        headers: mutationHeaders,
        summary: 'Delete an unused asset type in the specified register',
        description:
          'Returns 409 for an outdated version or scope, or typeInUse if any asset still references this type.',
        body: object({ scope: register, version }),
        response: response(resultSchema),
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { scope, version } = request.body;
      return mutate(
        request,
        reply,
        async (tx) => {
          let deleted;
          try {
            deleted = await inventoryRepo.deleteType(id, scope, version, tx);
          } catch (error) {
            if (getForeignKeyViolation(error)) throw new Rejected('typeInUse');
            throw error;
          }
          if (!deleted) throw new Rejected('stale');
          return {
            value: { id },
            resourceId: id,
            audit: {
              action: 'inventory_option.deleted',
              entityType: 'inventory_option',
              entityId: id,
              details: { targetLabel: deleted.name },
            },
          };
        },
        async (_tx, id) => ({ id }),
      );
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/assets/:id/history',
    {
      preHandler: requireAction('inventory.assets.history'),
      onRequest: [requirePermission(viewAssets)],
      schema: {
        tags,
        params,
        summary: 'Placement history, latest first, scoped to visible people',
        response: response(
          array(
            object({
              ...placement,
              version,
              recordedAt: { type: 'string', format: 'date-time' },
              assigned: bool,
              userName: optional(),
              actorName: optional(),
              automatic: bool,
            }),
          ),
        ),
      },
    },
    async (request, reply) =>
      (await inventoryRepo.history(scope(request), request.params.id)) ??
      reply.code(404).send({ error: 'Asset not found' }),
  );

  fastify.get(
    '/subscriptions',
    {
      onRequest: [requirePermission(viewSubscriptions)],
      schema: {
        tags,
        summary: 'List internal subscriptions and perpetual licenses',
        response: response(array(object({ ...identity, ...subscription }))),
      },
    },
    async () => inventoryRepo.listSubscriptions(),
  );

  for (const editing of [false, true]) {
    const method = editing ? 'PUT' : 'POST';
    const action = editing ? 'update' : 'create';
    const suffix = editing ? '/:id' : '';
    const schema = (
      name: string,
      fields: Record<string, unknown>,
      required = Object.keys(fields),
    ) => ({
      tags,
      headers: mutationHeaders,
      summary: (editing ? 'Replace ' : 'Create ') + name,
      description: editing
        ? 'Send the current version and the complete record. A stale version returns HTTP 409.'
        : '',
      ...(editing ? { params } : {}),
      body: editing
        ? object({ ...fields, version }, [...required, 'version'])
        : object(fields, required),
      response: response(resultSchema, editing ? 200 : 201),
    });
    fastify.route<Route<AssetInput & { placementOnly?: boolean }>>({
      method,
      url: '/assets' + suffix,
      onRequest: [requirePermission(viewAssets, `inventory.assets.${action}`)],
      schema: editing
        ? {
            ...schema('internal asset', { ...asset, placementOnly: bool }, [
              'placement',
              'effectiveOn',
            ]),
            description:
              'Send version and a complete record, or placementOnly=true with placement fields and optional type to preserve other fields.',
          }
        : schema('internal asset', asset, ['code', 'type', 'placement', 'effectiveOn']),
      handler: async (request, reply) => {
        const b = request.body;
        const userId = optionalText(b.userId);
        const recipientId = optionalText(b.recipientId);
        if (
          invalidAmount(b.amount) ||
          (userId && b.placement !== 'personal') ||
          (b.placement === 'transferred') !== Boolean(recipientId) ||
          (b.placement === 'personal' && optionalText(b.destination))
        )
          return badRequest(reply, 'Invalid asset placement or amount');
        const id = editing ? request.params.id : generatePrefixedId('ast');
        const movement = {
          id,
          version: editing ? b.version : undefined,
          type: b.type,
          placement: b.placement,
          userId,
          recipientId,
          effectiveOn: b.effectiveOn,
          destination: b.placement === 'internal' ? optionalText(b.destination) : null,
        };
        if (editing && b.placementOnly) {
          if (
            Object.keys(b).some(
              (k) =>
                ![
                  'placementOnly',
                  'type',
                  'userId',
                  'recipientId',
                  'destination',
                  'placement',
                  'effectiveOn',
                  'version',
                ].includes(k),
            )
          )
            return badRequest(reply, 'Send placement fields only');
          return save(request, reply, 'internal_asset', id, (tx) =>
            inventoryRepo.saveAsset(
              scope(request),
              {
                ...movement,
                placementOnly: true,
              },
              tx,
            ),
          );
        }
        if (!b.code || !b.type) return badRequest(reply, 'Code and type are required');
        return save(
          request,
          reply,
          'internal_asset',
          id,
          (tx) =>
            inventoryRepo.saveAsset(
              scope(request),
              {
                ...purchaseValues(b),
                ...movement,
                code: b.code.trim(),
                brand: optionalText(b.brand),
                model: optionalText(b.model),
                serial: optionalText(b.serial),
                equipment: optionalText(b.equipment),
                hasOsLicense: b.hasOsLicense ?? null,
                hasOfficeLicense: b.hasOfficeLicense ?? null,
                warrantyUntil: b.warrantyUntil ?? null,
              },
              tx,
            ),
          b.code.trim(),
        );
      },
    });
    fastify.route<Route<OptionInput>>({
      method,
      url: '/options' + suffix,
      onRequest: [requirePermission(viewAssets)],
      preHandler: async (request, reply) => {
        const permission =
          request.body.kind === 'type'
            ? editing
              ? 'inventory.assets.edit_type'
              : 'inventory.assets.add_type'
            : 'inventory.catalog.update';
        return requireAction(permission)(request, reply);
      },
      schema: {
        ...schema(
          'asset type, user flag or transfer recipient',
          { ...option, scope: register },
          Object.keys(option),
        ),
        description:
          'For types, supply the original scope (personal or internal) and active=true. Legacy inactive types can be renamed or reactivated. Omit scope for flags and recipients. Include the current version on replacement.',
      },
      handler: async (request, reply) => {
        const { name, kind, active, version, scope } = request.body;
        if ((kind === 'type') !== (scope !== undefined) || (kind === 'type' && !editing && !active))
          return badRequest(reply, 'Only asset types require a scope. New types must be active.');
        const id = editing ? request.params.id : generatePrefixedId('opt');
        return save(
          request,
          reply,
          'inventory_option',
          id,
          (tx) =>
            inventoryRepo.saveOption(
              {
                id,
                version: editing ? version : undefined,
                kind,
                scope: scope ?? null,
                active,
                name: name.trim(),
              },
              tx,
            ),
          name.trim(),
        );
      },
    });
    fastify.route<Route<SubscriptionInput>>({
      method,
      url: '/subscriptions' + suffix,
      onRequest: [requirePermission(viewSubscriptions, `inventory.subscriptions.${action}`)],
      schema: schema('internal subscription', subscription, [
        'product',
        'supplier',
        'type',
        'active',
        'billingFrequency',
      ]),
      handler: async (request, reply) => {
        const b = request.body;
        if (
          invalidAmount(b.amount) ||
          (b.type === 'perpetual' && (b.expiresOn || b.billingFrequency !== 'one_time')) ||
          (b.type === 'ongoing' && b.billingFrequency === 'one_time') ||
          (b.type === 'term' && !b.expiresOn) ||
          (b.expiresOn && b.purchasedOn && b.expiresOn < b.purchasedOn)
        )
          return badRequest(reply, 'Invalid term, dates or amount');
        const id = editing ? request.params.id : generatePrefixedId('sub');
        return save(
          request,
          reply,
          'internal_subscription',
          id,
          (tx) =>
            inventoryRepo.saveSubscription(
              {
                ...purchaseValues(b),
                id,
                version: editing ? b.version : undefined,
                product: b.product.trim(),
                supplier: b.supplier.trim(),
                type: b.type,
                active: b.active,
                expiresOn: b.expiresOn ?? null,
                billingFrequency: b.billingFrequency,
              },
              tx,
            ),
          b.product.trim(),
        );
      },
    });
  }

  fastify.put<{
    Params: { userId: string; flagId: string };
    Body: { enabled: boolean; version?: number };
  }>(
    '/people/:userId/flags/:flagId',
    {
      onRequest: [
        requirePermission(viewAssets, 'inventory.assets.update', 'inventory.assets.flags'),
      ],
      schema: {
        tags,
        headers: mutationHeaders,
        summary: 'Toggle an active flag for a visible account',
        description:
          'Send the current flagVersions[flagId] from the directory, or 0 if absent. Omitting version skips the stale-write check.',
        params: object({ userId: identity.id, flagId: identity.id }),
        body: object({ enabled: bool, version: { ...version, minimum: 0 } }, ['enabled']),
        response: response(object({ enabled: bool })),
      },
    },
    async (request, reply) => {
      const { userId, flagId } = request.params;
      const { enabled } = request.body;
      return mutate(
        request,
        reply,
        async (tx) => {
          const result = await inventoryRepo.setFlag(
            scope(request),
            userId,
            flagId,
            enabled,
            request.body.version,
            tx,
          );
          if (result === 'ineligible' || result === 'stale') throw new Rejected(result);
          const audit =
            result === 'unchanged'
              ? undefined
              : {
                  action: enabled ? 'inventory_flag.assigned' : 'inventory_flag.removed',
                  entityType: 'inventory_flag',
                  entityId: flagId,
                  details: { targetLabel: userId },
                };
          return { resourceId: flagId, value: { enabled }, audit };
        },
        async (tx) => {
          if (!(await inventoryRepo.flagAvailable(scope(request), userId, flagId, tx)))
            throw new Rejected('ineligible');
          return { enabled };
        },
      );
    },
  );
}
