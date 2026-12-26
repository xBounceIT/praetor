import { and, asc, desc, eq, getTableColumns, inArray, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { customerOffers } from '../db/schema/customerOffers.ts';
import { quotes } from '../db/schema/quotes.ts';
import { saleItems, sales } from '../db/schema/sales.ts';
import { supplierQuotes } from '../db/schema/supplierQuotes.ts';
import { supplierSaleItems, supplierSales } from '../db/schema/supplierSales.ts';
import { readProductCostSnapshot } from '../utils/client-line-pricing.ts';
import type { ProductCostSnapshot } from '../utils/cost-unit.ts';
import { isLockUnavailable } from '../utils/db-errors.ts';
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

export type ClientOrder = {
  version?: string;
  id: string;
  description?: string | null;
  linkedQuoteId: string | null;
  linkedQuoteRevisionCode?: string | null;
  linkedOfferId: string | null;
  linkedOfferRevisionCode?: string | null;
  clientId: string;
  clientName: string;
  paymentTerms: string | null;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ClientOrderItem = ProductCostSnapshot & {
  id: string;
  orderId: string;
  productId: string | null;
  packageGroup?: PackageGroup | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  productCost: number;
  productMolPercentage: number | null;
  supplierQuoteId: string | null;
  supplierQuoteRevisionCode?: string | null;
  supplierQuoteItemId: string | null;
  supplierQuoteSupplierName: string | null;
  supplierQuoteUnitPrice: number | null;
  supplierSaleId: string | null;
  supplierSaleItemId: string | null;
  supplierSaleSupplierName: string | null;
  unitType: UnitType;
  note: string | null;
  discount: number;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion: PricingSemanticsVersion;
};

type ClientOrderReadRow = typeof sales.$inferSelect & {
  linkedQuoteRevisionCode?: string | null;
  linkedOfferRevisionCode?: string | null;
};

const mapOrder = (row: ClientOrderReadRow): ClientOrder => ({
  ...(row.writeVersion ? { version: row.writeVersion } : {}),
  id: row.id,
  description: row.description,
  linkedQuoteId: row.linkedQuoteId,
  linkedQuoteRevisionCode: row.linkedQuoteRevisionCode ?? null,
  linkedOfferId: row.linkedOfferId,
  linkedOfferRevisionCode: row.linkedOfferRevisionCode ?? null,
  clientId: row.clientId,
  clientName: row.clientName,
  paymentTerms: row.paymentTerms,
  discount: parseDbNumber(row.discount, 0),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
  status: row.status,
  notes: row.notes,
  createdAt: row.createdAt?.getTime() ?? 0,
  updatedAt: row.updatedAt?.getTime() ?? 0,
});

// `sale_items.sale_id` is exposed as `orderId` in the domain type - public API contract.
type ClientOrderItemReadRow = typeof saleItems.$inferSelect & {
  supplierQuoteRevisionCode?: string | null;
};

const mapItem = (row: ClientOrderItemReadRow): ClientOrderItem => ({
  id: row.id,
  orderId: row.saleId,
  productId: row.productId,
  ...(row.packageGroup ? { packageGroup: row.packageGroup } : {}),
  productName: row.productName,
  quantity: parseDbNumber(row.quantity, 0),
  unitPrice: parseDbNumber(row.unitPrice, 0),
  productCost: parseDbNumber(row.productCost, 0),
  ...readProductCostSnapshot(row),
  productMolPercentage: parseNullableDbNumber(row.productMolPercentage),
  supplierQuoteId: row.supplierQuoteId,
  supplierQuoteRevisionCode: row.supplierQuoteRevisionCode ?? null,
  supplierQuoteItemId: row.supplierQuoteItemId,
  supplierQuoteSupplierName: row.supplierQuoteSupplierName,
  supplierQuoteUnitPrice: parseNullableDbNumber(row.supplierQuoteUnitPrice),
  supplierSaleId: row.supplierSaleId,
  supplierSaleItemId: row.supplierSaleItemId,
  supplierSaleSupplierName: row.supplierSaleSupplierName,
  unitType: normalizeUnitType(row.unitType),
  note: row.note,
  discount: parseDbNumber(row.discount, 0),
  durationMonths: row.durationMonths ?? 1,
  durationUnit: normalizeDurationUnit(row.durationUnit),
  pricingSemanticsVersion: normalizeHistoricalPricingSemanticsVersion(row.pricingSemanticsVersion),
});

export const listAll = async (exec: DbExecutor = db): Promise<ClientOrder[]> => {
  const rows = await exec
    .select({
      ...getTableColumns(sales),
      writeVersion: sql<string>`coalesce(write_version, instance_id, md5('sales:' || id)::uuid)`,
      linkedQuoteRevisionCode: sql<string | null>`(
        SELECT ${quotes.revisionCode}
          FROM ${quotes}
         WHERE ${quotes.id} = ${sales.linkedQuoteId}
      )`,
      linkedOfferRevisionCode: sql<string | null>`(
        SELECT ${customerOffers.revisionCode}
          FROM ${customerOffers}
         WHERE ${customerOffers.id} = ${sales.linkedOfferId}
      )`,
    })
    .from(sales)
    .orderBy(desc(sales.createdAt));
  return rows.map(mapOrder);
};

export const listAllItems = async (exec: DbExecutor = db): Promise<ClientOrderItem[]> => {
  const rows = await exec
    .select({
      ...getTableColumns(saleItems),
      supplierQuoteRevisionCode: sql<string | null>`(
        SELECT ${supplierQuotes.revisionCode}
          FROM ${supplierQuotes}
         WHERE ${supplierQuotes.id} = ${saleItems.supplierQuoteId}
      )`,
    })
    .from(saleItems)
    .orderBy(asc(saleItems.position), asc(saleItems.createdAt), asc(saleItems.id));
  return rows.map(mapItem);
};

export type ClientOrderProjectOption = Pick<
  ClientOrder,
  'id' | 'clientId' | 'clientName' | 'status' | 'createdAt' | 'updatedAt'
>;

export const listConfirmedProjectOptions = async (
  exec: DbExecutor = db,
): Promise<ClientOrderProjectOption[]> => {
  const rows = await exec
    .select({
      id: sales.id,
      clientId: sales.clientId,
      clientName: sales.clientName,
      status: sales.status,
      createdAt: sales.createdAt,
      updatedAt: sales.updatedAt,
    })
    .from(sales)
    .where(eq(sales.status, 'confirmed'))
    .orderBy(desc(sales.createdAt));

  return rows.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientName,
    status: row.status,
    createdAt: row.createdAt?.getTime() ?? 0,
    updatedAt: row.updatedAt?.getTime() ?? 0,
  }));
};

export const existsById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec.select({ id: sales.id }).from(sales).where(eq(sales.id, id));
  return rows.length > 0;
};

export const findClientIdById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec.select({ clientId: sales.clientId }).from(sales).where(eq(sales.id, id));
  return rows[0]?.clientId ?? null;
};

export type ClientOrderProjectLink = Pick<ClientOrder, 'clientId' | 'status'>;

export const findProjectLinkById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ClientOrderProjectLink | null> => {
  const rows = await exec
    .select({ clientId: sales.clientId, status: sales.status })
    .from(sales)
    .where(eq(sales.id, id))
    .for('share');
  return rows[0] ?? null;
};

export const findIdConflict = async (
  newId: string,
  currentId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, newId), ne(sales.id, currentId)));
  return rows.length > 0;
};

export type ExistingClientOrder = {
  id: string;
  description?: string | null;
  linkedQuoteId: string | null;
  linkedOfferId: string | null;
  clientId: string;
  clientName: string;
  paymentTerms: string | null;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  notes: string | null;
};

const EXISTING_CLIENT_ORDER_FIELDS = {
  id: sales.id,
  linkedQuoteId: sales.linkedQuoteId,
  linkedOfferId: sales.linkedOfferId,
  clientId: sales.clientId,
  clientName: sales.clientName,
  paymentTerms: sales.paymentTerms,
  discount: sales.discount,
  discountType: sales.discountType,
  status: sales.status,
  notes: sales.notes,
  description: sales.description,
} as const;

type ExistingClientOrderRow = Pick<
  typeof sales.$inferSelect,
  keyof typeof EXISTING_CLIENT_ORDER_FIELDS
>;

const mapExistingClientOrder = (row: ExistingClientOrderRow): ExistingClientOrder => ({
  id: row.id,
  linkedQuoteId: row.linkedQuoteId,
  linkedOfferId: row.linkedOfferId,
  clientId: row.clientId,
  clientName: row.clientName,
  paymentTerms: row.paymentTerms,
  discount: parseDbNumber(row.discount, 0),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
  status: row.status,
  notes: row.notes,
  description: row.description,
});

// Reads the minimal set of fields needed to gate updates / restores. Named `findExisting`
// (not `findForUpdate`) because it does not acquire a row lock - callers run the read,
// validate, and then issue a separate UPDATE outside any locking scope. If you need true
// SELECT ... FOR UPDATE semantics, wrap in `withDbTransaction` and add `.for('update')`.
export const findExisting = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingClientOrder | null> => {
  const rows = await exec.select(EXISTING_CLIENT_ORDER_FIELDS).from(sales).where(eq(sales.id, id));
  return rows[0] ? mapExistingClientOrder(rows[0]) : null;
};

// SELECT ... FOR UPDATE variant of `findExisting`. Must be called inside a transaction when a
// status-dependent write must serialize against another transition.
export const lockExistingById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingClientOrder | null> => {
  const rows = await exec
    .select(EXISTING_CLIENT_ORDER_FIELDS)
    .from(sales)
    .where(eq(sales.id, id))
    .for('update');
  return rows[0] ? mapExistingClientOrder(rows[0]) : null;
};

export const findStatusAndClientName = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ status: string; clientName: string } | null> => {
  const rows = await exec
    .select({ status: sales.status, clientName: sales.clientName })
    .from(sales)
    .where(eq(sales.id, id));
  return rows[0] ?? null;
};

export type OfferLink = {
  id: string;
  linkedQuoteId: string | null;
  clientId: string;
  clientName: string;
  status: string;
};

export const findOfferDetails = async (
  offerId: string,
  exec: DbExecutor = db,
): Promise<OfferLink | null> => {
  const rows = await exec
    .select({
      id: customerOffers.id,
      linkedQuoteId: customerOffers.linkedQuoteId,
      clientId: customerOffers.clientId,
      clientName: customerOffers.clientName,
      status: customerOffers.status,
    })
    .from(customerOffers)
    .where(eq(customerOffers.id, offerId));
  return rows[0] ?? null;
};

export const findExistingForOffer = async (
  offerId: string,
  excludeOrderId: string | null = null,
  exec: DbExecutor = db,
): Promise<string | null> => {
  // Drizzle's `and(...)` filters out `undefined` so the conditional clause appears only when
  // `excludeOrderId` is provided.
  const rows = await exec
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.linkedOfferId, offerId),
        excludeOrderId ? ne(sales.id, excludeOrderId) : undefined,
      ),
    )
    .limit(1);
  return rows[0]?.id ?? null;
};

export const findItemsForOrder = async (
  orderId: string,
  exec: DbExecutor = db,
): Promise<ClientOrderItem[]> => {
  const rows = await exec
    .select()
    .from(saleItems)
    .where(eq(saleItems.saleId, orderId))
    .orderBy(asc(saleItems.position), asc(saleItems.createdAt), asc(saleItems.id));
  return rows.map(mapItem);
};

export const findFullForSnapshot = async (
  orderId: string,
  exec: DbExecutor = db,
): Promise<{ order: ClientOrder; items: ClientOrderItem[] } | null> => {
  const orderRows = await exec.select().from(sales).where(eq(sales.id, orderId)).limit(1);
  if (orderRows.length === 0) return null;
  const items = await findItemsForOrder(orderId, exec);
  return { order: mapOrder(orderRows[0]), items };
};

export type NewClientOrder = {
  id: string;
  description?: string | null;
  linkedQuoteId: string | null;
  linkedOfferId: string | null;
  clientId: string;
  clientName: string;
  paymentTerms: string;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  notes: string | null;
};

export const create = async (
  input: NewClientOrder,
  exec: DbExecutor = db,
): Promise<ClientOrder> => {
  const rows = await exec
    .insert(sales)
    .values({
      id: input.id,
      description: input.description ?? null,
      linkedQuoteId: input.linkedQuoteId,
      linkedOfferId: input.linkedOfferId,
      clientId: input.clientId,
      clientName: input.clientName,
      paymentTerms: input.paymentTerms,
      discount: numericForDb(input.discount),
      discountType: input.discountType,
      status: input.status,
      notes: input.notes,
    })
    .returning();
  return mapOrder(rows[0]);
};

export type ClientOrderUpdate = {
  description?: string | null;
  linkedOfferId?: string | null;
  linkedQuoteId?: string | null;
  clientId?: string;
  clientName?: string;
  paymentTerms?: string;
  discount?: number;
  discountType?: 'percentage' | 'currency';
  status?: string;
  notes?: string | null;
};

const orderUpdateValues = (patch: ClientOrderUpdate) => {
  const set: Record<string, unknown> = {};
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.linkedOfferId !== undefined) set.linkedOfferId = patch.linkedOfferId;
  if (patch.linkedQuoteId !== undefined) set.linkedQuoteId = patch.linkedQuoteId;
  if (patch.clientId !== undefined) set.clientId = patch.clientId;
  if (patch.clientName !== undefined) set.clientName = patch.clientName;
  if (patch.paymentTerms !== undefined) set.paymentTerms = patch.paymentTerms;
  if (patch.discount !== undefined) set.discount = numericForDb(patch.discount);
  if (patch.discountType !== undefined) set.discountType = patch.discountType;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.notes !== undefined) set.notes = patch.notes;
  set.updatedAt = sql`CURRENT_TIMESTAMP`;
  return set;
};

export const update = async (
  id: string,
  patch: ClientOrderUpdate,
  exec: DbExecutor = db,
): Promise<ClientOrder | null> => {
  const rows = await exec
    .update(sales)
    .set(orderUpdateValues(patch))
    .where(eq(sales.id, id))
    .returning();
  return rows[0] ? mapOrder(rows[0]) : null;
};

// Separate from update() so generic patches can't mutate the PK (issue #621). Relies on
// ON UPDATE CASCADE on every incoming FK; see server/test/db/renamablePkFkCascade.test.ts.
export const rename = async (
  currentId: string,
  newId: string,
  exec: DbExecutor = db,
): Promise<ClientOrder | null> => {
  const rows = await exec
    .update(sales)
    .set({ id: newId, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(sales.id, currentId))
    .returning();
  return rows[0] ? mapOrder(rows[0]) : null;
};

// `linkedQuoteId` / `linkedOfferId` are optional: snapshots predating this change don't carry
// them, in which case we preserve whatever is currently on the row (no-op on those columns).
export type ClientOrderRestoreFields = Pick<
  ClientOrder,
  'clientId' | 'clientName' | 'paymentTerms' | 'discount' | 'discountType' | 'status' | 'notes'
> & {
  description?: string | null;
  linkedQuoteId?: string | null;
  linkedOfferId?: string | null;
};

export const restoreSnapshotOrder = async (
  id: string,
  snapshot: ClientOrderRestoreFields,
  exec: DbExecutor = db,
): Promise<ClientOrder | null> => {
  const baseFields = {
    clientId: snapshot.clientId,
    clientName: snapshot.clientName,
    paymentTerms: snapshot.paymentTerms ?? 'immediate',
    discount: numericForDb(snapshot.discount),
    discountType: snapshot.discountType,
    status: snapshot.status,
    notes: snapshot.notes,
    updatedAt: sql`CURRENT_TIMESTAMP`,
  };
  const description = Object.hasOwn(snapshot, 'description')
    ? { description: snapshot.description ?? null }
    : {};
  // Only overwrite linkedQuoteId/linkedOfferId when the snapshot explicitly carries them
  // (legacy snapshots stored these as undefined; overwriting with `null` would wipe a link
  // that is still valid on the live row).
  const linkedFields: { linkedQuoteId?: string | null; linkedOfferId?: string | null } = {};
  if (Object.hasOwn(snapshot, 'linkedQuoteId')) {
    linkedFields.linkedQuoteId = snapshot.linkedQuoteId ?? null;
  }
  if (Object.hasOwn(snapshot, 'linkedOfferId')) {
    linkedFields.linkedOfferId = snapshot.linkedOfferId ?? null;
  }
  const rows = await exec
    .update(sales)
    .set({ ...baseFields, ...description, ...linkedFields })
    .where(eq(sales.id, id))
    .returning();
  return rows[0] ? mapOrder(rows[0]) : null;
};

// `productId` is nullable: a line sourced from a supplier-quote item carries
// `supplierQuoteItemId` instead of a catalog product (issue #783), matching `sale_items`'
// nullable `product_id`. Callers must still pass a real product id (never '') for product lines,
// since the FK to `products(id)` rejects an unknown id.
export type NewClientOrderItem = ProductCostSnapshot & {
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
  supplierSaleId: string | null;
  supplierSaleItemId: string | null;
  supplierSaleSupplierName: string | null;
  unitType: UnitType;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

// Serialize customer line writes with supplier order rename, replacement and deletion.
// Take the parent locks in a consistent order before removing existing customer lines.
async function lockSupplierOrders(items: NewClientOrderItem[], tx: DbExecutor, replacing?: string) {
  const ids = [...new Set(items.flatMap((i) => (i.supplierSaleId ? [i.supplierSaleId] : [])))];
  const lines = [
    ...new Set(items.flatMap((i) => (i.supplierSaleItemId ? [i.supplierSaleItemId] : []))),
  ];
  if (!ids.length && !lines.length) return;
  const conflict = () =>
    Object.assign(new Error('Supplier order references have changed'), { statusCode: 409 });
  const parents = await tx
    .select({ id: supplierSales.id })
    .from(supplierSales)
    .where(inArray(supplierSales.id, ids))
    .orderBy(asc(supplierSales.id))
    // The customer header may already be locked. A concurrent supplier rename
    // triggers a customer version update, so waiting here could deadlock.
    .for('share', { noWait: true })
    .catch((error) => {
      if (isLockUnavailable(error)) throw conflict();
      throw error;
    });
  const present = new Set(parents.map((row) => row.id));
  const rows = await tx
    .select({ id: supplierSaleItems.id, order: supplierSaleItems.saleId })
    .from(supplierSaleItems)
    .where(inArray(supplierSaleItems.id, lines));
  const owners = new Map(rows.map((r) => [r.id, r.order]));
  const invalid = items.filter(
    (i) =>
      (i.supplierSaleId && !present.has(i.supplierSaleId)) ||
      (i.supplierSaleItemId &&
        (!i.supplierSaleId || owners.get(i.supplierSaleItemId) !== i.supplierSaleId)),
  );
  if (!invalid.length) return;
  if (!replacing) throw conflict();
  // Historical item replacement could leave a dangling link. Preserve only existing
  // occurrences on this document. Never guess a replacement by product or position.
  const old = await tx
    .select({
      supplierSaleId: saleItems.supplierSaleId,
      supplierSaleItemId: saleItems.supplierSaleItemId,
    })
    .from(saleItems)
    .where(eq(saleItems.saleId, replacing))
    .for('update');
  const pair = (row: (typeof old)[number]) =>
    JSON.stringify([row.supplierSaleId, row.supplierSaleItemId]);
  const counts = new Map<string, number>();
  for (const row of old) counts.set(pair(row), (counts.get(pair(row)) ?? 0) + 1);
  for (const row of invalid) {
    const key = pair(row),
      count = counts.get(key) ?? 0;
    if (!count) throw conflict();
    counts.set(key, count - 1);
  }
}
export const insertItems = async (
  orderId: string,
  items: NewClientOrderItem[],
  exec: DbExecutor = db,
): Promise<ClientOrderItem[]> =>
  runAtomically(exec, async (tx) => {
    if (items.length === 0) return [];
    await lockClientDocumentSupplierReferences(items, tx);
    await lockSupplierOrders(items, tx);
    return persistItems(orderId, items, tx);
  });

async function persistItems(orderId: string, items: NewClientOrderItem[], tx: DbExecutor) {
  if (!items.length) return [];
  const rows = await tx
    .insert(saleItems)
    .values(
      items.map((item, position) => ({
        position,
        id: item.id,
        saleId: orderId,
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
        supplierSaleId: item.supplierSaleId,
        supplierSaleItemId: item.supplierSaleItemId,
        supplierSaleSupplierName: item.supplierSaleSupplierName,
        unitType: item.unitType,
        durationMonths: item.durationMonths ?? 1,
        durationUnit: item.durationUnit ?? 'months',
        pricingSemanticsVersion: normalizePricingSemanticsVersion(item.pricingSemanticsVersion),
      })),
    )
    .returning();
  return rows.sort((a, b) => a.position - b.position).map(mapItem);
}

export const replaceItems = async (
  orderId: string,
  items: NewClientOrderItem[],
  exec: DbExecutor = db,
): Promise<ClientOrderItem[]> =>
  runAtomically(exec, async (tx) => {
    await lockClientDocumentSupplierReferences(items, tx);
    await lockSupplierOrders(items, tx, orderId);
    const storedItems = await tx
      .delete(saleItems)
      .where(eq(saleItems.saleId, orderId))
      .returning({ id: saleItems.id, pricingSemanticsVersion: saleItems.pricingSemanticsVersion });
    const versionedItems = preservePricingSemanticsVersions(items, storedItems);
    return persistItems(orderId, versionedItems, tx);
  });

export const deleteDraftById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ clientName: string } | null> => {
  const rows = await exec
    .delete(sales)
    .where(and(eq(sales.id, id), eq(sales.status, 'draft')))
    .returning({ clientName: sales.clientName });
  return rows[0] ?? null;
};

export type NewSupplierOrderForAutoCreate = {
  id: string;
  linkedQuoteId: string;
  supplierId: string;
  supplierName: string;
  paymentTerms: string;
  notes: string | null;
};

export const createSupplierOrder = async (
  input: NewSupplierOrderForAutoCreate,
  exec: DbExecutor,
): Promise<void> => {
  await exec.insert(supplierSales).values({
    id: input.id,
    linkedQuoteId: input.linkedQuoteId,
    supplierId: input.supplierId,
    supplierName: input.supplierName,
    paymentTerms: input.paymentTerms,
    status: 'draft',
    notes: input.notes,
  });
};

export type NewSupplierOrderItemForAutoCreate = {
  id: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitType: UnitType;
  unitPrice: number;
  discount: number;
  note: string | null;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

export const bulkInsertSupplierOrderItems = async (
  supplierOrderId: string,
  items: NewSupplierOrderItemForAutoCreate[],
  exec: DbExecutor,
): Promise<void> => {
  if (items.length === 0) return;
  await exec.insert(supplierSaleItems).values(
    items.map((item) => ({
      id: item.id,
      saleId: supplierOrderId,
      productId: item.productId,
      productName: item.productName,
      quantity: numericForDb(item.quantity),
      unitType: item.unitType,
      unitPrice: numericForDb(item.unitPrice),
      discount: numericForDb(item.discount),
      // This is a current-server writer, so it must not inherit the legacy-safe DB default that
      // exists only for old binaries during the rolling-deployment compatibility window.
      legacyDiscountRounding: false,
      note: item.note,
      // Carry the duration from the originating supplier quote (issue #776) so the auto-created
      // order's total matches the quote instead of collapsing to a single month.
      durationMonths: item.durationMonths,
      durationUnit: item.durationUnit,
      pricingSemanticsVersion: normalizePricingSemanticsVersion(item.pricingSemanticsVersion),
    })),
  );
};

export const linkSaleItemsToSupplierOrder = async (
  args: {
    orderId: string;
    supplierQuoteId: string;
    supplierOrderId: string;
    supplierName: string;
  },
  exec: DbExecutor,
): Promise<void> => {
  await exec
    .update(saleItems)
    .set({
      supplierSaleId: args.supplierOrderId,
      supplierSaleSupplierName: args.supplierName,
    })
    .where(
      and(eq(saleItems.saleId, args.orderId), eq(saleItems.supplierQuoteId, args.supplierQuoteId)),
    );
};

export const mapSaleItemsToSupplierItems = async (
  args: {
    orderId: string;
    supplierQuoteId: string;
    mappings: Array<{ quoteItemId: string; saleItemId: string }>;
  },
  exec: DbExecutor,
): Promise<void> => {
  if (args.mappings.length === 0) return;
  const valuesTuples = args.mappings.map((m) => sql`(${m.quoteItemId}, ${m.saleItemId})`);
  await exec.execute(
    sql`UPDATE sale_items si
        SET supplier_sale_item_id = v.sale_item_id
      FROM (VALUES ${sql.join(valuesTuples, sql`, `)}) v(quote_item_id, sale_item_id)
      WHERE si.sale_id = ${args.orderId}
        AND si.supplier_quote_id = ${args.supplierQuoteId}
        AND si.supplier_quote_item_id = v.quote_item_id`,
  );
};

export const linkSaleItemsToSupplierOrderAndItems = async (
  args: {
    orderId: string;
    supplierQuoteId: string;
    supplierOrderId: string;
    supplierName: string;
    mappings: Array<{ quoteItemId: string; saleItemId: string }>;
  },
  exec: DbExecutor,
): Promise<void> => {
  if (args.mappings.length === 0) {
    await linkSaleItemsToSupplierOrder(args, exec);
    return;
  }

  const valuesTuples = args.mappings.map((m) => sql`(${m.quoteItemId}, ${m.saleItemId})`);
  await exec.execute(
    sql`UPDATE sale_items si
        SET supplier_sale_id = ${args.supplierOrderId},
            supplier_sale_supplier_name = ${args.supplierName},
            supplier_sale_item_id = COALESCE((
              SELECT v.sale_item_id
              FROM (VALUES ${sql.join(valuesTuples, sql`, `)}) v(quote_item_id, sale_item_id)
              WHERE v.quote_item_id = si.supplier_quote_item_id
            ), si.supplier_sale_item_id)
      WHERE si.sale_id = ${args.orderId}
        AND si.supplier_quote_id = ${args.supplierQuoteId}`,
  );
};
