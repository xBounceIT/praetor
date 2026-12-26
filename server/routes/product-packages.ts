import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken } from '../middleware/auth.ts';
import * as packagesRepo from '../repositories/productPackagesRepo.ts';
import { standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { stageAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
import { NotFoundError } from '../utils/http-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import {
  PACKAGE_CODE_MAX_LENGTH,
  PACKAGE_CODE_PATTERN,
  PACKAGE_MAX_PRODUCTS,
  PACKAGE_NOTES_MAX_LENGTH,
  packageNameSchema,
} from '../utils/packageGroup.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { badRequest } from '../utils/validation.ts';

const id = { ...packageNameSchema, maxLength: 50 };
const params = { type: 'object', properties: { id }, required: ['id'] };
const code = {
  type: 'string',
  maxLength: PACKAGE_CODE_MAX_LENGTH,
  pattern: PACKAGE_CODE_PATTERN.source,
  description:
    'Unique case-sensitive catalog code. Required on creation. Omit on update to keep the stored code, including an unassigned legacy code.',
};
const itemList = { type: 'array', minItems: 1, maxItems: PACKAGE_MAX_PRODUCTS };
const linksBody = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: packageNameSchema,
    packageCode: code,
    notes: {
      type: ['string', 'null'],
      maxLength: PACKAGE_NOTES_MAX_LENGTH,
      pattern: '^[^\\x00]*$',
      description:
        'Internal catalog notes. Omit on update to keep existing text. Null or blank clears it. Never copied to customer documents.',
    },
    items: {
      ...itemList,
      description: 'Ordered links to distinct catalog products. Set quantities on document lines.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { productId: id },
        required: ['productId'],
      },
    },
  },
  required: ['name', 'items'],
};
// Keep the original productId/quantity contract for existing tabs and integrations.
const legacyBody = {
  ...linksBody,
  properties: {
    name: packageNameSchema,
    items: {
      ...itemList,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          productId: id,
          quantity: { type: 'number', minimum: 0.01, maximum: 99999999.99 },
        },
        required: ['productId', 'quantity'],
      },
    },
  },
};
const errors = standardRateLimitedErrorResponses;

// Reject old quantity-bearing payloads before Ajv can silently strip fields or coerce IDs.
async function validatePackage(request: FastifyRequest, reply: FastifyReply) {
  const input = (request.body ?? {}) as { packageCode?: unknown; notes?: unknown; items?: unknown };
  const { notes, items, packageCode } = input;
  if (packageCode !== undefined) {
    if (typeof packageCode !== 'string') return badRequest(reply, 'Package code must be text');
    input.packageCode = packageCode.trim();
  }
  if (
    !Array.isArray(items) ||
    items.some(
      (item) => !item || typeof item.productId !== 'string' || Object.keys(item).length !== 1,
    )
  )
    return badRequest(reply, 'Each package item must contain only a productId');
  if (notes != null && (typeof notes !== 'string' || /\p{Surrogate}/u.test(notes)))
    return badRequest(reply, 'Package notes must be valid text or null');
}

const version = {
  type: 'string',
  pattern: '^[a-f0-9]{64}$',
  description: 'Current aggregate version, shared by both API variants.',
};
const precondition = {
  type: 'object',
  properties: {
    expectedVersion: {
      ...version,
      description: 'Required on keyed replacement and deletion. Read with GET ?withVersion=true.',
    },
  },
};

function parseEntry(request: FastifyRequest, legacy: boolean) {
  const data = request.body as Omit<packagesRepo.CatalogEntry, 'id'>;
  const items = data.items.map(({ productId, quantity }) => ({
    productId: productId.trim(),
    ...(legacy && { quantity }),
  }));
  if (
    legacy &&
    items.some(({ quantity }) => quantity === undefined || Number(quantity.toFixed(2)) !== quantity)
  )
    throw Object.assign(new Error('Use quantities with at most two decimals'), { statusCode: 400 });
  if (new Set(items.map((item) => item.productId)).size !== items.length)
    throw Object.assign(new Error('Use distinct products'), { statusCode: 400 });
  const notes = legacy || data.notes === undefined ? undefined : data.notes?.trim() || null;
  const name = data.name.trim();
  const packageCode = legacy ? undefined : data.packageCode;
  return {
    name,
    items,
    ...(packageCode !== undefined && { packageCode }),
    ...(notes !== undefined && { notes }),
  };
}

async function mutate(request: FastifyRequest, reply: FastifyReply, legacy: boolean) {
  if (!assertAuthenticated(request, reply)) return;
  const key = request.headers['idempotency-key'];
  if (Array.isArray(key)) return badRequest(reply, 'Invalid Idempotency-Key');
  const creating = request.method === 'POST';
  const deleting = request.method === 'DELETE';
  const target = creating ? null : (request.params as { id: string }).id;
  const expected = creating
    ? null
    : ((request.query as { expectedVersion?: string }).expectedVersion ?? null);
  if (key && !creating && !expected) return badRequest(reply, 'expectedVersion is required');
  const entry = deleting ? null : parseEntry(request, legacy);
  let publish: (() => Promise<void>) | undefined;
  try {
    const { value, replayed } = await runMutation<packagesRepo.CatalogEntry | null>({
      userId: request.user.id,
      key,
      action: 'product_package.' + request.method,
      input: { legacy, target, expected, entry },
      execute: async (tx) => {
        const id = target ?? generatePrefixedId('pkg');
        if (expected) await packagesRepo.checkVersion(id, expected, tx);
        const saved = entry
          ? await packagesRepo.save({ id, ...entry }, { create: creating, legacy }, tx)
          : await packagesRepo.remove(id, tx);
        if (!saved || saved === 'missing') throw new NotFoundError('Package');
        if (saved === 'unavailable')
          throw Object.assign(new Error('One or more products are unavailable'), {
            statusCode: 400,
          });
        publish = await stageAudit(tx, {
          request,
          action: deleting
            ? 'product_package.deleted'
            : creating
              ? 'product_package.created'
              : 'product_package.updated',
          entityType: 'product_package',
          entityId: id,
          details: {
            targetLabel: saved.name,
            secondaryLabel: saved.packageCode ?? undefined,
            ...(entry && { counts: { items: entry.items.length } }),
          },
        });
        const value = deleting ? null : await packagesRepo.readPackage(id, legacy, tx);
        return { value, resourceId: id };
      },
      replay: async (tx, id) => {
        if (deleting) return null;
        if (!id) throw new NotFoundError('Package');
        return packagesRepo.readPackage(id, legacy, tx);
      },
    });
    if (!replayed) await publish?.();
    if (!value) return reply.code(204).send();
    if (!key && !expected) delete value.version;
    return reply.code(creating ? 201 : 200).send(value);
  } catch (error) {
    const conflict = getUniqueViolation(error);
    if (
      conflict?.constraint === 'idx_product_packages_code' ||
      conflict?.constraint === 'idx_product_packages_name'
    )
      return reply.code(409).send({
        error:
          conflict.constraint === 'idx_product_packages_code'
            ? 'Package code already in use'
            : 'Package name already in use',
      });
    throw error;
  }
}

export default async function productPackageRoutes(
  app: FastifyInstance,
  { legacy = false }: { legacy?: boolean },
) {
  const body = legacy ? legacyBody : linksBody;
  const entry = {
    ...body,
    properties: {
      id,
      version,
      ...body.properties,
      ...(!legacy && { packageCode: { ...code, type: ['string', 'null'] } }),
    },
    required: ['id', ...body.required],
  };
  const common = {
    tags: ['products'],
    ...(legacy && {
      deprecated: true,
      description:
        'Compatibility route for items with quantity. Use /api/v2/product-packages for product links, package codes and internal notes.',
    }),
  };
  const preValidation = legacy ? undefined : validatePackage;
  const handler = (request: FastifyRequest, reply: FastifyReply) => mutate(request, reply, legacy);
  app.addHook('onRequest', authenticateToken);
  app.addHook('onRequest', requireAction('catalog.internal_listing.view'));
  app.addHook('onRequest', requireAction('catalog.internal_listing.view_packages'));
  app.addHook('onRequest', app.rateLimit(STANDARD_ROUTE_RATE_LIMIT));
  app.get(
    '/',
    {
      schema: {
        ...common,
        querystring: { type: 'object', properties: { withVersion: { type: 'boolean' } } },
        summary: 'List product packages in selection order without prices',
        response: { 200: { type: 'array', items: entry }, ...errors },
      },
    },
    async (request) =>
      packagesRepo.list(
        legacy,
        undefined,
        (request.query as { withVersion?: boolean }).withVersion,
      ),
  );
  app.post(
    '/',
    {
      onRequest: [requireAction('catalog.internal_listing.add_package')],
      preValidation,
      schema: {
        ...common,
        headers: mutationHeaders,
        summary: 'Create product package',
        body: legacy ? body : { ...body, required: [...body.required, 'packageCode'] },
        response: { 201: entry, ...errors },
      },
    },
    handler,
  );
  app.put(
    '/:id',
    {
      onRequest: [requireAction('catalog.internal_listing.edit_package')],
      preValidation,
      schema: {
        ...common,
        headers: mutationHeaders,
        querystring: precondition,
        summary: 'Replace product package',
        params,
        body,
        response: { 200: entry, ...errors },
      },
    },
    handler,
  );
  app.delete(
    '/:id',
    {
      onRequest: [requireAction('catalog.internal_listing.remove_package')],
      schema: {
        ...common,
        headers: mutationHeaders,
        querystring: precondition,
        summary: 'Delete product package',
        params,
        response: { 204: { type: 'null' }, ...errors },
      },
    },
    handler,
  );
}
