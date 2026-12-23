import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken } from '../middleware/auth.ts';
import * as packagesRepo from '../repositories/productPackagesRepo.ts';
import { standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { logAudit } from '../utils/audit.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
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

async function save(request: FastifyRequest, reply: FastifyReply, legacy: boolean) {
  const creating = request.method === 'POST';
  const id = creating ? generatePrefixedId('pkg') : (request.params as { id: string }).id;
  const data = request.body as Omit<packagesRepo.CatalogEntry, 'id'>;
  const items = data.items.map(({ productId, quantity }) => ({
    productId: productId.trim(),
    ...(legacy && { quantity }),
  }));
  if (
    legacy &&
    items.some(({ quantity }) => quantity === undefined || Number(quantity.toFixed(2)) !== quantity)
  )
    return badRequest(reply, 'Use quantities with at most two decimals');
  if (new Set(items.map((item) => item.productId)).size !== items.length)
    return badRequest(reply, 'Use distinct products');
  const notes = legacy || data.notes === undefined ? undefined : data.notes?.trim() || null;
  const name = data.name.trim();
  const packageCode = legacy ? undefined : data.packageCode;
  let result;
  try {
    result = await packagesRepo.save(
      { id, name, packageCode, notes, items },
      { create: creating, legacy },
    );
    if (result === 'missing') return reply.code(404).send({ error: 'Package not found' });
    if (result === 'unavailable') return badRequest(reply, 'One or more products are unavailable');
  } catch (error) {
    const conflict = getUniqueViolation(error);
    if (conflict)
      return reply.code(409).send({
        error:
          conflict.constraint === 'idx_product_packages_code'
            ? 'Package code already in use'
            : 'Package name already in use',
      });
    throw error;
  }
  await logAudit({
    request,
    action: creating ? 'product_package.created' : 'product_package.updated',
    entityType: 'product_package',
    entityId: id,
    details: {
      targetLabel: name,
      secondaryLabel: result.packageCode ?? undefined,
      counts: { items: items.length },
    },
  });
  return reply.code(creating ? 201 : 200).send(legacy ? { id, name, items } : result);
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
  const handler = (request: FastifyRequest, reply: FastifyReply) => save(request, reply, legacy);
  app.addHook('onRequest', authenticateToken);
  app.addHook('onRequest', requireAction('catalog.internal_listing.view'));
  app.addHook('onRequest', requireAction('catalog.internal_listing.view_packages'));
  app.addHook('onRequest', app.rateLimit(STANDARD_ROUTE_RATE_LIMIT));
  app.get(
    '/',
    {
      schema: {
        ...common,
        summary: 'List product packages in selection order without prices',
        response: { 200: { type: 'array', items: entry }, ...errors },
      },
    },
    async () => packagesRepo.list(legacy),
  );
  app.post(
    '/',
    {
      onRequest: [requireAction('catalog.internal_listing.add_package')],
      preValidation,
      schema: {
        ...common,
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
        summary: 'Delete product package',
        params,
        response: { 204: { type: 'null' }, ...errors },
      },
    },
    async (request, reply) => {
      const removed = await packagesRepo.remove((request.params as { id: string }).id);
      if (!removed) return reply.code(404).send({ error: 'Package not found' });
      await logAudit({
        request,
        action: 'product_package.deleted',
        entityType: 'product_package',
        entityId: removed.id,
        details: { targetLabel: removed.name, secondaryLabel: removed.packageCode ?? undefined },
      });
      return reply.code(204).send();
    },
  );
}
