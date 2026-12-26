import { and, asc, desc, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { customerOfferItems } from '../db/schema/customerOfferItems.ts';
import { customerOffers } from '../db/schema/customerOffers.ts';
import { sales } from '../db/schema/sales.ts';
import { readProductCostSnapshot } from '../utils/client-line-pricing.ts';
import type { ProductCostSnapshot } from '../utils/cost-unit.ts';
import { normalizeNullableDateOnly } from '../utils/date.ts';
import { type DurationUnit, normalizeDurationUnit } from '../utils/duration-unit.ts';
import type { PackageGroup } from '../utils/packageGroup.ts';
import { numericForDb, parseDbNumber, parseNullableDbNumber } from '../utils/parse.ts';
import {
  normalizeHistoricalPricingSemanticsVersion,
  normalizePricingSemanticsVersion,
  type PricingSemanticsVersion,
  preservePricingSemanticsVersions,
} from '../utils/pricing-semantics.ts';
import { normalizeUnitType, type UnitType } from '../utils/unit-type.ts';
import { lockClientDocumentSupplierReferences } from './supplierQuotesRepo.ts';

export type ClientOffer = {
  id: string;
  revisionNumber: number;
  revisionCode: string | null;
  description?: string | null;
  linkedQuoteId: string;
  linkedQuoteRevisionCode: string | null;
  linkedQuoteCandidateId?: string | null;
  clientId: string;
  clientName: string;
  paymentTerms: string | null;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  deliveryDate: string | null;
  expirationDate: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ClientOfferItem = ProductCostSnapshot & {
  id: string;
  offerId: string;
  productId: string | null;
  packageGroup?: PackageGroup | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  productCost: number;
  productMolPercentage: number | null;
  supplierQuoteId: string | null;
  supplierQuoteItemId: string | null;
  supplierQuoteSupplierName: string | null;
  supplierQuoteUnitPrice: number | null;
  unitType: UnitType;
  note: string | null;
  discount: number;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion: PricingSemanticsVersion;
};

type ClientOfferRow = typeof customerOffers.$inferSelect & {
  linkedQuoteRevisionCode?: string | null;
};

const OFFER_READ_PROJECTION = {
  ...getTableColumns(customerOffers),
  linkedQuoteRevisionCode: sql<string | null>`(
    SELECT q.revision_code FROM quotes q WHERE q.id = ${customerOffers.linkedQuoteId} LIMIT 1
  )`,
} as const;

const mapOffer = (row: ClientOfferRow): ClientOffer => ({
  id: row.id,
  revisionNumber: row.revisionNumber,
  revisionCode: row.revisionCode,
  description: row.description,
  linkedQuoteId: row.linkedQuoteId,
  linkedQuoteRevisionCode: row.linkedQuoteRevisionCode ?? null,
  linkedQuoteCandidateId: row.linkedQuoteCandidateId,
  clientId: row.clientId,
  clientName: row.clientName,
  paymentTerms: row.paymentTerms,
  discount: parseDbNumber(row.discount, 0),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
  status: row.status,
  deliveryDate: normalizeNullableDateOnly(row.deliveryDate, 'offer.deliveryDate'),
  expirationDate: normalizeNullableDateOnly(row.expirationDate, 'offer.expirationDate'),
  notes: row.notes,
  createdAt: row.createdAt?.getTime() ?? 0,
  updatedAt: row.updatedAt?.getTime() ?? 0,
});

const mapItem = (row: typeof customerOfferItems.$inferSelect): ClientOfferItem => ({
  id: row.id,
  offerId: row.offerId,
  productId: row.productId,
  ...(row.packageGroup ? { packageGroup: row.packageGroup } : {}),
  productName: row.productName,
  quantity: parseDbNumber(row.quantity, 0),
  unitPrice: parseDbNumber(row.unitPrice, 0),
  productCost: parseDbNumber(row.productCost, 0),
  ...readProductCostSnapshot(row),
  productMolPercentage: parseNullableDbNumber(row.productMolPercentage),
  supplierQuoteId: row.supplierQuoteId,
  supplierQuoteItemId: row.supplierQuoteItemId,
  supplierQuoteSupplierName: row.supplierQuoteSupplierName,
  supplierQuoteUnitPrice: parseNullableDbNumber(row.supplierQuoteUnitPrice),
  unitType: normalizeUnitType(row.unitType),
  note: row.note,
  discount: parseDbNumber(row.discount, 0),
  durationMonths: row.durationMonths ?? 1,
  durationUnit: normalizeDurationUnit(row.durationUnit),
  pricingSemanticsVersion: normalizeHistoricalPricingSemanticsVersion(row.pricingSemanticsVersion),
});

export const listAll = async (exec: DbExecutor = db) => {
  const rows = await exec
    .select({ ...OFFER_READ_PROJECTION, linkedOrderId: sales.id })
    .from(customerOffers)
    .leftJoin(sales, eq(sales.linkedOfferId, customerOffers.id))
    .orderBy(desc(customerOffers.createdAt));
  return rows.map((row) => ({ ...mapOffer(row), linkedOrderId: row.linkedOrderId }));
};

export const listAllItems = async (exec: DbExecutor = db): Promise<ClientOfferItem[]> => {
  const rows = await exec
    .select()
    .from(customerOfferItems)
    .orderBy(
      asc(customerOfferItems.position),
      asc(customerOfferItems.createdAt),
      asc(customerOfferItems.id),
    );
  return rows.map(mapItem);
};

export const existsById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec
    .select({ id: customerOffers.id })
    .from(customerOffers)
    .where(eq(customerOffers.id, id));
  return rows.length > 0;
};

export const findIdConflict = async (
  newId: string,
  currentId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: customerOffers.id })
    .from(customerOffers)
    .where(and(eq(customerOffers.id, newId), ne(customerOffers.id, currentId)));
  return rows.length > 0;
};

export type ExistingOffer = {
  updatedAt: number;
  id: string;
  linkedQuoteId: string | null;
  linkedQuoteCandidateId: string | null;
  clientId: string;
  clientName: string;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  deliveryDate: string | null;
  // Needed by the #779 expired guards: the derived `expired` status comes from this date.
  expirationDate: string;
};

type ExistingOfferRow = Omit<ExistingOffer, 'discount' | 'discountType' | 'updatedAt'> & {
  updatedAt: Date | null;
  discount: string;
  discountType: string;
};

const mapExistingOffer = (row: ExistingOfferRow): ExistingOffer => ({
  ...row,
  updatedAt: row.updatedAt?.getTime() ?? 0,
  discount: Number(row.discount),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
});

const existingOfferFields = {
  id: customerOffers.id,
  updatedAt: customerOffers.updatedAt,
  linkedQuoteId: customerOffers.linkedQuoteId,
  linkedQuoteCandidateId: customerOffers.linkedQuoteCandidateId,
  clientId: customerOffers.clientId,
  clientName: customerOffers.clientName,
  discount: customerOffers.discount,
  discountType: customerOffers.discountType,
  status: customerOffers.status,
  deliveryDate: customerOffers.deliveryDate,
  expirationDate: customerOffers.expirationDate,
};

// Reads the minimal set of fields needed to gate updates / restores. Does not acquire a row
// lock - safe for non-mutating reads, but TOCTOU-prone when a write decision depends on it.
// For SELECT ... FOR UPDATE semantics call `lockExistingById` inside `withDbTransaction`.
export const findExisting = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingOffer | null> => {
  const rows = await exec
    .select(existingOfferFields)
    .from(customerOffers)
    .where(eq(customerOffers.id, id));
  return rows[0] ? mapExistingOffer(rows[0]) : null;
};

// SELECT ... FOR UPDATE variant of `findExisting`. Must be called inside a transaction.
export const lockExistingById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingOffer | null> => {
  const rows = await exec
    .select(existingOfferFields)
    .from(customerOffers)
    .where(eq(customerOffers.id, id))
    .for('update');
  return rows[0] ? mapExistingOffer(rows[0]) : null;
};

export const findStatusAndClientName = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ status: string; clientName: string; expirationDate: string | null } | null> => {
  const rows = await exec
    .select({
      status: customerOffers.status,
      clientName: customerOffers.clientName,
      // The DELETE guard derives the effective status (#812 round 25): an effectively-expired
      // offer is read-only and must not be deletable through the API either.
      expirationDate: customerOffers.expirationDate,
    })
    .from(customerOffers)
    .where(eq(customerOffers.id, id));
  if (!rows[0]) return null;
  return {
    status: rows[0].status,
    clientName: rows[0].clientName,
    expirationDate: normalizeNullableDateOnly(rows[0].expirationDate, 'offer.expirationDate'),
  };
};

export const findClientIdById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ clientId: customerOffers.clientId })
    .from(customerOffers)
    .where(eq(customerOffers.id, id))
    .for('share');
  return rows[0]?.clientId ?? null;
};

export const findExistingForQuote = async (
  quoteId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: customerOffers.id })
    .from(customerOffers)
    .where(eq(customerOffers.linkedQuoteId, quoteId))
    .limit(1);
  return rows[0]?.id ?? null;
};

export const findLinkedSaleId = async (
  offerId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.linkedOfferId, offerId))
    .limit(1);
  return rows[0]?.id ?? null;
};

export const findItemsForOffer = async (
  offerId: string,
  exec: DbExecutor = db,
): Promise<ClientOfferItem[]> => {
  const rows = await exec
    .select()
    .from(customerOfferItems)
    .where(eq(customerOfferItems.offerId, offerId))
    .orderBy(
      asc(customerOfferItems.position),
      asc(customerOfferItems.createdAt),
      asc(customerOfferItems.id),
    );
  return rows.map(mapItem);
};

export const findFullForSnapshot = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ offer: ClientOffer; items: ClientOfferItem[] } | null> => {
  const offerRows = await exec
    .select(OFFER_READ_PROJECTION)
    .from(customerOffers)
    .where(eq(customerOffers.id, id))
    .limit(1);
  if (offerRows.length === 0) return null;
  const items = await findItemsForOffer(id, exec);
  return { offer: mapOffer(offerRows[0]), items };
};

export type NewClientOffer = {
  id: string;
  description?: string | null;
  linkedQuoteId: string;
  linkedQuoteCandidateId?: string | null;
  clientId: string;
  clientName: string;
  paymentTerms: string;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  deliveryDate?: string | null;
  expirationDate: string;
  notes: string | null;
};

export const create = async (
  input: NewClientOffer,
  exec: DbExecutor = db,
): Promise<ClientOffer> => {
  const [row] = await exec
    .insert(customerOffers)
    .values({
      id: input.id,
      description: input.description ?? null,
      linkedQuoteId: input.linkedQuoteId,
      linkedQuoteCandidateId: input.linkedQuoteCandidateId ?? null,
      clientId: input.clientId,
      clientName: input.clientName,
      paymentTerms: input.paymentTerms,
      discount: numericForDb(input.discount),
      discountType: input.discountType,
      status: input.status,
      deliveryDate: input.deliveryDate ?? null,
      expirationDate: input.expirationDate,
      notes: input.notes,
    })
    .returning();
  return mapOffer(row);
};

export type ClientOfferUpdate = {
  description?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  paymentTerms?: string | null;
  discount?: number | null;
  discountType?: 'percentage' | 'currency' | null;
  status?: string | null;
  deliveryDate?: string | null;
  expirationDate?: string | null;
  notes?: string | null;
};

export type ClientOfferRestoreFields = Pick<
  ClientOffer,
  'clientId' | 'clientName' | 'discount' | 'discountType' | 'status' | 'notes'
> & {
  description?: string | null;
  paymentTerms: string;
  deliveryDate: string | null;
  expirationDate: string;
};

// The API exposes epoch milliseconds. Advance even on same-ms writes or after waiting on a lock.
const nextUpdatedAt = sql`GREATEST(CURRENT_TIMESTAMP, ${customerOffers.updatedAt} + interval '1 millisecond')`;

export const restoreSnapshotOffer = async (
  id: string,
  snapshot: ClientOfferRestoreFields,
  exec: DbExecutor = db,
): Promise<ClientOffer | null> => {
  const description = Object.hasOwn(snapshot, 'description')
    ? { description: snapshot.description ?? null }
    : {};
  const [row] = await exec
    .update(customerOffers)
    .set({
      ...description,
      clientId: snapshot.clientId,
      clientName: snapshot.clientName,
      paymentTerms: snapshot.paymentTerms,
      discount: numericForDb(snapshot.discount),
      discountType: snapshot.discountType,
      status: snapshot.status,
      deliveryDate: snapshot.deliveryDate,
      expirationDate: snapshot.expirationDate,
      notes: snapshot.notes,
      updatedAt: nextUpdatedAt,
    })
    .where(eq(customerOffers.id, id))
    .returning();
  return row ? mapOffer(row) : null;
};

export const update = async (
  id: string,
  patch: ClientOfferUpdate,
  exec: DbExecutor = db,
): Promise<ClientOffer | null> => {
  const [row] = await exec
    .update(customerOffers)
    .set({
      description:
        patch.description === undefined ? sql`${customerOffers.description}` : patch.description,
      clientId: sql`COALESCE(${patch.clientId ?? null}, ${customerOffers.clientId})`,
      clientName: sql`COALESCE(${patch.clientName ?? null}, ${customerOffers.clientName})`,
      paymentTerms: sql`COALESCE(${patch.paymentTerms ?? null}, ${customerOffers.paymentTerms})`,
      discount: sql`COALESCE(${numericForDb(patch.discount) ?? null}::numeric, ${customerOffers.discount})`,
      discountType: sql`COALESCE(${patch.discountType ?? null}, ${customerOffers.discountType})`,
      status: sql`COALESCE(${patch.status ?? null}, ${customerOffers.status})`,
      // Direct write (not COALESCE) so an explicit null clears the date; `undefined` keeps it.
      deliveryDate:
        patch.deliveryDate === undefined ? sql`${customerOffers.deliveryDate}` : patch.deliveryDate,
      expirationDate: sql`COALESCE(${patch.expirationDate ?? null}::date, ${customerOffers.expirationDate})`,
      notes: sql`COALESCE(${patch.notes ?? null}, ${customerOffers.notes})`,
      updatedAt: nextUpdatedAt,
    })
    .where(eq(customerOffers.id, id))
    .returning();
  return row ? mapOffer(row) : null;
};

// Separate from update() so generic patches can't mutate the PK (issue #621). Relies on
// ON UPDATE CASCADE on every incoming FK; see server/test/db/renamablePkFkCascade.test.ts.
export const rename = async (
  currentId: string,
  newId: string,
  exec: DbExecutor = db,
): Promise<ClientOffer | null> => {
  const [row] = await exec
    .update(customerOffers)
    .set({ id: newId, updatedAt: nextUpdatedAt })
    .where(eq(customerOffers.id, currentId))
    .returning();
  return row ? mapOffer(row) : null;
};

export type NewClientOfferItem = ProductCostSnapshot & {
  id: string;
  productId: string | null;
  packageGroup?: PackageGroup | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  productCost: number;
  productMolPercentage: number | null;
  discount: number;
  note: string | null;
  supplierQuoteId: string | null;
  supplierQuoteItemId: string | null;
  supplierQuoteSupplierName: string | null;
  supplierQuoteUnitPrice: number | null;
  unitType: UnitType;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

export const insertItems = async (
  offerId: string,
  items: NewClientOfferItem[],
  exec: DbExecutor = db,
): Promise<ClientOfferItem[]> =>
  runAtomically(exec, async (tx) => {
    if (items.length === 0) return [];
    await lockClientDocumentSupplierReferences(items, tx);
    const rows = await tx
      .insert(customerOfferItems)
      .values(
        items.map((item, position) => ({
          position,
          id: item.id,
          offerId,
          productId: item.productId,
          packageGroup: item.packageGroup,
          productName: item.productName,
          quantity: numericForDb(item.quantity),
          unitPrice: numericForDb(item.unitPrice),
          productCost: numericForDb(item.productCost),
          productCostUnit: item.productCostUnit,
          unitCostOverride: numericForDb(item.unitCostOverride),
          saleBasis: item.saleBasis,
          productMolPercentage: numericForDb(item.productMolPercentage),
          discount: numericForDb(item.discount),
          note: item.note,
          supplierQuoteId: item.supplierQuoteId,
          supplierQuoteItemId: item.supplierQuoteItemId,
          supplierQuoteSupplierName: item.supplierQuoteSupplierName,
          supplierQuoteUnitPrice: numericForDb(item.supplierQuoteUnitPrice),
          unitType: item.unitType,
          durationMonths: item.durationMonths ?? 1,
          durationUnit: item.durationUnit ?? 'months',
          pricingSemanticsVersion: normalizePricingSemanticsVersion(item.pricingSemanticsVersion),
        })),
      )
      .returning();
    return rows.sort((a, b) => a.position - b.position).map(mapItem);
  });

export const replaceItems = async (
  offerId: string,
  items: NewClientOfferItem[],
  exec: DbExecutor = db,
): Promise<ClientOfferItem[]> =>
  runAtomically(exec, async (tx) => {
    const storedItems = await tx
      .delete(customerOfferItems)
      .where(eq(customerOfferItems.offerId, offerId))
      .returning({
        id: customerOfferItems.id,
        pricingSemanticsVersion: customerOfferItems.pricingSemanticsVersion,
      });
    const versionedItems = preservePricingSemanticsVersions(items, storedItems);
    return insertItems(offerId, versionedItems, tx);
  });

export const deleteById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const result = await exec.delete(customerOffers).where(eq(customerOffers.id, id));
  return (result.rowCount ?? 0) > 0;
};
