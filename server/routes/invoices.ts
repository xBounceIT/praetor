import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { runAtomically, withDbTransaction } from '../db/drizzle.ts';
import { guardDocumentFields } from '../middleware/actionGuard.ts';
import { authenticateToken, requirePermission } from '../middleware/auth.ts';
import * as clientsOrdersRepo from '../repositories/clientsOrdersRepo.ts';
import * as invoicesRepo from '../repositories/invoicesRepo.ts';
import { clientUnitPriceSchema } from '../schemas/clientUnitPrice.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import { customerMutation, customerWriteSchema } from '../services/customerMutation.ts';
import {
  allocateDocumentCode,
  compactDocumentCodeSources,
  reserveDocumentCodeCounterFromCode,
} from '../services/documentCodes.ts';
import { logAudit } from '../utils/audit.ts';
import {
  type DatabaseError,
  getForeignKeyViolation,
  getUniqueViolation,
} from '../utils/db-errors.ts';
import { replyDocumentCodeCollision } from '../utils/document-code-replies.ts';
import {
  DOCUMENT_CODE_MAX_LENGTH,
  OPTIONAL_DOCUMENT_CODE_VALUE_PATTERN,
  validateOptionalDocumentCode,
} from '../utils/document-codes.ts';
import { type DurationUnit, defaultDurationMonthsForUnit } from '../utils/duration-unit.ts';
import { computeInvoiceTotals, roundCurrency, sameInvoicePricing } from '../utils/invoice-math.ts';
import { generatePrefixedId, ITEM_ID_PREFIXES } from '../utils/order-ids.ts';
import {
  type PackageGroup,
  inheritPackageGroups,
  packageGroupSchema,
  assertPackageReplacement,
  removedPackageGroupIdsSchema,
  samePackageGroup,
  validPackageGroups,
} from '../utils/packageGroup.ts';
import { PATH_PARAMETER_MAX_LENGTH, requirePathSegment } from '../utils/path-segments.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import {
  inheritPricingSemanticsVersions,
  type PricingSemanticsVersion,
} from '../utils/pricing-semantics.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  optionalDateString,
  optionalDurationMonths,
  optionalDurationUnit,
  optionalLocalizedNonNegativeNumber,
  optionalNonEmptyString,
  parseDateString,
  parseLocalizedNonNegativeNumber,
  parseLocalizedPositiveNumber,
  requireNonEmptyString,
  validateEnum,
} from '../utils/validation.ts';

const UNIT_OF_MEASURE_VALUES = ['unit', 'hours'] as const;
// Invoice totals are NUMERIC(12, 2), even when individual unit prices fit.
const MAX_INVOICE_TOTAL = 9_999_999_999.99;
const INVOICE_TOTAL_LIMIT_ERROR = 'Invoice total must be at most 9999999999.99';
const AMOUNT_PAID_EXCEEDS_TOTAL_ERROR = 'amountPaid cannot exceed total';
const PAID_INVOICE_UNDERPAID_ERROR = 'amountPaid must be at least total when status is paid';

const isInvoiceIdConflict = (databaseError: DatabaseError) =>
  databaseError.constraint === 'invoices_pkey' || Boolean(databaseError.detail?.includes('(id)'));

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: PATH_PARAMETER_MAX_LENGTH },
  },
  required: ['id'],
} as const;

const invoiceItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    invoiceId: { type: 'string' },
    productId: { type: ['string', 'null'] },
    description: { type: 'string' },
    packageGroup: packageGroupSchema,
    unitOfMeasure: { type: 'string', enum: [...UNIT_OF_MEASURE_VALUES] },
    quantity: { type: 'number' },
    unitPrice: clientUnitPriceSchema,
    discount: { type: 'number' },
    taxRate: { type: 'number' },
    durationMonths: {
      type: 'number',
      description:
        'Canonical whole months; pricing uses the numeric value displayed by durationUnit.',
    },
    durationUnit: {
      type: 'string',
      enum: ['months', 'years', 'na'],
      description:
        'Display unit only: the displayed number multiplies pricing; na applies a neutral x1.',
    },
    pricingSemanticsVersion: {
      type: 'integer',
      enum: [1, 2],
      description: 'Read-only pricing compatibility marker; 1 preserves historical totals.',
    },
  },
  required: [
    'id',
    'invoiceId',
    'description',
    'unitOfMeasure',
    'quantity',
    'unitPrice',
    'discount',
    'taxRate',
  ],
} as const;

const invoiceSchema = {
  type: 'object',
  properties: {
    version: { type: 'string' },
    id: { type: 'string' },
    linkedSaleId: { type: ['string', 'null'] },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    issueDate: { type: 'string', format: 'date' },
    dueDate: { type: 'string', format: 'date' },
    status: { type: 'string' },
    subtotal: { type: 'number' },
    taxTotal: { type: 'number' },
    total: { type: 'number' },
    amountPaid: { type: 'number' },
    notes: { type: ['string', 'null'] },
    createdAt: { type: 'number' },
    updatedAt: { type: 'number' },
    items: { type: 'array', items: invoiceItemSchema },
  },
  required: [
    'id',
    'clientId',
    'clientName',
    'issueDate',
    'dueDate',
    'status',
    'subtotal',
    'taxTotal',
    'total',
    'amountPaid',
    'createdAt',
    'updatedAt',
    'items',
  ],
} as const;

const invoiceItemBodySchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    productId: { type: ['string', 'null'] },
    description: { type: 'string' },
    packageGroup: packageGroupSchema,
    unitOfMeasure: { type: 'string', enum: [...UNIT_OF_MEASURE_VALUES] },
    quantity: { type: 'number' },
    unitPrice: clientUnitPriceSchema,
    discount: { type: 'number' },
    taxRate: { type: 'number' },
    durationMonths: {
      type: 'number',
      description:
        'Canonical whole months; pricing uses the numeric value displayed by durationUnit.',
    },
    durationUnit: {
      type: 'string',
      enum: ['months', 'years', 'na'],
      description:
        'Display unit only: the displayed number multiplies pricing; na applies a neutral x1.',
    },
  },
  required: ['description', 'unitOfMeasure', 'quantity', 'unitPrice'],
} as const;

// subtotal/total are server-computed from items; clients cannot set them.
const invoiceCreateBodySchema = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      maxLength: DOCUMENT_CODE_MAX_LENGTH,
      pattern: OPTIONAL_DOCUMENT_CODE_VALUE_PATTERN,
      description:
        'Leave blank to allocate automatically. Manual values may contain letters, numbers, underscores, and hyphens.',
    },
    linkedSaleId: { type: 'string' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    issueDate: { type: 'string', format: 'date' },
    dueDate: { type: 'string', format: 'date' },
    status: { type: 'string' },
    amountPaid: { type: 'number' },
    notes: { type: ['string', 'null'] },
    items: { type: 'array', items: invoiceItemBodySchema },
  },
  required: ['clientId', 'clientName', 'issueDate', 'dueDate', 'items'],
} as const;

const invoiceUpdateBodySchema = {
  type: 'object',
  properties: {
    removedPackageGroupIds: removedPackageGroupIdsSchema,
    id: {
      type: 'string',
      maxLength: DOCUMENT_CODE_MAX_LENGTH,
      description:
        'When changed, may contain letters, numbers, underscores, and hyphens. An unchanged legacy id remains accepted.',
    },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    issueDate: { type: 'string', format: 'date' },
    dueDate: { type: 'string', format: 'date' },
    status: { type: 'string' },
    amountPaid: { type: 'number' },
    notes: { type: ['string', 'null'] },
    items: { type: 'array', items: invoiceItemBodySchema },
  },
} as const;

type NormalizedInvoiceItemInput = {
  packageGroup?: PackageGroup | null;
  id: string | null;
  productId: string | null;
  description: string;
  unitOfMeasure: 'unit' | 'hours';
  quantity: number;
  unitPrice: number;
  discount: number;
  taxRate: number;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

const validateAndNormalizeItems = (
  items: unknown[],
  reply: FastifyReply,
): NormalizedInvoiceItemInput[] | null => {
  if (!validPackageGroups(items)) {
    badRequest(reply, 'Inconsistent package group');
    return null;
  }
  const normalizedItems: NormalizedInvoiceItemInput[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as Record<string, unknown>;
    const itemIdResult = optionalNonEmptyString(item.id, `items[${i}].id`);
    if (!itemIdResult.ok) {
      badRequest(reply, itemIdResult.message);
      return null;
    }
    const productIdResult = optionalNonEmptyString(item.productId, `items[${i}].productId`);
    if (!productIdResult.ok) {
      badRequest(reply, productIdResult.message);
      return null;
    }

    const descriptionResult = requireNonEmptyString(item.description, `items[${i}].description`);
    if (!descriptionResult.ok) {
      badRequest(reply, descriptionResult.message);
      return null;
    }

    const unitOfMeasureResult = validateEnum(
      item.unitOfMeasure,
      [...UNIT_OF_MEASURE_VALUES],
      `items[${i}].unitOfMeasure`,
    );
    if (!unitOfMeasureResult.ok) {
      badRequest(reply, unitOfMeasureResult.message);
      return null;
    }

    const quantityResult = parseLocalizedPositiveNumber(item.quantity, `items[${i}].quantity`);
    if (!quantityResult.ok) {
      badRequest(reply, quantityResult.message);
      return null;
    }

    const unitPriceResult = parseLocalizedNonNegativeNumber(
      item.unitPrice,
      `items[${i}].unitPrice`,
    );
    if (!unitPriceResult.ok) {
      badRequest(reply, unitPriceResult.message);
      return null;
    }

    const discountResult = optionalLocalizedNonNegativeNumber(
      item.discount,
      `items[${i}].discount`,
    );
    if (!discountResult.ok) {
      badRequest(reply, discountResult.message);
      return null;
    }
    // Without an upper bound a compromised client can send discount > 100, which makes
    // (1 - discount/100) negative and produces negative line totals - corrupting SUM(total)
    // in the revenue reports.
    if (discountResult.value !== null && discountResult.value > 100) {
      badRequest(reply, `items[${i}].discount must be at most 100`);
      return null;
    }

    const taxRateResult = optionalLocalizedNonNegativeNumber(item.taxRate, `items[${i}].taxRate`);
    if (!taxRateResult.ok) {
      badRequest(reply, taxRateResult.message);
      return null;
    }
    // Cap matches the numeric(5,2) DB column (max 999.99); a 100% upper bound is the
    // sensible business cap for VAT rates.
    if (taxRateResult.value !== null && taxRateResult.value > 100) {
      badRequest(reply, `items[${i}].taxRate must be at most 100`);
      return null;
    }

    const durationMonthsResult = optionalDurationMonths(
      item.durationMonths,
      `items[${i}].durationMonths`,
    );
    if (!durationMonthsResult.ok) {
      badRequest(reply, durationMonthsResult.message);
      return null;
    }

    const durationUnitResult = optionalDurationUnit(item.durationUnit, `items[${i}].durationUnit`);
    if (!durationUnitResult.ok) {
      badRequest(reply, durationUnitResult.message);
      return null;
    }

    const unitOfMeasure = unitOfMeasureResult.value as 'unit' | 'hours';
    const durationUnit = durationUnitResult.value ?? 'months';
    const durationMonths = durationMonthsResult.value ?? defaultDurationMonthsForUnit(durationUnit);

    normalizedItems.push({
      id: itemIdResult.value,
      productId: productIdResult.value || null,
      packageGroup: item.packageGroup as PackageGroup | undefined | null,
      description: descriptionResult.value,
      unitOfMeasure,
      quantity: roundCurrency(quantityResult.value),
      unitPrice: unitPriceResult.value,
      discount: roundCurrency(discountResult.value || 0),
      taxRate: roundCurrency(taxRateResult.value || 0),
      durationMonths,
      durationUnit,
    });
  }

  return normalizedItems;
};

// The editor submits the full array even for a notes-only edit. Keep stored IDs,
// timestamps and exact database prices when every row still matches in order.
const sameInvoiceItem = (item: NormalizedInvoiceItemInput, stored: invoicesRepo.InvoiceItem) =>
  item.id === stored.id &&
  item.productId === stored.productId &&
  item.description === stored.description &&
  item.unitOfMeasure === stored.unitOfMeasure &&
  item.quantity === stored.quantity &&
  item.unitPrice === stored.unitPrice &&
  item.discount === stored.discount &&
  item.taxRate === stored.taxRate &&
  item.durationUnit === stored.durationUnit &&
  (item.durationUnit === 'na' || item.durationMonths === stored.durationMonths) &&
  item.pricingSemanticsVersion === stored.pricingSemanticsVersion &&
  samePackageGroup(item.packageGroup, stored.packageGroup);

const buildItemsForInsert = (items: NormalizedInvoiceItemInput[]): invoicesRepo.NewInvoiceItem[] =>
  items.map((item) => ({
    id: generatePrefixedId(ITEM_ID_PREFIXES.invoiceItem),
    productId: item.productId,
    packageGroup: item.packageGroup,
    description: item.description,
    unitOfMeasure: item.unitOfMeasure,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    discount: item.discount,
    taxRate: item.taxRate,
    durationMonths: item.durationMonths,
    durationUnit: item.durationUnit,
    pricingSemanticsVersion: item.pricingSemanticsVersion,
  }));

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // All invoices routes require authentication
  fastify.addHook('onRequest', authenticateToken);

  // GET / - List all invoices with their items
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('accounting.clients_invoices.view'),
      ],
      schema: {
        tags: ['invoices'],
        summary: 'List invoices',
        response: {
          200: { type: 'array', items: invoiceSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (_request: FastifyRequest, _reply: FastifyReply) => {
      return withDbTransaction((tx) => invoicesRepo.listAllWithItems(tx), {
        isolationLevel: 'repeatable read',
      });
    },
  );

  // POST / - Create invoice with items
  fastify.post(
    '/',
    {
      preHandler: guardDocumentFields('accounting.clients_invoices'),
      onRequest: [requirePermission('accounting.clients_invoices.create')],
      schema: {
        ...customerWriteSchema,
        tags: ['invoices'],
        summary: 'Create invoice',
        body: invoiceCreateBodySchema,
        response: {
          201: invoiceSchema,
          ...standardErrorResponses,
        },
      },
    },
    customerMutation('invoices', 'create', async (request, reply, scope, afterCommit) => {
      const {
        id: nextId,
        linkedSaleId,
        clientId,
        clientName,
        issueDate,
        dueDate,
        status,
        amountPaid,
        notes,
        items,
      } = request.body as {
        id?: unknown;
        linkedSaleId: unknown;
        clientId: unknown;
        clientName: unknown;
        issueDate: unknown;
        dueDate: unknown;
        status: unknown;
        amountPaid: unknown;
        notes: unknown;
        items: unknown;
      };

      const clientIdResult = requireNonEmptyString(clientId, 'clientId');
      if (!clientIdResult.ok) return badRequest(reply, clientIdResult.message);

      const clientNameResult = requireNonEmptyString(clientName, 'clientName');
      if (!clientNameResult.ok) return badRequest(reply, clientNameResult.message);

      const issueDateResult = parseDateString(issueDate, 'issueDate');
      if (!issueDateResult.ok) return badRequest(reply, issueDateResult.message);

      const dueDateResult = parseDateString(dueDate, 'dueDate');
      if (!dueDateResult.ok) return badRequest(reply, dueDateResult.message);

      if (dueDateResult.value < issueDateResult.value) {
        return badRequest(reply, 'dueDate must be on or after issueDate');
      }

      if (!Array.isArray(items) || items.length === 0) {
        return badRequest(reply, 'Items must be a non-empty array');
      }
      let normalizedItems = validateAndNormalizeItems(items, reply);
      if (!normalizedItems) return;

      const linkedSaleIdResult = optionalNonEmptyString(linkedSaleId, 'linkedSaleId');
      if (!linkedSaleIdResult.ok) return badRequest(reply, linkedSaleIdResult.message);
      if (linkedSaleIdResult.value) {
        await clientsOrdersRepo.lockExistingById(linkedSaleIdResult.value, scope);
        const sourceOrderItems = await clientsOrdersRepo.findItemsForOrder(
          linkedSaleIdResult.value,
          scope,
        );
        normalizedItems = inheritPricingSemanticsVersions(normalizedItems, sourceOrderItems);
        if (requestHasPermission(request, 'accounting.clients_orders.view')) {
          normalizedItems = inheritPackageGroups(normalizedItems, sourceOrderItems);
          if (!validPackageGroups(normalizedItems))
            return badRequest(reply, 'Inconsistent package group');
        }
      }

      const {
        subtotal: computedSubtotal,
        taxTotal: computedTaxTotal,
        total: computedTotal,
      } = computeInvoiceTotals(normalizedItems);
      if (computedTotal > MAX_INVOICE_TOTAL) return badRequest(reply, INVOICE_TOTAL_LIMIT_ERROR);

      const amountPaidResult = optionalLocalizedNonNegativeNumber(amountPaid, 'amountPaid');
      if (!amountPaidResult.ok) return badRequest(reply, amountPaidResult.message);
      const amountPaidValue = amountPaidResult.value || 0;
      if (amountPaidValue > computedTotal) {
        return badRequest(reply, AMOUNT_PAID_EXCEEDS_TOTAL_ERROR);
      }
      const statusValue = typeof status === 'string' && status.length > 0 ? status : 'draft';
      if (statusValue === 'paid' && amountPaidValue < computedTotal) {
        return badRequest(reply, PAID_INVOICE_UNDERPAID_ERROR);
      }

      const nextIdResult = validateOptionalDocumentCode(nextId, 'id');
      if (!nextIdResult.ok) return badRequest(reply, nextIdResult.message);

      let result: { invoice: invoicesRepo.Invoice; items: invoicesRepo.InvoiceItem[] } | null =
        null;
      try {
        result = await runAtomically(scope, async (tx) => {
          let invoiceId: string;
          if (nextIdResult.value) {
            await reserveDocumentCodeCounterFromCode('client_invoice', nextIdResult.value, tx);
            invoiceId = nextIdResult.value;
          } else {
            let sourceCodes: string[] = [];
            if (linkedSaleIdResult.value) {
              const existingLinkedInvoiceId = await invoicesRepo.findInvoiceForLinkedSale(
                linkedSaleIdResult.value,
                tx,
              );
              if (!existingLinkedInvoiceId) {
                const sourceOrder = await clientsOrdersRepo.findExisting(
                  linkedSaleIdResult.value,
                  tx,
                );
                sourceCodes = sourceOrder
                  ? compactDocumentCodeSources(
                      sourceOrder.linkedQuoteId,
                      sourceOrder.linkedOfferId,
                      sourceOrder.id,
                    )
                  : compactDocumentCodeSources(linkedSaleIdResult.value);
              }
            }
            invoiceId = await allocateDocumentCode('client_invoice', {
              date: issueDateResult.value,
              exec: tx,
              ...(sourceCodes.length ? { sourceCodes } : {}),
            });
          }
          const invoice = await invoicesRepo.create(
            {
              id: invoiceId,
              linkedSaleId: linkedSaleIdResult.value,
              clientId: clientIdResult.value,
              clientName: clientNameResult.value,
              issueDate: issueDateResult.value,
              dueDate: dueDateResult.value,
              status: statusValue,
              subtotal: computedSubtotal,
              taxTotal: computedTaxTotal,
              total: computedTotal,
              amountPaid: amountPaidValue,
              notes: (notes as string | null | undefined) ?? null,
            },
            tx,
          );
          const items = await invoicesRepo.insertItems(
            invoice.id,
            buildItemsForInsert(normalizedItems),
            tx,
          );
          return { invoice, items };
        });
      } catch (error) {
        const codeCollision = replyDocumentCodeCollision(
          request,
          reply,
          error,
          'invoice.create.conflict',
          'invoice',
        );
        if (codeCollision) return codeCollision;
        const dup = getUniqueViolation(error);
        if (dup && isInvoiceIdConflict(dup)) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Invoice ID already exists',
            action: 'invoice.create.conflict',
            entityType: 'invoice',
            details: { secondaryLabel: 'duplicate_id' },
          });
        }
        throw error;
      }

      const invoice = result.invoice;
      const createdItems = result.items;

      afterCommit(() =>
        logAudit({
          request,
          action: 'invoice.created',
          entityType: 'invoice',
          entityId: invoice.id,
          details: {
            targetLabel: invoice.id,
            secondaryLabel: clientNameResult.value,
          },
        }),
      );
      return { ...invoice, items: createdItems };
    }),
  );

  // PUT /:id - Update invoice
  fastify.put(
    '/:id',
    {
      preHandler: guardDocumentFields('accounting.clients_invoices'),
      onRequest: [requirePermission('accounting.clients_invoices.update')],
      schema: {
        ...customerWriteSchema,
        tags: ['invoices'],
        summary: 'Update invoice',
        params: idParamSchema,
        body: invoiceUpdateBodySchema,
        response: {
          200: invoiceSchema,
          ...standardErrorResponses,
        },
      },
    },
    customerMutation('invoices', 'update', async (request, reply, scope, afterCommit) => {
      const { id } = request.params as { id: string };
      const {
        id: nextId,
        clientId,
        clientName,
        issueDate,
        dueDate,
        status,
        amountPaid,
        notes,
        items,
      } = request.body as {
        id: unknown;
        clientId: unknown;
        clientName: unknown;
        issueDate: unknown;
        dueDate: unknown;
        status: unknown;
        amountPaid: unknown;
        notes: unknown;
        items: unknown;
      };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const existingStatus = await invoicesRepo.findStatus(idResult.value, scope);
      if (existingStatus === null) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Invoice not found',
          action: 'invoice.update.not_found',
          entityType: 'invoice',
          entityId: idResult.value,
        });
      }

      if (existingStatus !== 'draft') {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Non-draft invoices are read-only',
          action: 'invoice.update.conflict',
          entityType: 'invoice',
          entityId: idResult.value,
          details: { secondaryLabel: 'non_draft_read_only', fromValue: existingStatus },
          extraBody: { currentStatus: existingStatus },
        });
      }

      const patch: invoicesRepo.InvoiceUpdate = {};

      if (clientId !== undefined) {
        const clientIdResult = optionalNonEmptyString(clientId, 'clientId');
        if (!clientIdResult.ok) return badRequest(reply, clientIdResult.message);
        if (clientIdResult.value) patch.clientId = clientIdResult.value;
      }

      if (clientName !== undefined) {
        const clientNameResult = optionalNonEmptyString(clientName, 'clientName');
        if (!clientNameResult.ok) return badRequest(reply, clientNameResult.message);
        if (clientNameResult.value) patch.clientName = clientNameResult.value;
      }

      let nextIdValue: string | null = null;
      if (nextId !== undefined) {
        const nextIdResult =
          typeof nextId === 'string' && nextId.trim() === idResult.value
            ? ({ ok: true, value: idResult.value } as const)
            : validateOptionalDocumentCode(nextId, 'id');
        if (!nextIdResult.ok) return badRequest(reply, nextIdResult.message);
        if (nextIdResult.value) {
          if (await invoicesRepo.findIdConflict(nextIdResult.value, idResult.value, scope)) {
            return replyError(request, reply, {
              statusCode: 409,
              message: 'Invoice ID already exists',
              action: 'invoice.update.conflict',
              entityType: 'invoice',
              entityId: idResult.value,
              details: { secondaryLabel: 'duplicate_id', toValue: nextIdResult.value },
            });
          }
          nextIdValue = nextIdResult.value;
        }
      }

      let nextIssueDate: string | undefined;
      if (issueDate !== undefined) {
        const issueDateResult = optionalDateString(issueDate, 'issueDate');
        if (!issueDateResult.ok) return badRequest(reply, issueDateResult.message);
        if (issueDateResult.value) {
          patch.issueDate = issueDateResult.value;
          nextIssueDate = issueDateResult.value;
        }
      }

      let nextDueDate: string | undefined;
      if (dueDate !== undefined) {
        const dueDateResult = optionalDateString(dueDate, 'dueDate');
        if (!dueDateResult.ok) return badRequest(reply, dueDateResult.message);
        if (dueDateResult.value) {
          patch.dueDate = dueDateResult.value;
          nextDueDate = dueDateResult.value;
        }
      }

      if (nextIssueDate !== undefined || nextDueDate !== undefined) {
        let effectiveIssueDate = nextIssueDate;
        let effectiveDueDate = nextDueDate;
        if (effectiveIssueDate === undefined || effectiveDueDate === undefined) {
          const persisted = await invoicesRepo.findDates(idResult.value, scope);
          if (!persisted) {
            return replyError(request, reply, {
              statusCode: 404,
              message: 'Invoice not found',
              action: 'invoice.update.not_found',
              entityType: 'invoice',
              entityId: idResult.value,
            });
          }
          effectiveIssueDate = effectiveIssueDate ?? persisted.issueDate;
          effectiveDueDate = effectiveDueDate ?? persisted.dueDate;
        }
        if (effectiveDueDate < effectiveIssueDate) {
          return badRequest(reply, 'dueDate must be on or after issueDate');
        }
      }

      let amountPaidValue: number | undefined;
      if (amountPaid !== undefined) {
        const amountPaidResult = optionalLocalizedNonNegativeNumber(amountPaid, 'amountPaid');
        if (!amountPaidResult.ok) return badRequest(reply, amountPaidResult.message);
        amountPaidValue = amountPaidResult.value ?? undefined;
      }

      if (status !== undefined) patch.status = status as string;
      if (notes !== undefined) patch.notes = notes as string | null;

      let normalizedItemsForUpdate: NormalizedInvoiceItemInput[] | null = null;
      if (items) {
        if (!Array.isArray(items) || items.length === 0) {
          return badRequest(reply, 'Items must be a non-empty array');
        }
        normalizedItemsForUpdate = validateAndNormalizeItems(items, reply);
        if (!normalizedItemsForUpdate) return;
        const existingItems = await invoicesRepo.findItemsForInvoice(idResult.value, scope);
        normalizedItemsForUpdate = inheritPricingSemanticsVersions(
          normalizedItemsForUpdate,
          existingItems,
        );
        // Historical invoices may have been rounded differently. Keep the header
        // intact when only notes, descriptions or other non-price fields change.
        if (!sameInvoicePricing(normalizedItemsForUpdate, existingItems)) {
          const computed = computeInvoiceTotals(normalizedItemsForUpdate);
          if (computed.total > MAX_INVOICE_TOTAL)
            return badRequest(reply, INVOICE_TOTAL_LIMIT_ERROR);
          Object.assign(patch, computed);
        }
      }

      let persistedTotal: number | null | undefined;
      let persistedAmountPaid: number | null | undefined;
      const getTotalForPaymentCheck = async () => {
        if (patch.total !== undefined) return patch.total;
        if (persistedTotal === undefined) {
          persistedTotal = await invoicesRepo.findTotal(idResult.value, scope);
        }
        return persistedTotal;
      };
      const getAmountPaidForPaymentCheck = async () => {
        if (amountPaidValue !== undefined) return amountPaidValue;
        if (persistedAmountPaid === undefined) {
          persistedAmountPaid = await invoicesRepo.findAmountPaid(idResult.value, scope);
        }
        return persistedAmountPaid;
      };

      if (amountPaidValue !== undefined) {
        const totalForCheck = await getTotalForPaymentCheck();
        if (totalForCheck === null) {
          return replyError(request, reply, {
            statusCode: 404,
            message: 'Invoice not found',
            action: 'invoice.update.not_found',
            entityType: 'invoice',
            entityId: idResult.value,
          });
        }
        if (amountPaidValue > totalForCheck) {
          return badRequest(reply, AMOUNT_PAID_EXCEEDS_TOTAL_ERROR);
        }
        patch.amountPaid = amountPaidValue;
      } else if (patch.total !== undefined) {
        // Items replaced (so total may be lower) but amountPaid not in this patch - verify the
        // persisted amountPaid still fits under the new total. Without this, paying-down to a
        // partial total would leave amountPaid > total and skew SUM(GREATEST(total - paid, 0)).
        const amountPaidForCheck = await getAmountPaidForPaymentCheck();
        if (amountPaidForCheck === null) {
          return replyError(request, reply, {
            statusCode: 404,
            message: 'Invoice not found',
            action: 'invoice.update.not_found',
            entityType: 'invoice',
            entityId: idResult.value,
          });
        }
        if (amountPaidForCheck > patch.total) {
          return badRequest(reply, AMOUNT_PAID_EXCEEDS_TOTAL_ERROR);
        }
      }

      if (patch.status === 'paid') {
        const [totalForCheck, amountPaidForCheck] = await Promise.all([
          getTotalForPaymentCheck(),
          getAmountPaidForPaymentCheck(),
        ]);
        if (totalForCheck === null || amountPaidForCheck === null) {
          return replyError(request, reply, {
            statusCode: 404,
            message: 'Invoice not found',
            action: 'invoice.update.not_found',
            entityType: 'invoice',
            entityId: idResult.value,
          });
        }
        if (amountPaidForCheck > totalForCheck) {
          return badRequest(reply, AMOUNT_PAID_EXCEEDS_TOTAL_ERROR);
        }
        if (amountPaidForCheck < totalForCheck) {
          return badRequest(reply, PAID_INVOICE_UNDERPAID_ERROR);
        }
      }

      let result: {
        invoice: invoicesRepo.Invoice | null;
        items: invoicesRepo.InvoiceItem[];
      };
      try {
        result = await runAtomically(scope, async (tx) => {
          let renamedInvoice: invoicesRepo.Invoice | null = null;
          if (nextIdValue && nextIdValue !== idResult.value) {
            renamedInvoice = await invoicesRepo.renameDraft(idResult.value, nextIdValue, tx);
            if (!renamedInvoice) return { invoice: null, items: [] };
            await reserveDocumentCodeCounterFromCode('client_invoice', nextIdValue, tx);
          }
          // id-only renames have nothing left to write — reuse the row returned by renameDraft().
          const updated =
            Object.keys(patch).length === 0 && renamedInvoice
              ? renamedInvoice
              : await invoicesRepo.updateDraft(renamedInvoice?.id ?? idResult.value, patch, tx);
          if (!updated) return { invoice: null, items: [] };
          const stored = await invoicesRepo.findItemsForInvoice(updated.id, tx);
          if (!normalizedItemsForUpdate) return { invoice: updated, items: stored };
          assertPackageReplacement(stored, normalizedItemsForUpdate, request.body);
          if (
            stored.length === normalizedItemsForUpdate.length &&
            normalizedItemsForUpdate.every((item, index) => sameInvoiceItem(item, stored[index]))
          ) {
            return { invoice: updated, items: stored };
          }
          const itemsOut = await invoicesRepo.replaceItems(
            updated.id,
            buildItemsForInsert(normalizedItemsForUpdate),
            tx,
          );
          return { invoice: updated, items: itemsOut };
        });
      } catch (error) {
        const dup = getUniqueViolation(error);
        if (dup && isInvoiceIdConflict(dup)) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Invoice ID already exists',
            action: 'invoice.update.conflict',
            entityType: 'invoice',
            entityId: idResult.value,
            details: { secondaryLabel: 'duplicate_id' },
          });
        }
        throw error;
      }

      const invoice = result.invoice;
      const updatedItems = result.items;
      if (!invoice) {
        const currentStatus = await invoicesRepo.findStatus(idResult.value, scope);
        if (currentStatus && currentStatus !== 'draft') {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Non-draft invoices are read-only',
            action: 'invoice.update.conflict',
            entityType: 'invoice',
            entityId: idResult.value,
            details: { secondaryLabel: 'non_draft_read_only', fromValue: currentStatus },
            extraBody: { currentStatus },
          });
        }
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Invoice not found',
          action: 'invoice.update.not_found',
          entityType: 'invoice',
          entityId: idResult.value,
        });
      }

      afterCommit(() =>
        logAudit({
          request,
          action: 'invoice.updated',
          entityType: 'invoice',
          entityId: invoice.id,
          details: {
            targetLabel: invoice.id,
            secondaryLabel: invoice.clientName,
          },
        }),
      );
      return { ...invoice, items: updatedItems };
    }),
  );

  // DELETE /:id - Delete invoice
  fastify.delete(
    '/:id',
    {
      onRequest: [requirePermission('accounting.clients_invoices.delete')],
      schema: {
        ...customerWriteSchema,
        tags: ['invoices'],
        summary: 'Delete invoice',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    customerMutation('invoices', 'delete', async (request, reply, scope, afterCommit) => {
      const { id } = request.params as { id: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const existing = await invoicesRepo.findStatusAndClientName(idResult.value, scope);
      if (!existing) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Invoice not found',
          action: 'invoice.delete.not_found',
          entityType: 'invoice',
          entityId: idResult.value,
        });
      }
      if (existing.status !== 'draft') {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Only draft invoices can be deleted',
          action: 'invoice.delete.conflict',
          entityType: 'invoice',
          entityId: idResult.value,
          details: { secondaryLabel: 'non_draft_status', fromValue: existing.status },
        });
      }

      // Invoice items will be deleted automatically via CASCADE
      try {
        const result = await invoicesRepo.deleteDraftById(idResult.value, scope);

        if (!result) {
          const currentStatus = await invoicesRepo.findStatus(idResult.value, scope);
          if (currentStatus && currentStatus !== 'draft') {
            return replyError(request, reply, {
              statusCode: 409,
              message: 'Only draft invoices can be deleted',
              action: 'invoice.delete.conflict',
              entityType: 'invoice',
              entityId: idResult.value,
              details: { secondaryLabel: 'non_draft_status', fromValue: currentStatus },
            });
          }
          return replyError(request, reply, {
            statusCode: 404,
            message: 'Invoice not found',
            action: 'invoice.delete.not_found',
            entityType: 'invoice',
            entityId: idResult.value,
          });
        }

        afterCommit(() =>
          logAudit({
            request,
            action: 'invoice.deleted',
            entityType: 'invoice',
            entityId: idResult.value,
            details: {
              targetLabel: idResult.value,
              secondaryLabel: existing.clientName,
            },
          }),
        );
        return true;
      } catch (err) {
        if (getForeignKeyViolation(err)) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Cannot delete invoice because it is referenced by other records',
            action: 'invoice.delete.conflict',
            entityType: 'invoice',
            entityId: idResult.value,
            details: { secondaryLabel: 'fk_violation' },
          });
        }
        throw err;
      }
    }),
  );
}
