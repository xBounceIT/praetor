import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken } from '../middleware/auth.ts';
import * as packagesRepo from '../repositories/productPackagesRepo.ts';
import { standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { logAudit } from '../utils/audit.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import {
  PACKAGE_NOTES_MAX_LENGTH,
  packageNameSchema,
  type ProductPackage,
} from '../utils/packageGroup.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { badRequest } from '../utils/validation.ts';

const id = { ...packageNameSchema, maxLength: 50 };
const params = { type: 'object', properties: { id }, required: ['id'] };
const body = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: packageNameSchema,
    notes: {
      type: ['string', 'null'],
      maxLength: PACKAGE_NOTES_MAX_LENGTH,
      pattern: '^[^\\x00]*$',
      description:
        'Internal catalog notes. Omit on update to keep existing text. Null or blank clears it. Never copied to customer documents.',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 500,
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
  required: ['name', 'items'],
};
const entry = {
  ...body,
  properties: { id, ...body.properties },
  required: ['id', ...body.required],
};
const tags = ['products'];
const errors = standardRateLimitedErrorResponses;

// Validate before Ajv can coerce numbers or single-element arrays into strings.
async function validateNotes(request: FastifyRequest, reply: FastifyReply) {
  const notes = (request.body as { notes?: unknown } | null)?.notes;
  if (notes != null && (typeof notes !== 'string' || /\p{Surrogate}/u.test(notes)))
    return badRequest(reply, 'Package notes must be valid text or null');
}

async function save(request: FastifyRequest, reply: FastifyReply) {
  const creating = request.method === 'POST';
  const id = creating ? generatePrefixedId('pkg') : (request.params as { id: string }).id;
  const data = request.body as Omit<ProductPackage, 'id'>;
  const items = data.items.map(({ productId, quantity }) => ({
    productId: productId.trim(),
    quantity,
  }));
  if (
    new Set(items.map((item) => item.productId)).size !== items.length ||
    items.some((item) => Number(item.quantity.toFixed(2)) !== item.quantity)
  )
    return badRequest(reply, 'Use distinct products and quantities with at most two decimals');
  const notes = data.notes === undefined ? undefined : data.notes?.trim() || null;
  const name = data.name.trim();
  let result;
  try {
    result = await packagesRepo.save({ id, name, notes, items }, creating);
    if (result === 'missing') return reply.code(404).send({ error: 'Package not found' });
    if (result === 'unavailable') return badRequest(reply, 'One or more products are unavailable');
  } catch (error) {
    if (getUniqueViolation(error))
      return reply.code(409).send({ error: 'Package name already in use' });
    throw error;
  }
  await logAudit({
    request,
    action: creating ? 'product_package.created' : 'product_package.updated',
    entityType: 'product_package',
    entityId: id,
    details: { targetLabel: name, counts: { items: items.length } },
  });
  return reply.code(creating ? 201 : 200).send(result);
}

export default async function productPackageRoutes(app: FastifyInstance) {
  app.addHook('onRequest', authenticateToken);
  app.addHook('onRequest', requireAction('catalog.internal_listing.view'));
  app.addHook('onRequest', requireAction('catalog.internal_listing.view_packages'));
  app.addHook('onRequest', app.rateLimit(STANDARD_ROUTE_RATE_LIMIT));
  app.get(
    '/',
    {
      schema: {
        tags,
        summary: 'List product packages in selection order without prices',
        response: { 200: { type: 'array', items: entry }, ...errors },
      },
    },
    async () => packagesRepo.list(),
  );
  app.post(
    '/',
    {
      onRequest: [requireAction('catalog.internal_listing.add_package')],
      preValidation: validateNotes,
      schema: {
        tags,
        summary: 'Create product package',
        body,
        response: { 201: entry, ...errors },
      },
    },
    save,
  );
  app.put(
    '/:id',
    {
      onRequest: [requireAction('catalog.internal_listing.edit_package')],
      preValidation: validateNotes,
      schema: {
        tags,
        summary: 'Replace product package',
        params,
        body,
        response: { 200: entry, ...errors },
      },
    },
    save,
  );
  app.delete(
    '/:id',
    {
      onRequest: [requireAction('catalog.internal_listing.remove_package')],
      schema: {
        tags,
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
        details: { targetLabel: removed.name },
      });
      return reply.code(204).send();
    },
  );
}
