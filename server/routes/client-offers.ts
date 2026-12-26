import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type DbExecutor, db, withDbTransaction } from '../db/drizzle.ts';
import {
  guardDocumentFields,
  requireAction,
  requireDocumentStatus,
} from '../middleware/actionGuard.ts';
import { authenticateToken, requirePermission, requireRole } from '../middleware/auth.ts';
import * as clientOffersRepo from '../repositories/clientOffersRepo.ts';
import * as clientQuotesRepo from '../repositories/clientQuotesRepo.ts';
import * as clientsOrdersRepo from '../repositories/clientsOrdersRepo.ts';
import * as clientsRepo from '../repositories/clientsRepo.ts';
import * as offerVersionsRepo from '../repositories/offerVersionsRepo.ts';
import * as productsRepo from '../repositories/productsRepo.ts';
import * as quoteCandidatesRepo from '../repositories/quoteCandidatesRepo.ts';
import * as revisionsRepo from '../repositories/revisionsRepo.ts';
import * as supplierQuotesRepo from '../repositories/supplierQuotesRepo.ts';
import { clientOfferSchema, clientOfferListItemSchema } from '../schemas/clientOffers.ts';
import { clientUnitPriceSchema } from '../schemas/clientUnitPrice.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import {
  createDocumentDiscountConstraint,
  documentDiscountTypeSchema,
  documentDiscountValueSchema,
} from '../schemas/documentDiscount.ts';
import { productCostFields } from '../schemas/productCost.ts';
import {
  autoCreateSupplierOrdersForClientOrder,
  createClientOrderRows,
  logClientOrderCreated,
} from '../services/clientOrderCreation.ts';
import { resolveProductCosts, type CostSource } from '../services/clientProductCost.ts';
import {
  allocateDocumentCode,
  reserveDocumentCodeCounterFromCode,
} from '../services/documentCodes.ts';
import {
  createDerivedSupplierRevisions,
  createOfferRevisionIfChanged,
  lockSupplierRevisionStates,
} from '../services/documentRevisions.ts';
import { mutationHeaders } from '../services/mutation.ts';
import {
  QuotePromotionRollbackError,
  rollbackQuotePromotion,
} from '../services/quotePromotionRollback.ts';
import { RevisionRestoreConflict, restoreOfferRevision } from '../services/revisionRestore.ts';
import { salesDelete, salesVersionedSchema } from '../services/salesDelete.ts';
import { salesSave } from '../services/salesSave.ts';
import {
  restoreSalesVersion,
  salesRestoreSchema,
  type SalesRestoreWrite,
} from '../services/salesVersionRestore.ts';
import { logAudit } from '../utils/audit.ts';
import {
  calculateClientLineMol,
  withCalculatedClientLineMol,
} from '../utils/client-line-pricing.ts';
import type { ProductCostSnapshot } from '../utils/cost-unit.ts';
import { todayLocalDateOnly } from '../utils/date.ts';
import { getUniqueViolation } from '../utils/db-errors.ts';
import { replyDocumentCodeCollision } from '../utils/document-code-replies.ts';
import {
  DOCUMENT_CODE_MAX_LENGTH,
  OPTIONAL_DOCUMENT_CODE_VALUE_PATTERN,
  validateOptionalDocumentCode,
} from '../utils/document-codes.ts';
import { type DurationUnit, defaultDurationMonthsForUnit } from '../utils/duration-unit.ts';
import { normalizeNullableNumber, normalizeNullableString } from '../utils/normalize.ts';
import { generatePrefixedId, ITEM_ID_PREFIXES } from '../utils/order-ids.ts';
import {
  type PackageGroup,
  inheritPackageGroups,
  packageGroupSchema,
  assertPackageReplacement,
  removedPackageGroupIdsSchema,
  validPackageGroups,
} from '../utils/packageGroup.ts';
import { requirePathSegment } from '../utils/path-segments.ts';
import {
  ADMIN_ROLE_ID,
  requestHasPermission,
  TOP_MANAGER_ROLE_ID,
  PRODUCT_LIST_PERMISSIONS,
  hasAnyPermission,
} from '../utils/permissions.ts';
import {
  inheritPricingSemanticsVersions,
  LEGACY_PRICING_SEMANTICS_VERSION,
  type PricingSemanticsVersion,
} from '../utils/pricing-semantics.ts';
import {
  effectiveQuoteStatusFromDate,
  normalizeQuoteStatus,
  parseQuoteStatusInput,
} from '../utils/quote-status.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  logSupplierItemSyncAudits,
  type PreviousClientLine,
  replySupplierItemSyncError,
  type SupplierItemSyncAudit,
  SupplierItemSyncError,
  syncSupplierItemsFromClientLines,
} from '../utils/supplier-item-sync.ts';
import { normalizeUnitType, type UnitType } from '../utils/unit-type.ts';
import {
  badRequest,
  optionalDateString,
  optionalDurationMonths,
  optionalDurationUnit,
  optionalLocalizedDocumentDiscount,
  optionalLocalizedNonNegativeNumber,
  optionalLocalizedPercentage,
  optionalNonEmptyString,
  parseDateString,
  parseLocalizedNonNegativeNumber,
  parseLocalizedPositiveNumber,
  requireNonEmptyString,
} from '../utils/validation.ts';
import { customerRevisionIntents, registerRevisionHistoryRoutes } from './revision-history.ts';

// Surfaced for both the gate-check inside the create-tx and the catch on the unique-index
// violation; keep them identical so the error doesn't drift between paths.
const LINKED_OFFER_CONFLICT = 'An offer already exists for this quote';

const findLegacyAcceptedCandidate = (
  quoteId: string,
  quoteStatus: string,
  candidates: quoteCandidatesRepo.QuoteCandidate[],
) =>
  normalizeQuoteStatus(quoteStatus) === 'accepted' &&
  candidates.length === 1 &&
  candidates[0].quoteId === quoteId &&
  candidates[0].state === 'active'
    ? candidates[0]
    : null;
const TERMINAL_OFFER_STATUSES = new Set(['accepted', 'denied']);

// Shared guard texts — the PUT and restore paths both raise these; keep them identical so the
// error doesn't drift between paths (issue #779).
const NON_DRAFT_READ_ONLY_ERROR = 'Non-draft offers are read-only';
const EXPIRED_READ_ONLY_ERROR = 'Expired offers are read-only; extend the expiration date instead';
// `offer` is canonical for the QUOTE pipeline but not a customer-offer status, so the strict
// parse below rejects it alongside unknown spellings.
const OFFER_STATUS_INPUT_ERROR = 'status must be one of draft, sent, accepted, denied';

// Derived #779 status for responses: `expired` overrides a non-terminal stored status once the
// offer's own expiration date has passed; accepted/denied are frozen and never expire. Mirrors
// the client-quote `effectiveStatus` field.
const projectOffer = <T extends { status: string; expirationDate: string | null }>(offer: T) => ({
  ...offer,
  effectiveStatus: effectiveQuoteStatusFromDate(offer.status, offer.expirationDate),
});

const sourcedSupplierQuoteIds = async (
  lines: Array<{ supplierQuoteId?: string | null; supplierQuoteItemId?: string | null }>,
  exec: DbExecutor,
): Promise<string[]> => {
  const ids = new Set<string>();
  const unresolvedItemIds: string[] = [];
  for (const line of lines) {
    if (line.supplierQuoteId) ids.add(line.supplierQuoteId);
    else if (line.supplierQuoteItemId) unresolvedItemIds.push(line.supplierQuoteItemId);
  }
  if (unresolvedItemIds.length > 0) {
    const snapshots = await supplierQuotesRepo.getQuoteItemSnapshots(unresolvedItemIds, exec);
    for (const snapshot of snapshots.values()) ids.add(snapshot.supplierQuoteId);
  }
  return Array.from(ids);
};

const TERMINAL_REVERT_ERROR = 'Terminal offers must be reverted through the revert-to-draft action';
const TERMINAL_REVERT_ROLE_ERROR = 'Only Top Manager or Admin can revert terminal offers to draft';
const TERMINAL_REVERT_LINKED_SALE_ERROR =
  'Cannot revert an offer once a sale order has been created from it';
const CONCURRENT_OFFER_UPDATE_ERROR =
  'The offer changed while it was being updated; reload and try again';

const hasSameUpdateGuardState = (
  initial: clientOffersRepo.ExistingOffer,
  locked: clientOffersRepo.ExistingOffer,
) =>
  initial.updatedAt === locked.updatedAt &&
  initial.linkedQuoteId === locked.linkedQuoteId &&
  initial.linkedQuoteCandidateId === locked.linkedQuoteCandidateId &&
  initial.clientId === locked.clientId &&
  initial.clientName === locked.clientName &&
  initial.discount === locked.discount &&
  initial.discountType === locked.discountType &&
  initial.status === locked.status &&
  initial.deliveryDate === locked.deliveryDate &&
  initial.expirationDate === locked.expirationDate;

class AutoClientOrderConflictError extends Error {}

const canRevertTerminalOfferStatus = (request: FastifyRequest) =>
  request.user?.role === TOP_MANAGER_ROLE_ID || request.user?.role === ADMIN_ROLE_ID;

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const manualOfferCodeCreateSchema = {
  type: 'string',
  maxLength: DOCUMENT_CODE_MAX_LENGTH,
  pattern: OPTIONAL_DOCUMENT_CODE_VALUE_PATTERN,
  description:
    'Optional manual offer code. Letters, numbers, underscores, and hyphens only; blank allocates the configured automatic code.',
} as const;

const manualOfferCodeUpdateSchema = {
  type: 'string',
  description:
    'Offer code. A renamed code must use at most 100 letters, numbers, underscores, or hyphens; an unchanged legacy code remains accepted.',
} as const;

const offerItemBodySchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    productId: { type: ['string', 'null'] },
    packageGroup: packageGroupSchema,
    productName: { type: 'string' },
    quantity: { type: 'number' },
    unitPrice: clientUnitPriceSchema,
    ...productCostFields,
    // Nullable: Ajv's coerceTypes would otherwise fold a null into 0 — lying about the value and,
    // for supplierQuoteUnitPrice, feeding a phantom 0-cost into the #779 supplier-item sync.
    productMolPercentage: { type: ['number', 'null'] },
    supplierQuoteId: { type: ['string', 'null'] },
    supplierQuoteItemId: { type: ['string', 'null'] },
    supplierQuoteSupplierName: { type: ['string', 'null'] },
    supplierQuoteUnitPrice: { type: ['number', 'null'] },
    // Pick-time supplier values (never persisted): the genuine-edit baseline that lets a FRESH
    // link's quantity/cost edits survive the save and push onto the supplier item.
    supplierQuoteBaseQuantity: { type: ['number', 'null'] },
    supplierQuoteBaseUnitPrice: { type: ['number', 'null'] },
    unitType: { type: 'string', enum: ['hours', 'days', 'unit'] },
    discount: { type: 'number', minimum: 0, maximum: 100 },
    note: { type: ['string', 'null'] },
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
  // A time-based rate depends on this unit. Never silently default it on input.
  required: ['productName', 'quantity', 'unitPrice', 'unitType'],
} as const;

const offerCreateBodySchema = {
  type: 'object',
  allOf: [createDocumentDiscountConstraint],
  properties: {
    id: manualOfferCodeCreateSchema,
    description: { type: 'string' },
    linkedQuoteId: { type: 'string' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    items: { type: 'array', items: offerItemBodySchema },
    paymentTerms: { type: 'string' },
    discount: documentDiscountValueSchema,
    discountType: documentDiscountTypeSchema,
    status: { type: 'string' },
    deliveryDate: { type: ['string', 'null'], format: 'date' },
    expirationDate: { type: 'string', format: 'date' },
    notes: { type: ['string', 'null'] },
  },
  required: ['linkedQuoteId', 'clientId', 'clientName', 'items', 'expirationDate'],
} as const;

const offerUpdateBodySchema = {
  type: 'object',
  properties: {
    removedPackageGroupIds: removedPackageGroupIdsSchema,
    id: manualOfferCodeUpdateSchema,
    updatedAt: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
      description:
        'Pass the updatedAt (epoch milliseconds) read before editing to reject stale writes with HTTP 409.',
    },
    description: { type: ['string', 'null'] },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    items: { type: 'array', items: offerItemBodySchema },
    paymentTerms: { type: 'string' },
    discount: documentDiscountValueSchema,
    discountType: documentDiscountTypeSchema,
    status: { type: 'string' },
    deliveryDate: { type: ['string', 'null'], format: 'date' },
    expirationDate: { type: 'string', format: 'date' },
    notes: { type: ['string', 'null'] },
  },
} as const;

const offerRevertToDraftBodySchema = {
  type: 'object',
  properties: {
    reason: { type: 'string' },
  },
  additionalProperties: false,
} as const;

type OfferItemInput = ProductCostSnapshot & {
  packageGroup?: PackageGroup | null;
  id?: string;
  productId?: string;
  productName?: string;
  quantity?: string | number;
  unitPrice?: string | number;
  productCost?: string | number;
  productMolPercentage?: string | number | null;
  supplierQuoteId?: string | null;
  supplierQuoteItemId?: string | null;
  supplierQuoteSupplierName?: string | null;
  supplierQuoteUnitPrice?: string | number | null;
  supplierQuoteBaseQuantity?: string | number | null;
  supplierQuoteBaseUnitPrice?: string | number | null;
  unitType?: UnitType;
  discount?: string | number;
  note?: string;
  durationMonths?: string | number;
  durationUnit?: string;
};

type NormalizedOfferItem = ProductCostSnapshot & {
  packageGroup?: PackageGroup | null;
  id: string | null;
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  productCost: number;
  productMolPercentage: number | null;
  supplierQuoteId: string | null;
  supplierQuoteItemId: string | null;
  supplierQuoteSupplierName: string | null;
  supplierQuoteUnitPrice: number | null;
  // Pick-time supplier values (request-only, never persisted) — the fresh-link genuine-edit
  // baseline; see ClientLineSyncInput in utils/supplier-item-sync.ts.
  supplierQuoteBaseQuantity: number | null;
  supplierQuoteBaseUnitPrice: number | null;
  unitType: UnitType;
  discount: number;
  note: string | null;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

const normalizeItems = (
  items: OfferItemInput[],
  reply: FastifyReply,
): NormalizedOfferItem[] | null => {
  if (!validPackageGroups(items)) {
    badRequest(reply, 'Inconsistent package group');
    return null;
  }
  const normalizedItems: NormalizedOfferItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const productNameResult = requireNonEmptyString(item.productName, `items[${i}].productName`);
    if (!productNameResult.ok) {
      badRequest(reply, productNameResult.message);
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
    // Mirror client quotes: productCost must be non-negative so offers cannot persist invalid
    // costs that null out margin math and copy into generated order items on accept.
    const productCostResult = optionalLocalizedNonNegativeNumber(
      item.productCost,
      `items[${i}].productCost`,
    );
    if (!productCostResult.ok) {
      badRequest(reply, productCostResult.message);
      return null;
    }
    // Mirror the client-quote path: a retained supplier-sourced line can carry an edited
    // supplierQuoteUnitPrice that the #779 forward sync writes back onto the supplier quote item,
    // so it must be validated non-negative here. normalizeNullableNumber alone let a direct PUT
    // push a negative supplier cost (negative supplier unit/list prices) through the sync.
    const supplierQuoteUnitPriceResult = optionalLocalizedNonNegativeNumber(
      item.supplierQuoteUnitPrice,
      `items[${i}].supplierQuoteUnitPrice`,
    );
    if (!supplierQuoteUnitPriceResult.ok) {
      badRequest(reply, supplierQuoteUnitPriceResult.message);
      return null;
    }
    const supplierQuoteBaseQuantityResult = optionalLocalizedNonNegativeNumber(
      item.supplierQuoteBaseQuantity,
      `items[${i}].supplierQuoteBaseQuantity`,
    );
    if (!supplierQuoteBaseQuantityResult.ok) {
      badRequest(reply, supplierQuoteBaseQuantityResult.message);
      return null;
    }
    const supplierQuoteBaseUnitPriceResult = optionalLocalizedNonNegativeNumber(
      item.supplierQuoteBaseUnitPrice,
      `items[${i}].supplierQuoteBaseUnitPrice`,
    );
    if (!supplierQuoteBaseUnitPriceResult.ok) {
      badRequest(reply, supplierQuoteBaseUnitPriceResult.message);
      return null;
    }
    const itemDiscountResult = optionalLocalizedPercentage(item.discount, `items[${i}].discount`);
    if (!itemDiscountResult.ok) {
      badRequest(reply, itemDiscountResult.message);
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
    const unitType = normalizeUnitType(item.unitType);
    const durationUnit = durationUnitResult.value ?? 'months';
    const durationMonths = durationMonthsResult.value ?? defaultDurationMonthsForUnit(durationUnit);
    normalizedItems.push({
      id: normalizeNullableString(item.id),
      productId: item.productId || null,
      packageGroup: item.packageGroup as PackageGroup | undefined | null,
      saleBasis: item.saleBasis as ProductCostSnapshot['saleBasis'],
      unitCostOverride: item.unitCostOverride as number | null | undefined,
      productName: productNameResult.value,
      quantity: quantityResult.value,
      unitPrice: unitPriceResult.value,
      productCost: productCostResult.value ?? 0,
      productMolPercentage: normalizeNullableNumber(item.productMolPercentage),
      supplierQuoteId: normalizeNullableString(item.supplierQuoteId),
      supplierQuoteItemId: normalizeNullableString(item.supplierQuoteItemId),
      supplierQuoteSupplierName: normalizeNullableString(item.supplierQuoteSupplierName),
      supplierQuoteUnitPrice: supplierQuoteUnitPriceResult.value,
      supplierQuoteBaseQuantity: supplierQuoteBaseQuantityResult.value,
      supplierQuoteBaseUnitPrice: supplierQuoteBaseUnitPriceResult.value,
      unitType,
      discount: itemDiscountResult.value || 0,
      note: normalizeNullableString(item.note),
      durationMonths,
      durationUnit,
    });
  }

  return normalizedItems;
};

// Server-side supplier-link resolution (issue #779), mirroring the client-quotes route: a
// FRESHLY picked link takes its cost and metadata from the live supplier item — the client's
// cached copy may be stale, and storing/pushing it verbatim would let an outdated browser revert
// newer supplier pricing. A RETAINED link stays client-authoritative for the cost (that edit is
// pushed back onto the supplier item by the forward sync). "Retained" is keyed on
// supplierQuoteItemId so it also covers historical saves that rotated offer-item ids. Throws on a
// NEW link whose id doesn't resolve; a retained link
// tolerates a vanished supplier item (legacy dangle) by keeping the stored metadata.
// `inheritedItemIds` are the LINKED QUOTE's sourced supplier item ids: offers are created by
// converting a quote, which copies its sourced lines verbatim while the supplier quote already
// derives offer/accepted — those links are exempt from the fresh-link sourceable check (#812
// round 15); any other fresh link must reference a quote the picker would offer.
const resolveOfferItemSupplierLinks = async (
  request: FastifyRequest,
  items: NormalizedOfferItem[],
  existingItems: clientOffersRepo.ClientOfferItem[] | null,
  inheritedItemIds: ReadonlySet<string>,
  inheritedPricingItems: readonly (CostSource & {
    id: string;
    pricingSemanticsVersion?: unknown;
  })[] = [],
  preserveInheritedPricingSemantics = false,
  exec?: DbExecutor,
): Promise<NormalizedOfferItem[]> => {
  // Retained rows keep their exact marker; added rows inherit the document contract. This makes
  // MOL correct before replaceItems persists the rows and avoids downgrading mixed documents.
  const sources = existingItems?.length ? existingItems : inheritedPricingItems;
  const costSources =
    existingItems ??
    (requestHasPermission(request, 'sales.client_quotes.view') ? inheritedPricingItems : []);
  const versionedItems = await resolveProductCosts(
    inheritPricingSemanticsVersions(items, sources),
    costSources,
    hasAnyPermission(request.user?.permissions, PRODUCT_LIST_PERMISSIONS),
    exec,
  );
  const linkedIds = versionedItems
    .map((item) => item.supplierQuoteItemId)
    .filter((id): id is string => id !== null);
  if (linkedIds.length === 0) return versionedItems.map(withCalculatedClientLineMol);
  const snapshots = await supplierQuotesRepo.getQuoteItemSnapshots(linkedIds, exec);
  const existingByLink = new Map<string, clientOffersRepo.ClientOfferItem>();
  for (const existing of existingItems ?? []) {
    if (existing.supplierQuoteItemId && !existingByLink.has(existing.supplierQuoteItemId)) {
      existingByLink.set(existing.supplierQuoteItemId, existing);
    }
  }
  const resolvedItems = versionedItems.map((item) => {
    if (!item.supplierQuoteItemId) return item;
    const snapshot = snapshots.get(item.supplierQuoteItemId);
    const existing = existingByLink.get(item.supplierQuoteItemId);
    if (!snapshot) {
      if (existing) {
        return {
          ...item,
          supplierQuoteId: existing.supplierQuoteId ?? item.supplierQuoteId,
          supplierQuoteSupplierName:
            existing.supplierQuoteSupplierName ?? item.supplierQuoteSupplierName,
          supplierQuoteUnitPrice:
            item.supplierQuoteUnitPrice ?? existing.supplierQuoteUnitPrice ?? null,
        };
      }
      throw new Error(
        `supplierQuoteItemId "${item.supplierQuoteItemId}" does not reference an existing supplier quote item`,
      );
    }
    // Fresh link (not retained, not inherited from the linked quote): a stale tab or raw API
    // client could otherwise newly source a frozen/order-locked supplier quote, persisting a
    // line the editor immediately locks and the sync rejects (#812 round 15).
    if (
      !existing &&
      !inheritedItemIds.has(item.supplierQuoteItemId) &&
      snapshot.sourceable === false
    ) {
      throw new Error(
        `supplierQuoteItemId "${item.supplierQuoteItemId}" references a supplier quote that is no longer available for new sourcing`,
      );
    }
    // A FRESH link whose cost was deliberately edited away from the pick-time baseline (user
    // report after #812) keeps the edit — the sync pushes it onto the supplier item in the same
    // transaction. An untouched cost (== baseline, or no baseline at all) takes the live
    // supplier value, so a stale browser can't revert newer supplier pricing it never saw.
    const freshEditedCost =
      !existing &&
      item.supplierQuoteUnitPrice != null &&
      item.supplierQuoteBaseUnitPrice != null &&
      item.supplierQuoteUnitPrice !== item.supplierQuoteBaseUnitPrice
        ? item.supplierQuoteUnitPrice
        : null;
    return {
      ...item,
      pricingSemanticsVersion:
        !existing && !existingItems?.length && !preserveInheritedPricingSemantics
          ? snapshot.pricingSemanticsVersion
          : item.pricingSemanticsVersion,
      supplierQuoteId: snapshot.supplierQuoteId,
      supplierQuoteSupplierName: snapshot.supplierName,
      supplierQuoteUnitPrice: existing
        ? (item.supplierQuoteUnitPrice ?? existing.supplierQuoteUnitPrice ?? snapshot.netCost)
        : (freshEditedCost ?? snapshot.netCost),
    };
  });
  return resolvedItems.map(withCalculatedClientLineMol);
};

// A promotion inherits both the supplier-link exemption and the quote's pricing contract.
const linkedQuoteContext = async (
  exec: DbExecutor | undefined,
  linkedQuoteId: string | null | undefined,
): Promise<{
  sourcedItemIds: ReadonlySet<string>;
  pricingItems: clientQuotesRepo.ExistingQuoteItemSnapshot[];
}> => {
  if (!linkedQuoteId) {
    return {
      sourcedItemIds: new Set<string>(),
      pricingItems: [],
    };
  }
  const snapshots = await clientQuotesRepo.findItemSnapshotsForQuote(linkedQuoteId, exec);
  return {
    sourcedItemIds: new Set(
      snapshots
        .map((snapshot) => snapshot.supplierQuoteItemId)
        .filter((id): id is string => id != null),
    ),
    pricingItems: snapshots,
  };
};

const buildItemsForInsert = (
  items: NormalizedOfferItem[],
  persistedItemIds: ReadonlySet<string> = new Set(),
): clientOffersRepo.NewClientOfferItem[] => {
  const reusedItemIds = new Set<string>();
  return items.map((item) => {
    // The PUT route accepts client-generated ids for new rows too, so only retain an id that
    // belongs to this offer already. replaceItems preserves that row's pricing marker as a second
    // line of defense after the route has used it for the in-memory MOL calculation.
    const preservedId =
      item.id && persistedItemIds.has(item.id) && !reusedItemIds.has(item.id) ? item.id : null;
    if (preservedId) reusedItemIds.add(preservedId);
    return {
      id: preservedId ?? generatePrefixedId(ITEM_ID_PREFIXES.clientOfferItem),
      productId: item.productId,
      packageGroup: item.packageGroup,
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      productCostUnit: item.productCostUnit,
      saleBasis: item.saleBasis,
      unitCostOverride: item.unitCostOverride,
      productCost: item.productCost,
      productMolPercentage: item.productMolPercentage,
      discount: item.discount,
      note: item.note,
      supplierQuoteId: item.supplierQuoteId,
      supplierQuoteItemId: item.supplierQuoteItemId,
      supplierQuoteSupplierName: item.supplierQuoteSupplierName,
      supplierQuoteUnitPrice: item.supplierQuoteUnitPrice,
      unitType: item.unitType,
      durationMonths: item.durationMonths,
      durationUnit: item.durationUnit,
      pricingSemanticsVersion: item.pricingSemanticsVersion,
    };
  });
};

const buildOrderItemsFromOfferItems = (
  items: clientOffersRepo.ClientOfferItem[],
): clientsOrdersRepo.NewClientOrderItem[] =>
  items.map((item) => ({
    id: generatePrefixedId(ITEM_ID_PREFIXES.saleItem),
    productId: item.productId || null,
    packageGroup: item.packageGroup,
    productName: item.productName,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    productCostUnit: item.productCostUnit,
    saleBasis: item.saleBasis,
    unitCostOverride: item.unitCostOverride,
    productCost: item.productCost,
    productMolPercentage: calculateClientLineMol(item),
    discount: item.discount,
    note: item.note,
    supplierQuoteId: item.supplierQuoteId,
    supplierQuoteItemId: item.supplierQuoteItemId,
    supplierQuoteSupplierName: item.supplierQuoteSupplierName,
    supplierQuoteUnitPrice: item.supplierQuoteUnitPrice,
    supplierSaleId: null,
    supplierSaleItemId: null,
    supplierSaleSupplierName: null,
    unitType: item.unitType,
    durationMonths: item.durationMonths,
    durationUnit: item.durationUnit,
    pricingSemanticsVersion: item.pricingSemanticsVersion,
  }));

export default async function (fastify: FastifyInstance, _opts: unknown) {
  fastify.addHook('onRequest', authenticateToken);

  const readOfferDocument = async (id: string, tx: DbExecutor) => {
    const data = await clientOffersRepo.findFullForSnapshot(id, tx);
    return data ? projectOffer({ ...data.offer, items: data.items }) : null;
  };

  registerRevisionHistoryRoutes(fastify, {
    entityType: 'client_offer',
    viewPermission: 'sales.client_offers.view',
    updatePermission: 'sales.client_offers.update',
    exists: clientOffersRepo.existsById,
    list: revisionsRepo.listForOffer,
    find: revisionsRepo.findOfferById,
    updateTitle: revisionsRepo.updateOfferTitle,
    intents: customerRevisionIntents(
      'sales.client_offers.view',
      clientOffersRepo.lockExistingById,
      revisionsRepo.findOfferById,
      readOfferDocument,
    ),
    restore: async (offerId, revision, userId, tx) => {
      const missingReference = await findMissingSnapshotReference(revision.snapshot, tx);
      if (missingReference) {
        throw new RevisionRestoreConflict(missingReference, 'snapshot_reference_missing');
      }
      const restored = await restoreOfferRevision(offerId, revision, userId, tx);
      if (!restored) return null;
      return readOfferDocument(offerId, tx);
    },
    responseSchema: clientOfferSchema,
  });

  const snapshotPreState = async (
    offerId: string,
    reason: offerVersionsRepo.OfferVersionReason,
    request: FastifyRequest,
    tx: DbExecutor,
  ) => {
    const pre = await clientOffersRepo.findFullForSnapshot(offerId, tx);
    if (!pre) return;
    await offerVersionsRepo.insert(
      {
        offerId,
        snapshot: offerVersionsRepo.buildSnapshot(pre.offer, pre.items),
        reason,
        createdByUserId: request.user?.id ?? null,
      },
      tx,
    );
    return pre.items;
  };

  const findMissingSnapshotReference = async (
    snapshot: offerVersionsRepo.OfferVersionSnapshot,
    exec: DbExecutor = db,
  ): Promise<string | null> => {
    const clientExists = await clientsRepo.existsById(snapshot.offer.clientId, exec);
    if (!clientExists) {
      return `Snapshot client "${snapshot.offer.clientId}" no longer exists`;
    }

    const productIds = Array.from(
      new Set(
        snapshot.items
          .map((item) => item.productId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
    if (productIds.length === 0) return null;

    const products = await productsRepo.getSnapshots(productIds, exec);
    const missingProductId = productIds.find((id) => !products.has(id));
    return missingProductId ? `Snapshot product "${missingProductId}" no longer exists` : null;
  };

  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('sales.client_offers.view'),
      ],
      schema: {
        tags: ['client-offers'],
        summary: 'List client offers',
        response: {
          200: { type: 'array', items: clientOfferListItemSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request) => {
      const canViewOrders = requestHasPermission(request, 'accounting.clients_orders.view');
      const [offers, items] = await withDbTransaction(
        (tx) => Promise.all([clientOffersRepo.listAll(tx), clientOffersRepo.listAllItems(tx)]),
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );

      const itemsByOffer = new Map<string, clientOffersRepo.ClientOfferItem[]>();
      for (const item of items) {
        const list = itemsByOffer.get(item.offerId);
        if (list) list.push(item);
        else itemsByOffer.set(item.offerId, [item]);
      }

      return offers.map(({ linkedOrderId, ...offer }) =>
        projectOffer({
          ...offer,
          hasLinkedOrder: Boolean(linkedOrderId),
          ...(canViewOrders && linkedOrderId ? { linkedOrderId } : {}),
          items: itemsByOffer.get(offer.id) ?? [],
        }),
      );
    },
  );

  fastify.post(
    '/',
    {
      preHandler: guardDocumentFields('sales.client_offers'),
      onRequest: [requirePermission('sales.client_offers.create')],
      schema: {
        ...salesVersionedSchema,
        tags: ['client-offers'],
        summary: 'Create client offer',
        body: offerCreateBodySchema,
        response: {
          201: clientOfferSchema,
          ...standardErrorResponses,
        },
      },
    },
    salesSave('client_offer.create', readOfferDocument, async (request, reply, ctx) => {
      const {
        id: nextId,
        description,
        linkedQuoteId,
        clientId,
        clientName,
        items,
        paymentTerms,
        discount,
        discountType,
        status,
        deliveryDate,
        expirationDate,
        notes,
      } = request.body as {
        id?: unknown;
        description?: unknown;
        linkedQuoteId: unknown;
        clientId: unknown;
        clientName: unknown;
        items: OfferItemInput[] | unknown;
        paymentTerms: unknown;
        discount: unknown;
        discountType: unknown;
        status: unknown;
        deliveryDate: unknown;
        expirationDate: unknown;
        notes: unknown;
      };

      const nextIdResult = validateOptionalDocumentCode(nextId, 'id');
      if (!nextIdResult.ok) return badRequest(reply, nextIdResult.message);
      const linkedQuoteIdResult = requireNonEmptyString(linkedQuoteId, 'linkedQuoteId');
      if (!linkedQuoteIdResult.ok) return badRequest(reply, linkedQuoteIdResult.message);
      const clientIdResult = requireNonEmptyString(clientId, 'clientId');
      if (!clientIdResult.ok) return badRequest(reply, clientIdResult.message);
      const clientNameResult = requireNonEmptyString(clientName, 'clientName');
      if (!clientNameResult.ok) return badRequest(reply, clientNameResult.message);
      if (!Array.isArray(items) || items.length === 0) {
        return badRequest(reply, 'Items must be a non-empty array');
      }

      const sourceQuote = await clientQuotesRepo.findStatusAndClientName(
        linkedQuoteIdResult.value,
        ctx.exec,
      );
      if (!sourceQuote) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Source quote not found',
          action: 'client_offer.create.not_found',
          entityType: 'client_quote',
          entityId: linkedQuoteIdResult.value,
        });
      }
      const familyCandidates = await quoteCandidatesRepo.listForQuote(
        linkedQuoteIdResult.value,
        ctx.exec,
      );
      const legacyAcceptedCandidate = findLegacyAcceptedCandidate(
        linkedQuoteIdResult.value,
        sourceQuote.status,
        familyCandidates,
      );
      if (familyCandidates.length > 0 && !legacyAcceptedCandidate) {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Use quote candidate promotion to create a customer offer',
          action: 'client_offer.create.conflict',
          entityType: 'client_quote',
          entityId: linkedQuoteIdResult.value,
          details: { secondaryLabel: 'candidate_promotion_required' },
        });
      }

      // Effective accepted: `accepted` is terminal/frozen, so this equals the normalized stored
      // status and also folds the legacy `confirmed` spelling (issue #779).
      if (normalizeQuoteStatus(sourceQuote.status) !== 'accepted') {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Offers can only be created from accepted quotes',
          action: 'client_offer.create.conflict',
          entityType: 'client_quote',
          entityId: linkedQuoteIdResult.value,
          details: { secondaryLabel: 'source_quote_not_accepted' },
        });
      }

      if (await clientOffersRepo.findExistingForQuote(linkedQuoteIdResult.value, ctx.exec)) {
        return replyError(request, reply, {
          statusCode: 409,
          message: LINKED_OFFER_CONFLICT,
          action: 'client_offer.create.conflict',
          entityType: 'client_quote',
          entityId: linkedQuoteIdResult.value,
          details: { secondaryLabel: 'duplicate_offer_for_quote' },
        });
      }

      const expirationDateResult = parseDateString(expirationDate, 'expirationDate');
      if (!expirationDateResult.ok) return badRequest(reply, expirationDateResult.message);
      const deliveryDateResult = optionalDateString(deliveryDate, 'deliveryDate');
      if (!deliveryDateResult.ok) return badRequest(reply, deliveryDateResult.message);
      const discountTypeValue = discountType === 'currency' ? 'currency' : 'percentage';
      const discountResult = optionalLocalizedDocumentDiscount(
        discount,
        discountTypeValue,
        'discount',
      );
      if (!discountResult.ok) return badRequest(reply, discountResult.message);
      // Strict write-path parse (issue #779), mirroring the quote routes: unknown spellings 400
      // instead of 500ing on the DB CHECK constraint; legacy spellings fold to canonical.
      const statusValue = parseQuoteStatusInput(
        typeof status === 'string' && status ? status : 'draft',
      );
      if (statusValue === null || statusValue === 'offer') {
        return badRequest(reply, OFFER_STATUS_INPUT_ERROR);
      }
      const deliveryDateValue =
        deliveryDateResult.value ?? (statusValue === 'sent' ? todayLocalDateOnly() : null);

      let normalizedItems = normalizeItems(items as OfferItemInput[], reply);
      if (!normalizedItems) return;
      // All links are fresh on create — every sourced line takes the live supplier values. Links
      // copied from the quote being converted are exempt from the sourceable check (the supplier
      // quote legitimately derives offer/accepted by now); any OTHER fresh link must still
      // reference a pickable quote (#812 round 15).
      try {
        const linkedQuote = await linkedQuoteContext(ctx.exec, linkedQuoteIdResult.value);
        if (requestHasPermission(request, 'sales.client_quotes.view')) {
          normalizedItems = inheritPackageGroups(normalizedItems, linkedQuote.pricingItems);
          if (!validPackageGroups(normalizedItems))
            return badRequest(reply, 'Inconsistent package group');
        }
        normalizedItems = await resolveOfferItemSupplierLinks(
          request,
          normalizedItems,
          null,
          linkedQuote.sourcedItemIds,
          linkedQuote.pricingItems,
          linkedQuoteIdResult.value !== null,
          ctx.exec,
        );
      } catch (err) {
        return badRequest(reply, (err as Error).message);
      }

      type CreateOutcome =
        | {
            ok: false;
            statusCode: 404 | 409;
            message: string;
            action: string;
            secondaryLabel?: string;
          }
        | {
            ok: true;
            offer: clientOffersRepo.ClientOffer;
            items: clientOffersRepo.ClientOfferItem[];
            syncAudits: SupplierItemSyncAudit[];
          };

      let result: CreateOutcome;
      try {
        result = await ctx.transaction(async (tx): Promise<CreateOutcome> => {
          // Lock the source quote so a concurrent quote-restore (which gates on
          // "no linked offer exists") serializes against this insert.
          const lockedQuote = await clientQuotesRepo.lockCurrentById(linkedQuoteIdResult.value, tx);
          if (!lockedQuote) {
            return {
              ok: false,
              statusCode: 404,
              message: 'Source quote not found',
              action: 'client_offer.create.not_found',
            };
          }
          if (ctx.expectedVersion && Number(ctx.expectedVersion) !== lockedQuote.updatedAt)
            throw Object.assign(new Error('Source quote changed. Reload before continuing.'), {
              statusCode: 409,
            });
          if (normalizeQuoteStatus(lockedQuote.status) !== 'accepted') {
            return {
              ok: false,
              statusCode: 409,
              message: 'Offers can only be created from accepted quotes',
              action: 'client_offer.create.conflict',
              secondaryLabel: 'source_quote_not_accepted',
            };
          }
          if (legacyAcceptedCandidate) {
            const lockedCandidates = await quoteCandidatesRepo.listForQuote(
              linkedQuoteIdResult.value,
              tx,
            );
            if (
              !findLegacyAcceptedCandidate(
                linkedQuoteIdResult.value,
                lockedQuote.status,
                lockedCandidates,
              )
            ) {
              return {
                ok: false,
                statusCode: 409,
                message: 'Use quote candidate promotion to create a customer offer',
                action: 'client_offer.create.conflict',
                secondaryLabel: 'candidate_promotion_required',
              };
            }
          }
          const existing = await clientOffersRepo.findExistingForQuote(
            linkedQuoteIdResult.value,
            tx,
          );
          if (existing) {
            return {
              ok: false,
              statusCode: 409,
              message: LINKED_OFFER_CONFLICT,
              action: 'client_offer.create.conflict',
              secondaryLabel: 'duplicate_offer_for_quote',
            };
          }

          let offerId: string;
          if (nextIdResult.value) {
            await reserveDocumentCodeCounterFromCode('client_offer', nextIdResult.value, tx);
            offerId = nextIdResult.value;
          } else {
            offerId = await allocateDocumentCode('client_offer', {
              exec: tx,
              sourceCode: linkedQuoteIdResult.value,
            });
          }
          const offer = await clientOffersRepo.create(
            {
              id: offerId,
              description: (description as string | null | undefined) ?? null,
              linkedQuoteId: linkedQuoteIdResult.value,
              clientId: lockedQuote.clientId,
              clientName: lockedQuote.clientName,
              paymentTerms:
                typeof paymentTerms === 'string' && paymentTerms ? paymentTerms : 'immediate',
              discount: discountResult.value || 0,
              discountType: discountTypeValue,
              status: statusValue,
              deliveryDate: deliveryDateValue,
              expirationDate: expirationDateResult.value,
              notes: (notes as string | null | undefined) ?? null,
            },
            tx,
          );
          // A migrated accepted/no-offer quote follows the legacy conversion path. The application
          // payload omits linkedQuoteCandidateId; migration 0101's rolling-deploy trigger fills it
          // for old and new legacy writers. The accepted parent keeps deletion on the legacy branch
          // rather than treating this as a candidate-promotion rollback.
          // Bidirectional sync on CREATE too (user report after #812): a sourced line whose
          // quantity/cost was edited away from its pick-time baseline pushes the edit onto the
          // supplier item, atomically with the offer write. Conversion-inherited and
          // baseline-less lines are skipped (no diff anchor); audits are logged after commit.
          const [createdItems, syncAudits] = await Promise.all([
            clientOffersRepo.insertItems(offer.id, buildItemsForInsert(normalizedItems), tx),
            syncSupplierItemsFromClientLines(
              request,
              'client_offer.create',
              normalizedItems,
              [],
              tx,
            ),
          ]);
          return { ok: true, offer, items: createdItems, syncAudits };
        });
      } catch (err) {
        // The client→supplier item sync refuses to write frozen/order-locked supplier quotes or
        // to run without the supplier-quote update grant; the tx rolled back, so the offer was
        // rejected together with the supplier write (issue #779).
        if (err instanceof SupplierItemSyncError) {
          return replySupplierItemSyncError(request, reply, err, {
            entityType: 'client_offer',
            entityId: nextIdResult.value ?? 'auto',
          });
        }
        const codeCollision = replyDocumentCodeCollision(
          request,
          reply,
          err,
          'client_offer.create.conflict',
          'client_offer',
        );
        if (codeCollision) return codeCollision;
        const dup = getUniqueViolation(err);
        if (dup && (dup.constraint === 'customer_offers_pkey' || dup.detail?.includes('(id)'))) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Offer ID already exists',
            action: 'client_offer.create.conflict',
            entityType: 'client_offer',
            details: { secondaryLabel: 'duplicate_id' },
          });
        }
        if (
          dup &&
          (dup.constraint === 'idx_customer_offers_linked_quote_id' ||
            dup.detail?.includes('(linked_quote_id)'))
        ) {
          return replyError(request, reply, {
            statusCode: 409,
            message: LINKED_OFFER_CONFLICT,
            action: 'client_offer.create.conflict',
            entityType: 'client_quote',
            entityId: linkedQuoteIdResult.value,
            details: { secondaryLabel: 'duplicate_offer_for_quote' },
          });
        }
        throw err;
      }

      if (!result.ok) {
        return replyError(request, reply, {
          statusCode: result.statusCode,
          message: result.message,
          action: result.action,
          entityType: 'client_quote',
          entityId: linkedQuoteIdResult.value,
          details: result.secondaryLabel ? { secondaryLabel: result.secondaryLabel } : undefined,
        });
      }
      const createdOffer = result.offer;
      const createdItems = result.items;

      ctx.afterCommit(() => logSupplierItemSyncAudits(request, result.syncAudits));

      ctx.afterCommit(() =>
        logAudit({
          request,
          action: 'client_offer.created',
          entityType: 'client_offer',
          entityId: createdOffer.id,
          details: {
            targetLabel: createdOffer.id,
            secondaryLabel: createdOffer.clientName,
          },
        }),
      );
      return ctx.exec
        ? readOfferDocument(createdOffer.id, ctx.exec)
        : projectOffer({ ...createdOffer, items: createdItems });
    }),
  );

  fastify.put(
    '/:id',
    {
      preHandler: guardDocumentFields('sales.client_offers'),
      onRequest: [requirePermission('sales.client_offers.update')],
      schema: {
        headers: mutationHeaders,
        tags: ['client-offers'],
        summary: 'Update client offer',
        params: idParamSchema,
        body: offerUpdateBodySchema,
        response: {
          200: clientOfferSchema,
          ...standardErrorResponses,
        },
      },
    },
    salesSave('client_offer.update', readOfferDocument, async (request, reply, ctx) => {
      const { id } = request.params as { id: string };
      const {
        id: nextId,
        updatedAt,
        description,
        clientId,
        clientName,
        items,
        paymentTerms,
        discount,
        discountType,
        status,
        deliveryDate,
        expirationDate,
        notes,
      } = request.body as {
        id?: unknown;
        updatedAt?: number;
        description?: unknown;
        clientId?: unknown;
        clientName?: unknown;
        items?: OfferItemInput[] | unknown;
        paymentTerms?: unknown;
        discount?: unknown;
        discountType?: unknown;
        status?: unknown;
        deliveryDate?: unknown;
        expirationDate?: unknown;
        notes?: unknown;
      };

      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const existingOffer = await clientOffersRepo.findExisting(idResult.value, ctx.exec);
      if (!existingOffer) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Offer not found',
          action: 'client_offer.update.not_found',
          entityType: 'client_offer',
          entityId: idResult.value,
        });
      }

      // Strict write-path parse (issue #779), mirroring the client/supplier quote routes: unknown
      // or derived-only spellings (e.g. the round-tripped 'expired') 400 instead of 500ing on the
      // DB CHECK constraint, and legacy spellings fold to canonical before the guards compare.
      const targetStatus =
        status === undefined
          ? null
          : parseQuoteStatusInput(typeof status === 'string' ? status : '');
      if (status !== undefined && (targetStatus === null || targetStatus === 'offer')) {
        return badRequest(reply, OFFER_STATUS_INPUT_ERROR);
      }
      const statusChanged =
        targetStatus !== null && targetStatus !== normalizeQuoteStatus(existingOffer.status);

      const isTerminalToDraftRevert =
        targetStatus === 'draft' && TERMINAL_OFFER_STATUSES.has(existingOffer.status);
      if (isTerminalToDraftRevert) {
        if (!canRevertTerminalOfferStatus(request)) {
          return reply.code(403).send({ error: TERMINAL_REVERT_ROLE_ERROR });
        }
        return reply.code(409).send({ error: TERMINAL_REVERT_ERROR });
      }
      // Any other transition off a terminal status is frozen: without this, a plain status PUT
      // could flip accepted→denied — or walk accepted→sent→draft, voiding the role gate and the
      // linked-sale check of the revert flow above. No-op resends stay tolerated.
      if (statusChanged && TERMINAL_OFFER_STATUSES.has(existingOffer.status)) {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Accepted or denied offers cannot change status; use the revert-to-draft action',
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: 'terminal_read_only',
            fromValue: existingOffer.status,
            toValue: targetStatus ?? undefined,
          },
          extraBody: { currentStatus: existingOffer.status },
        });
      }

      // Derived #779 status: `expired` overrides draft/sent once the offer's own expiration date
      // has passed; accepted/denied are frozen and never expire.
      const currentEffective = effectiveQuoteStatusFromDate(
        existingOffer.status,
        existingOffer.expirationDate,
      );
      // One declared field set, several derived guards (issue #779). The expiration date is NOT
      // in the set: it stays editable on non-draft and expired offers — extending it is the only
      // exit from `expired` — and is locked again only on terminal accepted/denied offers below.
      const hasNonExpirationContentUpdate =
        description !== undefined ||
        clientId !== undefined ||
        clientName !== undefined ||
        items !== undefined ||
        paymentTerms !== undefined ||
        discount !== undefined ||
        discountType !== undefined ||
        deliveryDate !== undefined ||
        notes !== undefined;
      // The non-draft lock outranks the expired one: for a SENT offer "extend the date" would not
      // make its content editable, so it gets the accurate non-draft message; the expired guard
      // below then only ever fires for an expired DRAFT offer.
      if (existingOffer.status !== 'draft' && hasNonExpirationContentUpdate) {
        return replyError(request, reply, {
          statusCode: 409,
          message: NON_DRAFT_READ_ONLY_ERROR,
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: 'non_draft_read_only',
            fromValue: existingOffer.status,
          },
          extraBody: { currentStatus: existingOffer.status },
        });
      }
      // Expired offers are content-read-only EXCEPT their expiration date — a plain
      // expirationDate write is how an offer leaves `expired` (issue #779). Mirrors the
      // client-quote rule; status changes are handled by the freeze below.
      if (currentEffective === 'expired' && hasNonExpirationContentUpdate) {
        return replyError(request, reply, {
          statusCode: 409,
          message: EXPIRED_READ_ONLY_ERROR,
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: 'expired_read_only',
            fromValue: 'expired',
          },
        });
      }
      // Terminal accepted/denied offers are frozen entirely — including the expiration date
      // (they can never expire, so there is no validity to renew).
      if (TERMINAL_OFFER_STATUSES.has(existingOffer.status) && expirationDate !== undefined) {
        return replyError(request, reply, {
          statusCode: 409,
          message: NON_DRAFT_READ_ONLY_ERROR,
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: 'non_draft_read_only',
            fromValue: existingOffer.status,
          },
          extraBody: { currentStatus: existingOffer.status },
        });
      }
      // Scaduto freezes manual status changes — an offer leaves `expired` only by extending its
      // expiration date. A no-op resend of the stored status stays tolerated (issue #779).
      if (currentEffective === 'expired' && statusChanged) {
        return replyError(request, reply, {
          statusCode: 409,
          message: 'Expired offers cannot change status; extend the expiration date instead',
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: { secondaryLabel: 'expired_read_only', fromValue: 'expired' },
        });
      }

      let nextIdValue: string | undefined | null = nextId as string | undefined | null;
      if (nextId !== undefined) {
        const nextIdResult =
          typeof nextId === 'string' && nextId.trim() === idResult.value
            ? ({ ok: true, value: idResult.value } as const)
            : validateOptionalDocumentCode(nextId, 'id');
        if (!nextIdResult.ok) return badRequest(reply, nextIdResult.message);
        nextIdValue = nextIdResult.value;
        if (nextIdResult.value) {
          if (await clientOffersRepo.findIdConflict(nextIdResult.value, idResult.value, ctx.exec)) {
            return replyError(request, reply, {
              statusCode: 409,
              message: 'Offer ID already exists',
              action: 'client_offer.update.conflict',
              entityType: 'client_offer',
              entityId: idResult.value,
              details: { secondaryLabel: 'duplicate_id', toValue: nextIdResult.value },
            });
          }
        }
      }

      let clientIdValue = clientId;
      if (clientId !== undefined) {
        const clientIdResult = optionalNonEmptyString(clientId, 'clientId');
        if (!clientIdResult.ok) return badRequest(reply, clientIdResult.message);
        clientIdValue = clientIdResult.value;
      }

      let clientNameValue = clientName;
      if (clientName !== undefined) {
        const clientNameResult = optionalNonEmptyString(clientName, 'clientName');
        if (!clientNameResult.ok) return badRequest(reply, clientNameResult.message);
        clientNameValue = clientNameResult.value;
      }

      if (existingOffer.linkedQuoteId) {
        const lockedFields: string[] = [];
        if (
          clientIdValue !== undefined &&
          clientIdValue !== null &&
          clientIdValue !== existingOffer.clientId
        ) {
          lockedFields.push('clientId');
        }
        if (
          clientNameValue !== undefined &&
          clientNameValue !== null &&
          clientNameValue !== existingOffer.clientName
        ) {
          lockedFields.push('clientName');
        }
        if (lockedFields.length > 0) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Quote-linked offer client details are read-only',
            action: 'client_offer.update.conflict',
            entityType: 'client_offer',
            entityId: idResult.value,
            details: {
              targetLabel: idResult.value,
              secondaryLabel: 'quote_linked_locked_fields',
              changedFields: lockedFields,
            },
            extraBody: { fields: lockedFields },
          });
        }
      }

      let expirationDateValue = expirationDate;
      if (expirationDate !== undefined) {
        const expirationDateResult = optionalDateString(expirationDate, 'expirationDate');
        if (!expirationDateResult.ok) return badRequest(reply, expirationDateResult.message);
        expirationDateValue = expirationDateResult.value;
      }

      const discountTypeValue: 'currency' | 'percentage' | undefined =
        discountType === undefined
          ? undefined
          : discountType === 'currency'
            ? 'currency'
            : 'percentage';
      const effectiveDiscountType = discountTypeValue ?? existingOffer.discountType;
      const discountPairChanged =
        (discount !== undefined && discount !== existingOffer.discount) ||
        (discountTypeValue !== undefined && discountTypeValue !== existingOffer.discountType);
      const createsClientOrder = statusChanged && targetStatus === 'accepted';
      let discountValue: number | null | undefined;
      if (discountPairChanged || createsClientOrder) {
        const discountResult = optionalLocalizedDocumentDiscount(
          discount === undefined ? existingOffer.discount : discount,
          effectiveDiscountType,
          'discount',
        );
        if (!discountResult.ok) return badRequest(reply, discountResult.message);
        discountValue = discount === undefined ? undefined : discountResult.value;
      }

      let deliveryDateValue = deliveryDate;
      if (deliveryDate !== undefined) {
        const deliveryDateResult = optionalDateString(deliveryDate, 'deliveryDate');
        if (!deliveryDateResult.ok) return badRequest(reply, deliveryDateResult.message);
        deliveryDateValue = deliveryDateResult.value;
      }

      let normalizedItemsForUpdate: NormalizedOfferItem[] | null = null;
      let previousSyncLines: PreviousClientLine[] = [];
      let persistedOfferItemIds: ReadonlySet<string> = new Set();
      if (items !== undefined) {
        if (!Array.isArray(items) || items.length === 0) {
          return badRequest(reply, 'Items must be a non-empty array');
        }
        normalizedItemsForUpdate = normalizeItems(items as OfferItemInput[], reply);
        if (!normalizedItemsForUpdate) return;
        const existingOfferItems = await clientOffersRepo.findItemsForOffer(
          idResult.value,
          ctx.exec,
        );
        try {
          normalizedItemsForUpdate = await resolveOfferItemSupplierLinks(
            request,
            normalizedItemsForUpdate,
            existingOfferItems,
            // Re-adding a line the linked quote sources stays allowed (it was inherited via the
            // conversion); only genuinely new picks must be sourceable (#812 round 15).
            (await linkedQuoteContext(ctx.exec, existingOffer.linkedQuoteId)).sourcedItemIds,
            undefined,
            false,
            ctx.exec,
          );
        } catch (err) {
          return badRequest(reply, (err as Error).message);
        }
        // Previous stored lines for the supplier-item sync's genuine-edit diff (issue #779) —
        // the stored item shape structurally satisfies PreviousClientLine.
        previousSyncLines = existingOfferItems;
        persistedOfferItemIds = new Set(existingOfferItems.map((item) => item.id));
      }

      // Derived from the declared field set above so the two lists can't drift (issue #779).
      const isIdOnlyUpdate =
        nextId !== undefined &&
        status === undefined &&
        expirationDate === undefined &&
        !hasNonExpirationContentUpdate;

      let result: {
        offer: clientOffersRepo.ClientOffer | null;
        items: clientOffersRepo.ClientOfferItem[];
        syncAudits: SupplierItemSyncAudit[];
        updateConflict?: {
          message: string;
          secondaryLabel: string;
          fromValue?: string;
        };
        previousStatus?: string;
        createdOrder?: {
          order: clientsOrdersRepo.ClientOrder;
          items: clientsOrdersRepo.ClientOrderItem[];
        };
      };
      try {
        result = await ctx.transaction(async (tx) => {
          // Sale-order creation takes the same offer-row lock before inserting its link.
          // Lock every update, then verify the non-locking validation read is still current.
          const lockedOffer = await clientOffersRepo.lockExistingById(idResult.value, tx);
          if (!lockedOffer) return { offer: null, items: [], syncAudits: [] };
          if (
            (updatedAt !== undefined && updatedAt !== lockedOffer.updatedAt) ||
            !hasSameUpdateGuardState(existingOffer, lockedOffer)
          ) {
            return {
              offer: null,
              items: [],
              syncAudits: [],
              updateConflict: {
                message: CONCURRENT_OFFER_UPDATE_ERROR,
                secondaryLabel: 'concurrent_update',
                fromValue: existingOffer.status,
              },
            };
          }
          if (await clientOffersRepo.findLinkedSaleId(idResult.value, tx)) {
            return {
              offer: null,
              items: [],
              syncAudits: [],
              updateConflict: {
                message: 'Cannot update an offer once a sale order has been created from it',
                secondaryLabel: 'sale_order_exists',
              },
            };
          }

          // The date-based guard can change without a database write while input validation runs.
          const lockedEffective = effectiveQuoteStatusFromDate(
            lockedOffer.status,
            lockedOffer.expirationDate,
          );
          if (
            lockedEffective === 'expired' &&
            (hasNonExpirationContentUpdate ||
              (targetStatus !== null && targetStatus !== normalizeQuoteStatus(lockedOffer.status)))
          ) {
            return {
              offer: null,
              items: [],
              syncAudits: [],
              updateConflict: {
                message: EXPIRED_READ_ONLY_ERROR,
                secondaryLabel: 'expired_read_only',
                fromValue: 'expired',
              },
            };
          }

          // Accepting a draft is an implicit send: reserve its immutable revision before the
          // acceptance creates a downstream order.
          const revisionIntent =
            normalizeQuoteStatus(lockedOffer.status) === 'draft' &&
            ['sent', 'accepted'].includes(normalizeQuoteStatus(targetStatus ?? lockedOffer.status));
          const createsClientOrder =
            targetStatus === 'accepted' &&
            targetStatus !== normalizeQuoteStatus(lockedOffer.status);
          const shouldStampDeliveryDate =
            targetStatus === 'sent' &&
            lockedOffer.status !== 'sent' &&
            !lockedOffer.deliveryDate &&
            !deliveryDateValue;
          const automaticDeliveryDate = shouldStampDeliveryDate ? todayLocalDateOnly() : undefined;
          // When the client omits deliveryDate, leave it undefined so the repo keeps the column.
          // When it sends null, still allow the draft→sent auto-stamp (same as create); otherwise
          // write the explicit null so COALESCE can no longer trap clears on ordinary updates.
          const resolvedDeliveryDate =
            deliveryDate !== undefined
              ? ((deliveryDateValue as string | null) ?? automaticDeliveryDate ?? null)
              : automaticDeliveryDate;
          const supplierRevisionStates = revisionIntent
            ? await lockSupplierRevisionStates(
                await sourcedSupplierQuoteIds(
                  normalizedItemsForUpdate ??
                    (await clientOffersRepo.findItemsForOffer(idResult.value, tx)),
                  tx,
                ),
                tx,
              )
            : new Map<string, string>();
          // ID-only renames cascade through the FK and don't alter snapshot content, so we
          // skip them to keep the history clean.
          if (!isIdOnlyUpdate) {
            const before = await snapshotPreState(idResult.value, 'update', request, tx);
            if (before && normalizedItemsForUpdate)
              assertPackageReplacement(before, normalizedItemsForUpdate, request.body);
          }
          let renamedOffer: clientOffersRepo.ClientOffer | null = null;
          if (nextIdValue && nextIdValue !== idResult.value) {
            renamedOffer = await clientOffersRepo.rename(idResult.value, nextIdValue, tx);
            if (!renamedOffer) return { offer: null, items: [], syncAudits: [] };
            await reserveDocumentCodeCounterFromCode('client_offer', nextIdValue, tx);
          }
          // id-only renames have nothing left to write — reuse the row returned by rename().
          const offer =
            isIdOnlyUpdate && renamedOffer
              ? renamedOffer
              : await clientOffersRepo.update(
                  renamedOffer?.id ?? idResult.value,
                  {
                    description: description as string | null | undefined,
                    clientId: (clientIdValue as string | null | undefined) ?? null,
                    clientName: (clientNameValue as string | null | undefined) ?? null,
                    paymentTerms: (paymentTerms as string | null | undefined) ?? null,
                    discount: (discountValue as number | null | undefined) ?? null,
                    discountType: discountTypeValue ?? null,
                    status: targetStatus,
                    ...(resolvedDeliveryDate !== undefined
                      ? { deliveryDate: resolvedDeliveryDate }
                      : {}),
                    expirationDate: (expirationDateValue as string | null | undefined) ?? null,
                    notes: (notes as string | null | undefined) ?? null,
                  },
                  tx,
                );
          if (!offer) return { offer: null, items: [], syncAudits: [] };
          const updatedItems = normalizedItemsForUpdate
            ? await clientOffersRepo.replaceItems(
                offer.id,
                buildItemsForInsert(normalizedItemsForUpdate, persistedOfferItemIds),
                tx,
              )
            : await clientOffersRepo.findItemsForOffer(offer.id, tx);
          let createdOrder:
            | {
                order: clientsOrdersRepo.ClientOrder;
                items: clientsOrdersRepo.ClientOrderItem[];
              }
            | undefined;
          // Bidirectional sync (issue #779): push GENUINE client-side edits of supplier-sourced
          // line fields (quantity, unit cost) onto the referenced supplier quote items,
          // atomically with the offer write. The audit entries are logged after commit.
          const syncAudits = normalizedItemsForUpdate
            ? await syncSupplierItemsFromClientLines(
                request,
                'client_offer.update',
                normalizedItemsForUpdate,
                previousSyncLines,
                tx,
              )
            : [];
          let revisedOffer = offer;
          if (revisionIntent) {
            const revision = await createOfferRevisionIfChanged(
              offer.id,
              request.user?.id ?? null,
              tx,
            );
            if (revision) revisedOffer = { ...offer, ...revision };
            await createDerivedSupplierRevisions(
              supplierRevisionStates,
              request.user?.id ?? null,
              tx,
            );
          }
          if (createsClientOrder) {
            const existingOrder = await clientsOrdersRepo.findExistingForOffer(offer.id, null, tx);
            if (existingOrder) {
              throw new AutoClientOrderConflictError('A sale order already exists for this offer');
            }
            createdOrder = await createClientOrderRows(
              {
                description: offer.description ?? null,
                linkedQuoteId: offer.linkedQuoteId || null,
                linkedOfferId: offer.id,
                clientId: offer.clientId,
                clientName: offer.clientName,
                paymentTerms: offer.paymentTerms || 'immediate',
                discount: offer.discount,
                discountType: offer.discountType,
                status: 'draft',
                notes: offer.notes,
              },
              buildOrderItemsFromOfferItems(updatedItems),
              tx,
            );
          }
          return {
            offer: revisedOffer,
            items: updatedItems,
            syncAudits,
            createdOrder,
            previousStatus: lockedOffer.status,
          };
        });
      } catch (err) {
        // The client→supplier item sync refuses to write frozen/order-locked supplier quotes or
        // to run without the supplier-quote update grant; the tx rolled back, so the offer write
        // was rejected together with the supplier write (issue #779).
        if (err instanceof SupplierItemSyncError) {
          return replySupplierItemSyncError(request, reply, err, {
            entityType: 'client_offer',
            entityId: idResult.value,
          });
        }
        const codeCollision = replyDocumentCodeCollision(
          request,
          reply,
          err,
          'client_offer.update.conflict',
          'client_order',
        );
        if (codeCollision) return codeCollision;
        const dup = getUniqueViolation(err);
        if (dup && (dup.constraint === 'customer_offers_pkey' || dup.detail?.includes('(id)'))) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Offer ID already exists',
            action: 'client_offer.update.conflict',
            entityType: 'client_offer',
            entityId: idResult.value,
            details: { secondaryLabel: 'duplicate_id' },
          });
        }
        if (dup && (dup.constraint === 'sales_pkey' || dup.detail?.includes('(id)'))) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Order ID already exists',
            action: 'client_offer.update.conflict',
            entityType: 'client_order',
            details: { secondaryLabel: 'duplicate_order_id' },
          });
        }
        if (
          dup &&
          (dup.constraint === 'idx_sales_linked_offer_id_unique' ||
            dup.detail?.includes('(linked_offer_id)'))
        ) {
          return replyError(request, reply, {
            statusCode: 409,
            message: 'A sale order already exists for this offer',
            action: 'client_offer.update.conflict',
            entityType: 'client_offer',
            entityId: idResult.value,
            details: { secondaryLabel: 'duplicate_order_for_offer' },
          });
        }
        if (err instanceof AutoClientOrderConflictError) {
          return replyError(request, reply, {
            statusCode: 409,
            message: err.message,
            action: 'client_offer.update.conflict',
            entityType: 'client_offer',
            entityId: idResult.value,
            details: { secondaryLabel: 'duplicate_order_for_offer' },
          });
        }
        throw err;
      }

      const updatedOffer = result.offer;
      const updatedItems = result.items;
      if (result.updateConflict) {
        return replyError(request, reply, {
          statusCode: 409,
          message: result.updateConflict.message,
          errorCode:
            result.updateConflict.secondaryLabel === 'concurrent_update'
              ? 'stale_offer'
              : undefined,
          action: 'client_offer.update.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            secondaryLabel: result.updateConflict.secondaryLabel,
            fromValue: result.updateConflict.fromValue,
          },
        });
      }
      if (!updatedOffer) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Offer not found',
          action: 'client_offer.update.not_found',
          entityType: 'client_offer',
          entityId: idResult.value,
        });
      }

      ctx.afterCommit(() => logSupplierItemSyncAudits(request, result.syncAudits));
      const response = ctx.exec
        ? await readOfferDocument(updatedOffer.id, ctx.exec)
        : projectOffer({ ...updatedOffer, items: updatedItems });
      if (!response) throw Object.assign(new Error('Missing updated offer'), { statusCode: 409 });
      const createdOrder = result.createdOrder;
      if (createdOrder)
        ctx.afterCommit(async () => {
          const { supplierOrders, warnings } = await autoCreateSupplierOrdersForClientOrder(
            request,
            createdOrder.order,
            createdOrder.items,
            new Set(
              createdOrder.items.flatMap((item) =>
                item.supplierQuoteItemId ? [item.supplierQuoteItemId] : [],
              ),
            ),
            withDbTransaction,
          );
          Object.assign(response, {
            autoCreated: { clientOrder: { id: createdOrder.order.id }, supplierOrders },
            ...(warnings.length ? { warnings } : {}),
          });
          await logClientOrderCreated(request, createdOrder.order);
        });
      const nextStatus = targetStatus ?? updatedOffer.status;
      const previousStatus = result.previousStatus ?? existingOffer.status;
      const didStatusChange = targetStatus !== null && previousStatus !== nextStatus;
      ctx.afterCommit(() =>
        logAudit({
          request,
          action: 'client_offer.updated',
          entityType: 'client_offer',
          entityId: updatedOffer.id,
          details: {
            targetLabel: updatedOffer.id,
            secondaryLabel: updatedOffer.clientName,
            fromValue: didStatusChange ? previousStatus : undefined,
            toValue: didStatusChange ? nextStatus : undefined,
          },
        }),
      );

      return response;
    }),
  );

  fastify.post(
    '/:id/revert-to-draft',
    {
      onRequest: [requireRole(ADMIN_ROLE_ID, TOP_MANAGER_ROLE_ID)],
      preValidation: async (request) => {
        request.body ??= {};
      },
      schema: {
        ...salesVersionedSchema,
        tags: ['client-offers'],
        summary: 'Revert a terminal client offer to draft',
        params: idParamSchema,
        body: offerRevertToDraftBodySchema,
        response: {
          200: clientOfferSchema,
          ...standardErrorResponses,
        },
      },
    },
    salesSave('client_offer.revert', readOfferDocument, async (request, reply, ctx) => {
      const { id } = request.params as { id: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const { reason } = (request.body ?? {}) as { reason?: unknown };
      const reasonResult = optionalNonEmptyString(reason, 'reason');
      if (!reasonResult.ok) return badRequest(reply, reasonResult.message);

      type RevertOutcome =
        | { ok: false; status: number; body: Record<string, unknown> }
        | {
            ok: true;
            previousStatus: string;
            offer: clientOffersRepo.ClientOffer;
            items: clientOffersRepo.ClientOfferItem[];
          };

      const result: RevertOutcome = await ctx.transaction(async (tx) => {
        const current = await clientOffersRepo.lockExistingById(idResult.value, tx);
        if (!current) {
          return { ok: false, status: 404, body: { error: 'Offer not found' } };
        }
        if (ctx.expectedVersion && Number(ctx.expectedVersion) !== current.updatedAt)
          throw Object.assign(new Error('Offer changed. Reload before continuing.'), {
            statusCode: 409,
          });
        if (!TERMINAL_OFFER_STATUSES.has(current.status)) {
          return {
            ok: false,
            status: 409,
            body: {
              error: 'Only accepted or denied offers can be reverted to draft',
              currentStatus: current.status,
            },
          };
        }

        const linkedSaleId = await clientOffersRepo.findLinkedSaleId(idResult.value, tx);
        if (linkedSaleId) {
          return {
            ok: false,
            status: 409,
            body: { error: TERMINAL_REVERT_LINKED_SALE_ERROR },
          };
        }

        await snapshotPreState(idResult.value, 'update', request, tx);
        const offer = await clientOffersRepo.update(idResult.value, { status: 'draft' }, tx);
        if (!offer) {
          return { ok: false, status: 404, body: { error: 'Offer not found' } };
        }
        const items = await clientOffersRepo.findItemsForOffer(offer.id, tx);
        return { ok: true, previousStatus: current.status, offer, items };
      });

      if (!result.ok) {
        return reply.code(result.status).send(result.body);
      }

      ctx.afterCommit(() =>
        logAudit({
          request,
          action: 'client_offer.reverted_to_draft',
          entityType: 'client_offer',
          entityId: result.offer.id,
          details: {
            targetLabel: result.offer.id,
            secondaryLabel: result.offer.clientName,
            changedFields: ['status'],
            fromValue: result.previousStatus,
            toValue: 'draft',
            reason: reasonResult.value ?? undefined,
          },
        }),
      );

      return ctx.exec
        ? readOfferDocument(result.offer.id, ctx.exec)
        : projectOffer({ ...result.offer, items: result.items });
    }),
  );

  fastify.delete(
    '/:id',
    {
      onRequest: [requirePermission('sales.client_offers.delete')],
      schema: {
        ...salesVersionedSchema,
        tags: ['client-offers'],
        summary: 'Delete client offer',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    salesDelete('client_offer.delete', async (request, reply, tx, expectedVersion) => {
      const { id } = request.params as { id: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) throw Object.assign(new Error(idResult.message), { statusCode: 400 });

      const offer = await clientOffersRepo.findExisting(idResult.value, tx);
      if (!offer) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Offer not found',
          action: 'client_offer.delete.not_found',
          entityType: 'client_offer',
          entityId: idResult.value,
        });
      }

      const linkedQuoteId = offer.linkedQuoteId;
      if (expectedVersion && Number(expectedVersion) !== offer.updatedAt)
        throw Object.assign(new Error('Offer changed. Reload before deleting.'), {
          statusCode: 409,
        });
      if (expectedVersion && offer.linkedQuoteCandidateId && linkedQuoteId)
        await clientQuotesRepo.lockCurrentById(linkedQuoteId, tx);
      const linkedQuote =
        offer.linkedQuoteCandidateId && linkedQuoteId
          ? await clientQuotesRepo.findStatusAndClientName(linkedQuoteId, tx)
          : null;
      const linkedQuoteStatus = linkedQuote ? normalizeQuoteStatus(linkedQuote.status) : null;
      // Migration 0101 backfilled the candidate link on pre-existing offers too. Only a parent
      // currently in `offer` represents the new promotion flow; accepted legacy parents must keep
      // the ordinary draft-offer delete path.
      const shouldRollbackCandidatePromotion =
        offer.linkedQuoteCandidateId && linkedQuoteId && linkedQuoteStatus === 'offer';
      const legacyQuoteIdToReactivate =
        offer.linkedQuoteCandidateId && linkedQuoteId && linkedQuoteStatus === 'accepted'
          ? linkedQuoteId
          : null;
      if (
        (shouldRollbackCandidatePromotion || legacyQuoteIdToReactivate) &&
        !requestHasPermission(request, 'sales.client_quotes.update')
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'client_offer.delete.denied',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            secondaryLabel: 'quote_update_permission_required',
            changedFields: ['sales.client_quotes.update'],
          },
        });
      }
      if (shouldRollbackCandidatePromotion) {
        try {
          await rollbackQuotePromotion(
            {
              quoteId: linkedQuoteId,
              offerId: idResult.value,
              createdByUserId: request.user?.id ?? null,
              rejectExpiredOffer: true,
              offerVersion: expectedVersion,
            },
            tx,
          );
        } catch (error) {
          if (error instanceof QuotePromotionRollbackError) {
            return replyError(request, reply, {
              statusCode: 409,
              message: error.message,
              action: 'client_offer.delete.conflict',
              entityType: 'client_offer',
              entityId: idResult.value,
              details: { secondaryLabel: error.secondaryLabel },
            });
          }
          throw error;
        }
        return () =>
          Promise.all([
            logAudit({
              request,
              action: 'client_offer.deleted',
              entityType: 'client_offer',
              entityId: idResult.value,
              details: { targetLabel: idResult.value, secondaryLabel: offer.clientName ?? '' },
            }),
            logAudit({
              request,
              action: 'client_quote.candidate_promotion_rolled_back',
              entityType: 'client_quote',
              entityId: linkedQuoteId,
              details: {
                targetLabel: linkedQuoteId,
                fromValue: idResult.value,
                toValue: 'draft',
              },
            }),
          ]);
      }

      type DeleteOutcome =
        | { ok: true; clientName: string }
        | {
            ok: false;
            statusCode: 404 | 409;
            message: string;
            secondaryLabel?: string;
            fromValue?: string;
          };
      const remove = async (): Promise<DeleteOutcome> => {
        const lockedOffer = await clientOffersRepo.lockExistingById(idResult.value, tx);
        if (!lockedOffer) {
          return { ok: false, statusCode: 404, message: 'Offer not found' };
        }
        if (
          (expectedVersion && Number(expectedVersion) !== lockedOffer.updatedAt) ||
          lockedOffer.linkedQuoteId !== offer.linkedQuoteId ||
          lockedOffer.linkedQuoteCandidateId !== offer.linkedQuoteCandidateId
        )
          return { ok: false, statusCode: 409, message: 'Offer changed. Reload before deleting.' };
        if (lockedOffer.status !== 'draft') {
          return {
            ok: false,
            statusCode: 409,
            message: 'Only draft offers can be deleted',
            secondaryLabel: 'non_draft_status',
            fromValue: lockedOffer.status,
          };
        }
        if (
          effectiveQuoteStatusFromDate(lockedOffer.status, lockedOffer.expirationDate) === 'expired'
        ) {
          return {
            ok: false,
            statusCode: 409,
            message:
              'Expired offers are read-only and cannot be deleted; extend the expiration date instead',
            secondaryLabel: 'expired_read_only',
          };
        }
        if (await clientOffersRepo.findLinkedSaleId(idResult.value, tx)) {
          return {
            ok: false,
            statusCode: 409,
            message: 'Cannot delete an offer once a sale order has been created from it',
            secondaryLabel: 'sale_order_exists',
          };
        }
        await clientOffersRepo.deleteById(idResult.value, tx);
        if (legacyQuoteIdToReactivate) {
          await quoteCandidatesRepo.reactivateAll(legacyQuoteIdToReactivate, tx);
        }
        return { ok: true, clientName: lockedOffer.clientName };
      };
      const result = await remove();
      if (!result.ok) {
        return replyError(request, reply, {
          statusCode: result.statusCode,
          message: result.message,
          action:
            result.statusCode === 404
              ? 'client_offer.delete.not_found'
              : 'client_offer.delete.conflict',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: result.secondaryLabel,
            fromValue: result.fromValue,
          },
        });
      }
      return () =>
        logAudit({
          request,
          action: 'client_offer.deleted',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: {
            targetLabel: idResult.value,
            secondaryLabel: result.clientName ?? '',
          },
        });
    }),
  );

  const versionParamSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      versionId: { type: 'string' },
    },
    required: ['id', 'versionId'],
  } as const;

  const offerVersionRowSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      offerId: { type: 'string' },
      reason: { type: 'string', enum: ['update', 'restore'] },
      createdByUserId: { type: ['string', 'null'] },
      createdAt: { type: 'number' },
    },
    required: ['id', 'offerId', 'reason', 'createdAt'],
  } as const;

  const offerVersionSchema = {
    type: 'object',
    properties: { ...offerVersionRowSchema.properties, snapshot: {} },
    required: [...offerVersionRowSchema.required, 'snapshot'],
  } as const;

  fastify.get(
    '/:id/versions',
    {
      preHandler: requireAction('sales.client_offers.history'),
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('sales.client_offers.view'),
      ],
      schema: {
        tags: ['client-offers'],
        summary: 'List versions for a client offer',
        params: idParamSchema,
        response: {
          200: { type: 'array', items: offerVersionRowSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      const [exists, versions] = await Promise.all([
        clientOffersRepo.existsById(idResult.value),
        offerVersionsRepo.listForOffer(idResult.value),
      ]);
      if (!exists) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Offer not found',
          action: 'client_offer.versions_list.not_found',
          entityType: 'client_offer',
          entityId: idResult.value,
        });
      }
      return versions;
    },
  );

  fastify.get(
    '/:id/versions/:versionId',
    {
      preHandler: requireAction('sales.client_offers.history'),
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requirePermission('sales.client_offers.view'),
      ],
      schema: {
        tags: ['client-offers'],
        summary: 'Get a single client offer version',
        params: versionParamSchema,
        response: {
          200: offerVersionSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id, versionId } = request.params as { id: string; versionId: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const versionIdResult = requirePathSegment(versionId, 'versionId');
      if (!versionIdResult.ok) return badRequest(reply, versionIdResult.message);

      const version = await offerVersionsRepo.findById(idResult.value, versionIdResult.value);
      if (!version) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Version not found',
          action: 'client_offer.version_get.not_found',
          entityType: 'client_offer',
          entityId: idResult.value,
          details: { secondaryLabel: versionIdResult.value },
        });
      }
      return version;
    },
  );

  fastify.post(
    '/:id/versions/:versionId/restore',
    {
      preHandler: requireAction('sales.client_offers.restore'),
      onRequest: [requirePermission('sales.client_offers.update')],
      schema: {
        tags: ['client-offers'],
        summary: 'Restore a client offer to a prior version',
        params: versionParamSchema,
        ...salesRestoreSchema,
        response: {
          200: clientOfferSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id, versionId } = request.params as { id: string; versionId: string };
      const idResult = requirePathSegment(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      const versionIdResult = requirePathSegment(versionId, 'versionId');
      if (!versionIdResult.ok) return badRequest(reply, versionIdResult.message);

      // Lock the offer row up front, then run remaining gate reads inside the tx. The lock
      // serializes against the sale-create path (which locks this row before inserting a
      // sale with linked_offer_id), closing the TOCTOU window between the linked-sale check
      // and the restore write.
      const restore: SalesRestoreWrite = async (tx, current) => {
        if (!current) {
          return {
            ok: false,
            statusCode: 404,
            message: 'Offer not found',
            action: 'client_offer.restore.not_found',
          };
        }
        if (current.status !== 'draft') {
          return {
            ok: false,
            statusCode: 409,
            message: NON_DRAFT_READ_ONLY_ERROR,
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'non_draft_read_only',
            extraBody: { currentStatus: current.status },
          };
        }
        // Expired offers are content-read-only and exit only via a date extension (issue #779);
        // a restore would rewrite content, status AND the date in one shot, so block it like the
        // PUT does.
        if (effectiveQuoteStatusFromDate(current.status, current.expirationDate) === 'expired') {
          return {
            ok: false,
            statusCode: 409,
            message: EXPIRED_READ_ONLY_ERROR,
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'expired_read_only',
          };
        }

        const linkedSaleId = await clientOffersRepo.findLinkedSaleId(idResult.value, tx);
        if (linkedSaleId) {
          return {
            ok: false,
            statusCode: 409,
            message: 'Cannot restore an offer once a sale order has been created from it',
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'sale_order_exists',
          };
        }

        const version = await offerVersionsRepo.findById(idResult.value, versionIdResult.value, tx);
        if (!version) {
          return {
            ok: false,
            statusCode: 404,
            message: 'Version not found',
            action: 'client_offer.restore.not_found',
            secondaryLabel: versionIdResult.value,
          };
        }
        const snapshotDiscountResult = optionalLocalizedDocumentDiscount(
          version.snapshot.offer.discount,
          version.snapshot.offer.discountType,
          'discount',
        );
        if (!snapshotDiscountResult.ok) {
          return {
            ok: false,
            statusCode: 409,
            message: `Snapshot has an invalid discount: ${snapshotDiscountResult.message}`,
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'snapshot_discount_invalid',
          };
        }
        const missingSnapshotReference = await findMissingSnapshotReference(version.snapshot, tx);
        if (missingSnapshotReference) {
          return {
            ok: false,
            statusCode: 409,
            message: missingSnapshotReference,
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'snapshot_reference_missing',
          };
        }
        const snapshotExpirationDate = version.snapshot.offer.expirationDate;
        if (!snapshotExpirationDate) {
          return {
            ok: false,
            statusCode: 409,
            message: 'Snapshot expiration date is missing',
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'snapshot_expiration_missing',
          };
        }
        const snapshotDeliveryDate = version.snapshot.offer.deliveryDate ?? null;

        const snapshotItems: clientOffersRepo.NewClientOfferItem[] = version.snapshot.items.map(
          ({ id: _itemId, offerId: _offerId, ...rest }) => {
            const pricingSemanticsVersion =
              rest.pricingSemanticsVersion ?? LEGACY_PRICING_SEMANTICS_VERSION;
            return {
              ...rest,
              id: generatePrefixedId(ITEM_ID_PREFIXES.clientOfferItem),
              pricingSemanticsVersion,
              productMolPercentage: calculateClientLineMol({
                ...rest,
                pricingSemanticsVersion,
              }),
            };
          },
        );

        const restoredStatus = normalizeQuoteStatus(version.snapshot.offer.status);
        if (restoredStatus === 'accepted' || restoredStatus === 'offer')
          return {
            ok: false,
            statusCode: 409,
            message: 'Restore a draft or sent version before accepting the offer',
            action: 'client_offer.restore.conflict',
            secondaryLabel: 'acceptance_required',
          };
        if (restoredStatus !== 'draft')
          requireDocumentStatus(request, 'sales.client_offers', restoredStatus);
        await snapshotPreState(idResult.value, 'restore', request, tx);

        const offer = await clientOffersRepo.restoreSnapshotOffer(
          idResult.value,
          {
            ...(Object.hasOwn(version.snapshot.offer, 'description')
              ? { description: version.snapshot.offer.description ?? null }
              : {}),
            clientId: version.snapshot.offer.clientId,
            clientName: version.snapshot.offer.clientName,
            paymentTerms: version.snapshot.offer.paymentTerms ?? 'immediate',
            discount: version.snapshot.offer.discount,
            discountType: version.snapshot.offer.discountType,
            // Fold to the canonical set like the quote routes' restores do, so a non-canonical
            // snapshot value can never hit the CHECK constraint (issue #779).
            status: restoredStatus,
            deliveryDate: snapshotDeliveryDate,
            expirationDate: snapshotExpirationDate,
            notes: version.snapshot.offer.notes,
          },
          tx,
        );
        if (!offer) {
          return {
            ok: false,
            statusCode: 404,
            message: 'Offer not found',
            action: 'client_offer.restore.not_found',
          };
        }
        await clientOffersRepo.replaceItems(offer.id, snapshotItems, tx);
        if (offer.status === 'sent')
          await createOfferRevisionIfChanged(offer.id, request.user?.id ?? null, tx);
        return { ok: true };
      };
      const result = await restoreSalesVersion(
        request,
        'offer',
        idResult.value,
        versionIdResult.value,
        restore,
        async (tx) => {
          const current = await clientOffersRepo.findFullForSnapshot(idResult.value, tx);
          return current ? { ...current.offer, items: current.items } : null;
        },
      );

      if (!result.ok) {
        return replyError(request, reply, {
          statusCode: result.statusCode,
          message: result.message,
          action: result.action,
          entityType: 'client_offer',
          entityId: idResult.value,
          details: result.secondaryLabel
            ? { targetLabel: idResult.value, secondaryLabel: result.secondaryLabel }
            : { targetLabel: idResult.value },
          extraBody: result.extraBody,
        });
      }

      if (!result.replayed)
        await logAudit({
          request,
          action: 'client_offer.restored',
          entityType: 'client_offer',
          entityId: result.document.id,
          details: {
            targetLabel: result.document.id,
            secondaryLabel: result.document.clientName,
            toValue: versionIdResult.value,
          },
        });

      return projectOffer(result.document);
    },
  );
}
