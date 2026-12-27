import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { RESALE_BILLING_FREQUENCIES } from '../db/schema/resales.ts';
import { authenticateToken, requireAnyPermission, requirePermission } from '../middleware/auth.ts';
import * as resalesRepo from '../repositories/resalesRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import { getAuditChangedFields, logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import { getForeignKeyViolation, getUniqueViolation } from '../utils/db-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError, type ReplyErrorParams } from '../utils/replyError.ts';
import {
  badRequest,
  optionalDateString,
  optionalEnum,
  optionalNonEmptyString,
  parseBooleanField,
  parseDateString,
  parseLocalizedNonNegativeNumber,
  requireNonEmptyString,
} from '../utils/validation.ts';

const MAX_ACTIVITY_AMOUNT = 9_999_999_999_999.99;
const MAX_CATEGORY_LENGTH = 100;
const MAX_ACTIVITY_NAME_LENGTH = 255;

const validateName = (name: unknown, limit: number) => {
  const result = requireNonEmptyString(name, 'name');
  if (result.ok && Array.from(result.value).length > limit) {
    return {
      ok: false as const,
      message: `name must contain at most ${limit} characters`,
    };
  }
  return result;
};

const DATE_ORDER_ERROR = 'dueDate must be on or after startDate';
const RESALE_CATEGORY_NAME_UNIQUE_INDEX = 'idx_resale_categories_name_unique';
const RESALE_CATEGORY_NAME_CONFLICT_MESSAGE = 'Category name must be unique';

const isResaleCategoryNameConflict = (error: unknown): boolean =>
  getUniqueViolation(error)?.constraint === RESALE_CATEGORY_NAME_UNIQUE_INDEX;

const versionQuery = {
  type: 'object',
  properties: {
    expectedUpdatedAt: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
      description:
        'Version from the edited row (updatedAt, or 0 if null). Required for keyed edits and deletes.',
    },
  },
} as const;

class WriteFailure extends Error {
  constructor(readonly failure: Omit<ReplyErrorParams, 'action'>) {
    super(failure.message);
  }
}
const rejectWrite = (
  statusCode: 400 | 403 | 404 | 409,
  message: string,
  details?: ReplyErrorParams['details'],
): never => {
  throw new WriteFailure({
    statusCode,
    message,
    details,
    skipAudit: statusCode === 400,
  });
};
const duplicatePair = 'A resale already exists for this client/supplier order pair';
const categoryInUse = 'Cannot delete a category used by resale activities';
const checkVersion = (expected: number | undefined, actual: number | null) => {
  if (expected !== undefined && expected !== (actual ?? 0))
    rejectWrite(409, 'Record has changed. Refresh before saving.');
};
type Result = resalesRepo.Resale | resalesRepo.ResaleCategory | null;
type Outcome = { value: Result; resourceId?: string; audit?: Audit };
type Audit = Omit<Parameters<typeof logAudit>[0], 'request' | 'action'>;

// Authorization runs on every request. IDs are generated UUIDs and never renamed.
// Replay reads the live resource under the same route permissions, or acknowledges a delete.
async function mutate(
  request: FastifyRequest,
  reply: FastifyReply,
  action: `${'resale' | 'resale_activity' | 'resale_category'}.${'created' | 'updated' | 'deleted'}`,
  input: Parameters<typeof runMutation>[0]['input'],
  execute: (
    tx: DbExecutor,
    expected: number | undefined,
  ) => Promise<{ value: Result; resourceId?: string; audit: Audit }>,
) {
  if (!assertAuthenticated(request, reply)) return;
  const key = request.headers['idempotency-key'];
  if (Array.isArray(key)) return badRequest(reply, 'Invalid Idempotency-Key');
  const { expectedUpdatedAt: expected } = request.query as { expectedUpdatedAt?: number };
  if (key && request.method !== 'POST' && expected === undefined)
    return badRequest(reply, 'expectedUpdatedAt is required');

  try {
    const {
      value: { value, audit },
      replayed,
    } = await runMutation<Outcome>({
      userId: request.user.id,
      key,
      action,
      input: { data: input, expected: expected ?? null },
      execute: async (tx) => {
        const result = await execute(tx, expected);
        return { value: result, resourceId: result.resourceId };
      },
      replay: async (tx, id) => {
        if (!id) return { value: null };
        const category = action.startsWith('resale_category.');
        // Replaying a write must not turn its key into a permanent read capability.
        if (
          !requestHasPermission(request, 'projects.resales.view') &&
          !(category && requestHasPermission(request, 'projects.resales.create'))
        )
          rejectWrite(403, 'Insufficient permissions');
        const row = category
          ? await resalesRepo.findCategory(id, tx)
          : action === 'resale_activity.created'
            ? await resalesRepo.findActivityCreation((request.params as { id: string }).id, id, tx)
            : await resalesRepo.findById(id, tx);
        return { value: row ?? rejectWrite(404, 'Record no longer exists') };
      },
    });
    if (!replayed && audit) await logAudit({ request, action, ...audit });
    if (value === null) return reply.code(204).send();
    return reply.code(request.method === 'POST' ? 201 : 200).send(value);
  } catch (error) {
    if (error instanceof WriteFailure) {
      const { id, activityId } = request.params as { id?: string; activityId?: string };
      const [entityType] = action.split('.');
      const verb =
        request.method === 'POST' ? 'create' : request.method === 'PUT' ? 'update' : 'delete';
      const reason =
        error.failure.statusCode === 404
          ? 'not_found'
          : error.failure.statusCode === 403
            ? 'forbidden'
            : 'conflict';
      return replyError(request, reply, {
        ...error.failure,
        entityId: activityId ?? id,
        entityType,
        action: `${entityType}.${verb}.${reason}`,
      });
    }
    if (isResaleCategoryNameConflict(error))
      return badRequest(reply, RESALE_CATEGORY_NAME_CONFLICT_MESSAGE);
    if (getUniqueViolation(error)?.constraint === 'idx_resales_client_supplier_order_unique')
      return reply.code(409).send({ error: duplicatePair });
    const fk = getForeignKeyViolation(error)?.constraint;
    if (fk === 'resale_activities_category_id_resale_categories_id_fk')
      return reply.code(409).send({
        error: action === 'resale_category.deleted' ? categoryInUse : 'Category no longer exists',
      });
    if (
      fk === 'resales_client_order_id_sales_id_fk' ||
      fk === 'resales_supplier_order_id_supplier_sales_id_fk'
    )
      return reply.code(409).send({ error: 'Order no longer exists' });
    throw error;
  }
}

// All child writers use this same parent lock. A sibling edit advances
// the aggregate delete version without invalidating this activity's version.
async function lockActivity(
  tx: DbExecutor,
  id: string,
  activityId: string,
  expected: number | undefined,
) {
  if (!(await resalesRepo.findForUpdate(id, tx))) rejectWrite(404, 'Resale not found');
  const current =
    (await resalesRepo.findActivityById(activityId, tx)) ??
    rejectWrite(404, 'Resale activity not found');
  if (current.resaleId !== id) rejectWrite(404, 'Resale activity not found');
  checkVersion(expected, current.updatedAt);
}
async function reloadAfterActivityChange(tx: DbExecutor, id: string) {
  await resalesRepo.touchResale(id, tx);
  return (await resalesRepo.findById(id, tx)) ?? rejectWrite(404, 'Resale not found');
}

async function checkPair(
  clientOrderId: string,
  supplierOrderId: string,
  id: string | null,
  tx: DbExecutor,
) {
  if (!(await resalesRepo.isSupplierOrderLinkedToClientOrder(clientOrderId, supplierOrderId, tx)))
    rejectWrite(400, 'supplierOrderId must belong to the selected clientOrderId');
  if (await resalesRepo.existsByOrderPair(clientOrderId, supplierOrderId, id, tx))
    rejectWrite(409, duplicatePair, { secondaryLabel: 'duplicate_order_pair' });
}

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const activityParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    activityId: { type: 'string' },
  },
  required: ['id', 'activityId'],
} as const;

const categorySchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    createdAt: { type: ['number', 'null'] },
    updatedAt: { type: ['number', 'null'] },
    activityCount: { type: 'number' },
    hasLinkedActivities: { type: 'boolean' },
  },
  required: ['id', 'name', 'activityCount', 'hasLinkedActivities'],
} as const;

const activitySchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    resaleId: { type: 'string' },
    name: { type: 'string' },
    billingFrequency: { type: 'string', enum: RESALE_BILLING_FREQUENCIES },
    categoryId: { type: 'string' },
    categoryName: { type: 'string' },
    cost: { type: 'number' },
    revenue: { type: 'number' },
    released: { type: 'boolean' },
    dueDate: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
    createdAt: { type: 'number' },
    updatedAt: { type: 'number' },
  },
  required: [
    'id',
    'resaleId',
    'name',
    'billingFrequency',
    'categoryId',
    'categoryName',
    'cost',
    'revenue',
    'released',
    'createdAt',
    'updatedAt',
  ],
} as const;

const resaleSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    clientOrderId: { type: 'string' },
    supplierOrderId: { type: 'string' },
    clientName: { type: 'string' },
    supplierName: { type: 'string' },
    supplierOrderCost: { type: 'number' },
    activityCostTotal: { type: 'number' },
    resaleRevenue: { type: 'number' },
    costVariance: { type: 'number' },
    startDate: { type: ['string', 'null'] },
    dueDate: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
    createdAt: { type: 'number' },
    updatedAt: { type: 'number' },
    activities: { type: 'array', items: activitySchema },
  },
  required: [
    'id',
    'clientOrderId',
    'supplierOrderId',
    'clientName',
    'supplierName',
    'supplierOrderCost',
    'activityCostTotal',
    'resaleRevenue',
    'costVariance',
    'startDate',
    'createdAt',
    'updatedAt',
    'activities',
  ],
} as const;

const orderOptionSchema = {
  type: 'object',
  properties: {
    clientOrderId: { type: 'string' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    supplierOrders: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          supplierName: { type: 'string' },
          total: { type: 'number' },
        },
        required: ['id', 'supplierName', 'total'],
      },
    },
  },
  required: ['clientOrderId', 'clientId', 'clientName', 'supplierOrders'],
} as const;

const resaleUpdateBodySchema = {
  type: 'object',
  properties: {
    clientOrderId: { type: 'string' },
    supplierOrderId: { type: 'string' },
    startDate: { type: ['string', 'null'] },
    dueDate: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
  },
} as const;

const activityAmountSchema = {
  description: `Non-negative activity amount up to ${MAX_ACTIVITY_AMOUNT}, including localized numbers.`,
  anyOf: [{ type: 'number' }, { type: 'string' }],
} as const;

const activityCreateBodySchema = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: `Up to ${MAX_ACTIVITY_NAME_LENGTH} characters after trimming.`,
    },
    billingFrequency: { type: 'string', enum: RESALE_BILLING_FREQUENCIES },
    categoryId: { type: 'string' },
    cost: activityAmountSchema,
    revenue: activityAmountSchema,
    released: { type: 'boolean' },
    dueDate: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
  },
  required: ['name', 'billingFrequency', 'categoryId', 'cost', 'revenue'],
} as const;

const resaleCreateBodySchema = {
  type: 'object',
  properties: {
    clientOrderId: { type: 'string' },
    supplierOrderId: { type: 'string' },
    startDate: { type: 'string' },
    dueDate: { type: 'string' },
    notes: { type: ['string', 'null'] },
    activities: {
      type: 'array',
      minItems: 1,
      items: activityCreateBodySchema,
    },
  },
  required: ['clientOrderId', 'supplierOrderId', 'startDate', 'dueDate', 'activities'],
} as const;

const activityUpdateBodySchema = {
  type: 'object',
  properties: activityCreateBodySchema.properties,
} as const;

const categoryBodySchema = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: `Up to ${MAX_CATEGORY_LENGTH} characters after trimming.`,
    },
  },
  required: ['name'],
} as const;

type ValidatedActivityInput =
  | { ok: true; value: Omit<resalesRepo.NewResaleActivity, 'id' | 'resaleId'> }
  | { ok: false; reply: FastifyReply };

const validateActivityInput = (
  body: Record<string, unknown>,
  reply: FastifyReply,
  mode: 'create' | 'update',
): ValidatedActivityInput => {
  const value: Partial<Omit<resalesRepo.NewResaleActivity, 'id' | 'resaleId'>> = {};

  if (mode === 'create' || Object.hasOwn(body, 'name')) {
    const nameResult = validateName(body.name, MAX_ACTIVITY_NAME_LENGTH);
    if (!nameResult.ok) return { ok: false, reply: badRequest(reply, nameResult.message) };
    value.name = nameResult.value;
  }

  if (mode === 'create' || Object.hasOwn(body, 'billingFrequency')) {
    const frequencyResult = optionalEnum(
      body.billingFrequency,
      RESALE_BILLING_FREQUENCIES,
      'billingFrequency',
    );
    if (!frequencyResult.ok) {
      return { ok: false, reply: badRequest(reply, frequencyResult.message) };
    }
    value.billingFrequency = frequencyResult.value ?? 'one_time';
  }

  if (mode === 'create' || Object.hasOwn(body, 'categoryId')) {
    const categoryIdResult = requireNonEmptyString(body.categoryId, 'categoryId');
    if (!categoryIdResult.ok) {
      return { ok: false, reply: badRequest(reply, categoryIdResult.message) };
    }
    value.categoryId = categoryIdResult.value;
  }

  for (const field of ['cost', 'revenue'] as const) {
    if (mode === 'update' && !Object.hasOwn(body, field)) continue;
    const amount = parseLocalizedNonNegativeNumber(body[field], field);
    if (!amount.ok) return { ok: false, reply: badRequest(reply, amount.message) };
    if (amount.value > MAX_ACTIVITY_AMOUNT) {
      return {
        ok: false,
        reply: badRequest(reply, `${field} must not exceed ${MAX_ACTIVITY_AMOUNT}`),
      };
    }
    value[field] = amount.value;
  }

  const releasedResult = parseBooleanField(body, 'released');
  if (!releasedResult.ok) return { ok: false, reply: badRequest(reply, releasedResult.message) };
  if (releasedResult.value !== undefined) value.released = releasedResult.value;
  else if (mode === 'create') value.released = false;

  if (mode === 'create' || Object.hasOwn(body, 'dueDate')) {
    const dueDateResult = optionalDateString(body.dueDate, 'dueDate');
    if (!dueDateResult.ok) return { ok: false, reply: badRequest(reply, dueDateResult.message) };
    value.dueDate = dueDateResult.value;
  }

  if (mode === 'create' || Object.hasOwn(body, 'notes')) {
    const notesResult = optionalNonEmptyString(body.notes, 'notes');
    if (!notesResult.ok) return { ok: false, reply: badRequest(reply, notesResult.message) };
    value.notes = notesResult.value;
  }

  return {
    ok: true,
    value: value as Omit<resalesRepo.NewResaleActivity, 'id' | 'resaleId'>,
  };
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  fastify.addHook('onRequest', authenticateToken);
  fastify.addHook('onRequest', requirePermission('projects.economics.view'));

  fastify.get(
    '/categories',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requireAnyPermission('projects.resales.view', 'projects.resales.create'),
      ],
      schema: {
        tags: ['resales'],
        summary: 'List resale categories',
        response: {
          200: { type: 'array', items: categorySchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async () => resalesRepo.listCategories(),
  );

  fastify.post(
    '/categories',
    {
      onRequest: [requirePermission('projects.resales.create', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        tags: ['resales'],
        summary: 'Create resale category',
        body: categoryBodySchema,
        response: {
          201: categorySchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { name } = request.body as { name: unknown };
      const nameResult = validateName(name, MAX_CATEGORY_LENGTH);
      if (!nameResult.ok) return badRequest(reply, nameResult.message);
      return mutate(
        request,
        reply,
        'resale_category.created',
        { name: nameResult.value },
        async (tx) => {
          if (await resalesRepo.existsCategoryByName(nameResult.value, null, tx))
            rejectWrite(400, RESALE_CATEGORY_NAME_CONFLICT_MESSAGE);
          const id = generatePrefixedId('rvc');
          const value = await resalesRepo.createCategory(id, nameResult.value, tx);
          return {
            value,
            resourceId: id,
            audit: {
              entityType: 'resale_category',
              entityId: id,
              details: { targetLabel: value.name },
            },
          };
        },
      );
    },
  );

  fastify.put(
    '/categories/:id',
    {
      onRequest: [requirePermission('projects.resales.update', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Update resale category',
        params: idParamSchema,
        body: categoryBodySchema,
        response: {
          200: categorySchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { name } = request.body as { name: unknown };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const nameResult = validateName(name, MAX_CATEGORY_LENGTH);
      if (!nameResult.ok) return badRequest(reply, nameResult.message);
      return mutate(
        request,
        reply,
        'resale_category.updated',
        { id, name: nameResult.value },
        async (tx, expected) => {
          const current =
            (await resalesRepo.findCategory(id, tx)) ?? rejectWrite(404, 'Category not found');
          checkVersion(expected, current.updatedAt);
          if (await resalesRepo.existsCategoryByName(nameResult.value, id, tx))
            rejectWrite(400, RESALE_CATEGORY_NAME_CONFLICT_MESSAGE);
          const value =
            (await resalesRepo.updateCategory(id, nameResult.value, tx)) ??
            rejectWrite(404, 'Category not found');
          return {
            value: {
              ...value,
              activityCount: current.activityCount,
              hasLinkedActivities: current.hasLinkedActivities,
            },
            resourceId: id,
            audit: {
              entityType: 'resale_category',
              entityId: id,
              details: { targetLabel: value.name },
            },
          };
        },
      );
    },
  );

  fastify.delete(
    '/categories/:id',
    {
      onRequest: [requirePermission('projects.resales.delete')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Delete resale category',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      return mutate(request, reply, 'resale_category.deleted', { id }, async (tx, expected) => {
        const audit = { entityType: 'resale_category', entityId: id } as const;
        if (expected !== undefined) {
          const current =
            (await resalesRepo.findCategory(id, tx)) ?? rejectWrite(404, 'Category not found');
          checkVersion(expected, current.updatedAt);
        }
        const result = await resalesRepo.deleteCategoryIfUnused(id, tx);
        if (result.status === 'not_found') rejectWrite(404, 'Category not found');
        if (result.status === 'in_use')
          rejectWrite(409, categoryInUse, {
            secondaryLabel: 'in_use',
            counts: { activities: result.activityCount },
          });
        return { value: null, audit };
      });
    },
  );

  fastify.get(
    '/order-options',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requireAnyPermission('projects.resales.view', 'projects.resales.create'),
      ],
      schema: {
        tags: ['resales'],
        summary: 'List client orders and linked supplier orders available for resales',
        response: {
          200: { type: 'array', items: orderOptionSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async () => resalesRepo.listOrderOptions(),
  );

  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('projects.resales.view'),
      ],
      schema: {
        tags: ['resales'],
        summary: 'List resales',
        response: {
          200: { type: 'array', items: resaleSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async () => resalesRepo.listAll(),
  );

  fastify.post(
    '/',
    {
      onRequest: [requirePermission('projects.resales.create', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        tags: ['resales'],
        summary: 'Create resale',
        description: DATE_ORDER_ERROR,
        body: resaleCreateBodySchema,
        response: {
          201: resaleSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as {
        clientOrderId: unknown;
        supplierOrderId: unknown;
        startDate?: unknown;
        dueDate?: unknown;
        notes?: unknown;
        activities?: unknown;
      };
      const clientOrderIdResult = requireNonEmptyString(body.clientOrderId, 'clientOrderId');
      if (!clientOrderIdResult.ok) return badRequest(reply, clientOrderIdResult.message);
      const supplierOrderIdResult = requireNonEmptyString(body.supplierOrderId, 'supplierOrderId');
      if (!supplierOrderIdResult.ok) return badRequest(reply, supplierOrderIdResult.message);
      const startDateResult = parseDateString(body.startDate, 'startDate');
      if (!startDateResult.ok) return badRequest(reply, startDateResult.message);
      const dueDateResult = parseDateString(body.dueDate, 'dueDate');
      if (!dueDateResult.ok) return badRequest(reply, dueDateResult.message);
      if (dueDateResult.value < startDateResult.value) return badRequest(reply, DATE_ORDER_ERROR);
      const notesResult = optionalNonEmptyString(body.notes, 'notes');
      if (!notesResult.ok) return badRequest(reply, notesResult.message);
      if (!Array.isArray(body.activities) || body.activities.length === 0) {
        return badRequest(reply, 'activities must contain at least one activity');
      }

      const activities: Array<Omit<resalesRepo.NewResaleActivity, 'id' | 'resaleId'>> = [];
      for (const activityBody of body.activities) {
        if (!activityBody || typeof activityBody !== 'object' || Array.isArray(activityBody)) {
          return badRequest(reply, 'activities must contain valid activity objects');
        }
        const activityInput = validateActivityInput(
          activityBody as Record<string, unknown>,
          reply,
          'create',
        );
        if (!activityInput.ok) return activityInput.reply;
        activities.push(activityInput.value);
      }

      const data = {
        clientOrderId: clientOrderIdResult.value,
        supplierOrderId: supplierOrderIdResult.value,
        startDate: startDateResult.value,
        dueDate: dueDateResult.value,
        notes: notesResult.value,
      };
      return mutate(request, reply, 'resale.created', { ...data, activities }, async (tx) => {
        await checkPair(data.clientOrderId, data.supplierOrderId, null, tx);
        const id = generatePrefixedId('rv');
        await resalesRepo.create({ id, ...data }, tx);
        for (const activity of activities)
          await resalesRepo.createActivity(
            { id: generatePrefixedId('rva'), resaleId: id, ...activity },
            tx,
          );
        const value = (await resalesRepo.findById(id, tx)) ?? rejectWrite(404, 'Resale not found');
        return {
          value,
          resourceId: id,
          audit: {
            entityType: 'resale',
            entityId: id,
            details: {
              targetLabel: value.clientOrderId,
              secondaryLabel: value.supplierOrderId,
              counts: { activities: activities.length },
            },
          },
        };
      });
    },
  );

  fastify.put(
    '/:id',
    {
      onRequest: [requirePermission('projects.resales.update', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Update resale',
        description: 'When changing dates, dueDate must be on or after startDate if both are set.',
        params: idParamSchema,
        body: resaleUpdateBodySchema,
        response: {
          200: resaleSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const body = request.body as Record<string, unknown>;
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const patch: resalesRepo.ResaleUpdate = {};
      if (Object.hasOwn(body, 'clientOrderId')) {
        const result = requireNonEmptyString(body.clientOrderId, 'clientOrderId');
        if (!result.ok) return badRequest(reply, result.message);
        patch.clientOrderId = result.value;
      }
      if (Object.hasOwn(body, 'supplierOrderId')) {
        const result = requireNonEmptyString(body.supplierOrderId, 'supplierOrderId');
        if (!result.ok) return badRequest(reply, result.message);
        patch.supplierOrderId = result.value;
      }
      if (Object.hasOwn(body, 'startDate')) {
        const result = optionalDateString(body.startDate, 'startDate');
        if (!result.ok) return badRequest(reply, result.message);
        patch.startDate = result.value;
      }
      if (Object.hasOwn(body, 'dueDate')) {
        const result = optionalDateString(body.dueDate, 'dueDate');
        if (!result.ok) return badRequest(reply, result.message);
        patch.dueDate = result.value;
      }
      if (Object.hasOwn(body, 'notes')) {
        const result = optionalNonEmptyString(body.notes, 'notes');
        if (!result.ok) return badRequest(reply, result.message);
        patch.notes = result.value;
      }

      return mutate(request, reply, 'resale.updated', { id, patch }, async (tx, expected) => {
        const current =
          (await resalesRepo.findForUpdate(id, tx)) ?? rejectWrite(404, 'Resale not found');
        checkVersion(expected, current.updatedAt);
        const { startDate = current.startDate, dueDate = current.dueDate } = patch;
        if (
          (startDate !== current.startDate || dueDate !== current.dueDate) &&
          startDate &&
          dueDate &&
          dueDate < startDate
        )
          rejectWrite(400, DATE_ORDER_ERROR);
        await checkPair(
          patch.clientOrderId ?? current.clientOrderId,
          patch.supplierOrderId ?? current.supplierOrderId,
          id,
          tx,
        );
        const value =
          (await resalesRepo.update(id, patch, tx)) ?? rejectWrite(404, 'Resale not found');
        return {
          value,
          resourceId: id,
          audit: {
            entityType: 'resale',
            entityId: id,
            details: {
              targetLabel: value.clientOrderId,
              secondaryLabel: value.supplierOrderId,
              changedFields: getAuditChangedFields(body),
            },
          },
        };
      });
    },
  );

  fastify.delete(
    '/:id',
    {
      onRequest: [requirePermission('projects.resales.delete')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Delete resale',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      return mutate(request, reply, 'resale.deleted', { id }, async (tx, expected) => {
        const current =
          (await resalesRepo.findForUpdate(id, tx)) ?? rejectWrite(404, 'Resale not found');
        checkVersion(expected, current.updatedAt);
        if (!(await resalesRepo.deleteById(id, tx))) rejectWrite(404, 'Resale not found');
        return { value: null, audit: { entityType: 'resale', entityId: id } };
      });
    },
  );

  fastify.post(
    '/:id/activities',
    {
      onRequest: [requirePermission('projects.resales.create', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        tags: ['resales'],
        summary: 'Create resale activity',
        params: idParamSchema,
        body: activityCreateBodySchema,
        response: {
          201: {
            ...resaleSchema,
            properties: {
              ...resaleSchema.properties,
              createdActivityId: {
                type: 'string',
                description:
                  'ID of the created activity. Omitted on replay when the receipt identifies only the resale or the activity was deleted.',
              },
            },
          },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const activityInput = validateActivityInput(
        request.body as Record<string, unknown>,
        reply,
        'create',
      );
      if (!activityInput.ok) return activityInput.reply;
      const patch = activityInput.value;
      return mutate(request, reply, 'resale_activity.created', { id, patch }, async (tx) => {
        if (!(await resalesRepo.findForUpdate(id, tx))) rejectWrite(404, 'Resale not found');
        const activityId = generatePrefixedId('rva');
        await resalesRepo.createActivity({ id: activityId, resaleId: id, ...patch }, tx);
        const value = await reloadAfterActivityChange(tx, id);
        return {
          value: { ...value, createdActivityId: activityId },
          // Keep receipts readable by writers that only understand resale IDs.
          resourceId: id,
          audit: {
            entityType: 'resale_activity',
            entityId: activityId,
            details: { targetLabel: patch.name, secondaryLabel: id },
          },
        };
      });
    },
  );

  fastify.put(
    '/:id/activities/:activityId',
    {
      onRequest: [requirePermission('projects.resales.update', 'projects.economics.edit')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Update resale activity',
        params: activityParamSchema,
        body: activityUpdateBodySchema,
        response: {
          200: resaleSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id, activityId } = request.params as { id: string; activityId: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const activityIdResult = requireNonEmptyString(activityId, 'activityId');
      if (!activityIdResult.ok) return badRequest(reply, activityIdResult.message);

      const activityInput = validateActivityInput(
        request.body as Record<string, unknown>,
        reply,
        'update',
      );
      if (!activityInput.ok) return activityInput.reply;
      const patch = activityInput.value;
      return mutate(
        request,
        reply,
        'resale_activity.updated',
        { id, activityId, patch },
        async (tx, expected) => {
          await lockActivity(tx, id, activityId, expected);
          if (!(await resalesRepo.updateActivity(activityId, patch, tx)))
            rejectWrite(404, 'Resale activity not found');
          const value = await reloadAfterActivityChange(tx, id);
          return {
            value,
            resourceId: id,
            audit: {
              entityType: 'resale_activity',
              entityId: activityId,
              details: {
                changedFields: getAuditChangedFields(request.body as Record<string, unknown>),
                secondaryLabel: id,
              },
            },
          };
        },
      );
    },
  );

  fastify.delete(
    '/:id/activities/:activityId',
    {
      onRequest: [requirePermission('projects.resales.delete')],
      schema: {
        headers: mutationHeaders,
        querystring: versionQuery,
        tags: ['resales'],
        summary: 'Delete resale activity',
        params: activityParamSchema,
        response: {
          200: resaleSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id, activityId } = request.params as { id: string; activityId: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const activityIdResult = requireNonEmptyString(activityId, 'activityId');
      if (!activityIdResult.ok) return badRequest(reply, activityIdResult.message);
      return mutate(
        request,
        reply,
        'resale_activity.deleted',
        { id, activityId },
        async (tx, expected) => {
          await lockActivity(tx, id, activityId, expected);
          if (!(await resalesRepo.deleteActivityById(activityId, tx)))
            rejectWrite(404, 'Resale activity not found');
          const value = await reloadAfterActivityChange(tx, id);
          return {
            value,
            resourceId: id,
            audit: {
              entityType: 'resale_activity',
              entityId: activityId,
              details: { secondaryLabel: id },
            },
          };
        },
      );
    },
  );
}
