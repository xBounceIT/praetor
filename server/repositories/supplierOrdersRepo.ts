import { and, asc, desc, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { saleItems } from '../db/schema/sales.ts';
import { supplierInvoices } from '../db/schema/supplierInvoices.ts';
import { supplierQuotes } from '../db/schema/supplierQuotes.ts';
import { supplierSaleItems, supplierSales } from '../db/schema/supplierSales.ts';
import { type DurationUnit, normalizeDurationUnit } from '../utils/duration-unit.ts';
import {
  roundCurrency,
  getDiscountedLineTotal,
  getCustomerDocumentAmounts,
  sumAmounts,
} from '../utils/invoice-math.ts';
import { numericForDb, parseDbNumber } from '../utils/parse.ts';
import {
  normalizeHistoricalPricingSemanticsVersion,
  normalizePricingSemanticsVersion,
  type PricingSemanticsVersion,
  preservePricingSemanticsVersions,
} from '../utils/pricing-semantics.ts';
import { normalizeUnitType, type UnitType } from '../utils/unit-type.ts';

export type SupplierOrder = {
  id: string;
  linkedQuoteId: string | null;
  linkedQuoteRevisionCode?: string | null;
  supplierId: string;
  supplierName: string;
  paymentTerms: string | null;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
};

export type SupplierOrderItem = {
  id: string;
  orderId: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitType: UnitType;
  unitPrice: number;
  discount: number;
  legacyDiscountRounding: boolean;
  note: string | null;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion: PricingSemanticsVersion;
};

type SupplierOrderReadRow = typeof supplierSales.$inferSelect & {
  linkedQuoteRevisionCode?: string | null;
};

const mapOrder = (row: SupplierOrderReadRow): SupplierOrder => ({
  id: row.id,
  linkedQuoteId: row.linkedQuoteId,
  linkedQuoteRevisionCode: row.linkedQuoteRevisionCode ?? null,
  supplierId: row.supplierId,
  supplierName: row.supplierName,
  paymentTerms: row.paymentTerms,
  discount: parseDbNumber(row.discount, 0),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
  status: row.status,
  notes: row.notes,
  createdAt: row.createdAt?.getTime() ?? 0,
  updatedAt: row.updatedAt?.getTime() ?? 0,
});

const pricingColumns = {
  quantity: supplierSaleItems.quantity,
  unitPrice: supplierSaleItems.unitPrice,
  discount: supplierSaleItems.discount,
  legacyDiscountRounding: supplierSaleItems.legacyDiscountRounding,
  durationMonths: supplierSaleItems.durationMonths,
  durationUnit: supplierSaleItems.durationUnit,
  pricingSemanticsVersion: supplierSaleItems.pricingSemanticsVersion,
};

const mapPricing = (
  row: Pick<typeof supplierSaleItems.$inferSelect, keyof typeof pricingColumns>,
) => ({
  quantity: parseDbNumber(row.quantity, 0),
  unitPrice: parseDbNumber(row.unitPrice, 0),
  discount: parseDbNumber(row.discount, 0),
  legacyDiscountRounding: row.legacyDiscountRounding,
  durationMonths: row.durationMonths ?? 1,
  durationUnit: normalizeDurationUnit(row.durationUnit),
  pricingSemanticsVersion: normalizeHistoricalPricingSemanticsVersion(row.pricingSemanticsVersion),
});

const mapItem = (row: typeof supplierSaleItems.$inferSelect): SupplierOrderItem => ({
  id: row.id,
  orderId: row.saleId,
  productId: row.productId,
  productName: row.productName,
  unitType: normalizeUnitType(row.unitType),
  note: row.note,
  ...mapPricing(row),
});

export const listSentTotals = async (exec: DbExecutor = db) => {
  const rows = await exec
    .select({
      orderId: supplierSales.id,
      supplierId: supplierSales.supplierId,
      orderDiscount: supplierSales.discount,
      discountType: supplierSales.discountType,
      ...pricingColumns,
    })
    .from(supplierSales)
    .innerJoin(supplierSaleItems, eq(supplierSaleItems.saleId, supplierSales.id))
    .where(eq(supplierSales.status, 'sent'))
    .orderBy(
      desc(supplierSales.createdAt),
      supplierSales.id,
      supplierSaleItems.createdAt,
      supplierSaleItems.id,
    );

  // Keep fractional cents through both discounts, just as in the directory.
  const totals = new Map<string, number>();
  let start = 0;
  for (const [index, order] of rows.entries()) {
    if (rows[index + 1]?.orderId === order.orderId) continue;
    const subtotal = sumAmounts(rows.slice(start, index + 1), (row) =>
      getDiscountedLineTotal(mapPricing(row)),
    );
    const { total } = getCustomerDocumentAmounts(
      subtotal,
      parseDbNumber(order.orderDiscount, 0),
      order.discountType,
    );
    totals.set(order.supplierId, (totals.get(order.supplierId) ?? 0) + total);
    start = index + 1;
  }
  return Array.from(totals, ([supplierId, total]) => ({ supplierId, total: roundCurrency(total) }));
};

export const listAll = async (exec: DbExecutor = db): Promise<SupplierOrder[]> => {
  const rows = await exec
    .select({
      ...getTableColumns(supplierSales),
      linkedQuoteRevisionCode: sql<string | null>`(
        SELECT ${supplierQuotes.revisionCode}
          FROM ${supplierQuotes}
         WHERE ${supplierQuotes.id} = ${supplierSales.linkedQuoteId}
      )`,
    })
    .from(supplierSales)
    .orderBy(desc(supplierSales.createdAt));
  return rows.map(mapOrder);
};

export const listAllItems = async (exec: DbExecutor = db): Promise<SupplierOrderItem[]> => {
  const rows = await exec
    .select()
    .from(supplierSaleItems)
    .orderBy(asc(supplierSaleItems.createdAt), asc(supplierSaleItems.id));
  return rows.map(mapItem);
};

export const findById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<SupplierOrder | null> => {
  const rows = await exec.select().from(supplierSales).where(eq(supplierSales.id, id));
  return rows[0] ? mapOrder(rows[0]) : null;
};

export const existsById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const rows = await exec
    .select({ id: supplierSales.id })
    .from(supplierSales)
    .where(eq(supplierSales.id, id))
    .limit(1);
  return rows.length > 0;
};

export const findFullForSnapshot = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ order: SupplierOrder; items: SupplierOrderItem[] } | null> => {
  const orderRows = await exec
    .select()
    .from(supplierSales)
    .where(eq(supplierSales.id, id))
    .limit(1);
  if (orderRows.length === 0) return null;
  const items = await findItemsForOrder(id, exec);
  return { order: mapOrder(orderRows[0]), items };
};

export const findFullByIds = async (ids: string[], exec: DbExecutor = db) => {
  const orders = await exec
    .select()
    .from(supplierSales)
    .where(sql`${supplierSales.id} = ANY(${sql.param(ids)}::text[])`);
  const items = await exec
    .select()
    .from(supplierSaleItems)
    .where(sql`${supplierSaleItems.saleId} = ANY(${sql.param(ids)}::text[])`)
    .orderBy(asc(supplierSaleItems.createdAt), asc(supplierSaleItems.id));

  const byId = new Map<string, { order: SupplierOrder; items: SupplierOrderItem[] }>();
  for (const row of orders) byId.set(row.id, { order: mapOrder(row), items: [] });
  for (const row of items) byId.get(row.saleId)?.items.push(mapItem(row));
  return byId;
};

export const findItemsForOrder = async (
  orderId: string,
  exec: DbExecutor = db,
): Promise<SupplierOrderItem[]> => {
  const rows = await exec
    .select()
    .from(supplierSaleItems)
    .where(eq(supplierSaleItems.saleId, orderId))
    .orderBy(asc(supplierSaleItems.createdAt), asc(supplierSaleItems.id));
  return rows.map(mapItem);
};

export const findLinkedInvoiceId = async (
  orderId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: supplierInvoices.id })
    .from(supplierInvoices)
    .where(eq(supplierInvoices.linkedSaleId, orderId))
    .limit(1);
  return rows[0]?.id ?? null;
};

export const findExistingByLinkedQuote = async (
  quoteId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: supplierSales.id })
    .from(supplierSales)
    .where(eq(supplierSales.linkedQuoteId, quoteId))
    .limit(1);
  return rows[0]?.id ?? null;
};

// Reads the minimal set of fields needed to gate updates / restores. Does not acquire a row
// lock - safe for non-mutating reads, but TOCTOU-prone when a write decision depends on it.
// For SELECT ... FOR UPDATE semantics call `lockExistingById` inside `withDbTransaction`.
type ExistingSupplierOrder = {
  id: string;
  linkedQuoteId: string | null;
  supplierId: string;
  supplierName: string;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
};

type ExistingSupplierOrderRow = Omit<ExistingSupplierOrder, 'discount' | 'discountType'> & {
  discount: string;
  discountType: string;
};

const mapExistingSupplierOrder = (row: ExistingSupplierOrderRow): ExistingSupplierOrder => ({
  ...row,
  discount: Number(row.discount),
  discountType: row.discountType === 'currency' ? 'currency' : 'percentage',
});

export const findExisting = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingSupplierOrder | null> => {
  const rows = await exec
    .select({
      id: supplierSales.id,
      linkedQuoteId: supplierSales.linkedQuoteId,
      supplierId: supplierSales.supplierId,
      supplierName: supplierSales.supplierName,
      discount: supplierSales.discount,
      discountType: supplierSales.discountType,
      status: supplierSales.status,
    })
    .from(supplierSales)
    .where(eq(supplierSales.id, id));
  return rows[0] ? mapExistingSupplierOrder(rows[0]) : null;
};

// SELECT ... FOR UPDATE variant of `findExisting`. Must be called inside a transaction.
export const lockExistingById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ExistingSupplierOrder | null> => {
  const rows = await exec
    .select({
      id: supplierSales.id,
      linkedQuoteId: supplierSales.linkedQuoteId,
      supplierId: supplierSales.supplierId,
      supplierName: supplierSales.supplierName,
      discount: supplierSales.discount,
      discountType: supplierSales.discountType,
      status: supplierSales.status,
    })
    .from(supplierSales)
    .where(eq(supplierSales.id, id))
    .for('update');
  return rows[0] ? mapExistingSupplierOrder(rows[0]) : null;
};

export const findStatusAndSupplierName = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ status: string; supplierName: string } | null> => {
  const rows = await exec
    .select({ status: supplierSales.status, supplierName: supplierSales.supplierName })
    .from(supplierSales)
    .where(eq(supplierSales.id, id));
  return rows[0] ?? null;
};

export const findIdConflict = async (
  newId: string,
  currentId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: supplierSales.id })
    .from(supplierSales)
    .where(and(eq(supplierSales.id, newId), ne(supplierSales.id, currentId)));
  return rows.length > 0;
};

export type NewSupplierOrder = {
  id: string;
  linkedQuoteId: string;
  supplierId: string;
  supplierName: string;
  paymentTerms: string;
  discount: number;
  discountType: 'percentage' | 'currency';
  status: string;
  notes: string | null;
};

export const create = async (
  input: NewSupplierOrder,
  exec: DbExecutor = db,
): Promise<SupplierOrder> => {
  const [row] = await exec
    .insert(supplierSales)
    .values({
      id: input.id,
      linkedQuoteId: input.linkedQuoteId,
      supplierId: input.supplierId,
      supplierName: input.supplierName,
      paymentTerms: input.paymentTerms,
      discount: numericForDb(input.discount),
      discountType: input.discountType,
      status: input.status,
      notes: input.notes,
    })
    .returning();
  return mapOrder(row);
};

// Customer order lines use text links, so FK cascades cannot maintain these references.
export async function reconcileCustomerLinks(
  tx: DbExecutor,
  id: string,
  nextId: string | null,
  retained?: string[],
) {
  const links = await tx
    .select({ item: saleItems.supplierSaleItemId })
    .from(saleItems)
    .where(eq(saleItems.supplierSaleId, id))
    .for('update');
  if (!links.length) return true;
  if (!nextId) return false;
  if (retained) {
    const keep = new Set(retained);
    const current = await tx
      .select({ id: supplierSaleItems.id })
      .from(supplierSaleItems)
      .where(eq(supplierSaleItems.saleId, nextId));
    const removed = new Set(current.filter((row) => !keep.has(row.id)).map((row) => row.id));
    if (links.some((link) => link.item && removed.has(link.item))) return false;
  }
  if (id !== nextId)
    await tx
      .update(saleItems)
      .set({ supplierSaleId: nextId })
      .where(eq(saleItems.supplierSaleId, id));
  return true;
}

export type SupplierOrderUpdate = {
  touch?: boolean;
  supplierId?: string;
  supplierName?: string;
  paymentTerms?: string;
  discount?: number;
  discountType?: 'percentage' | 'currency';
  status?: string;
  notes?: string | null;
};

export const update = async (
  id: string,
  patch: SupplierOrderUpdate,
  exec: DbExecutor = db,
): Promise<SupplierOrder | null> => {
  // Empty patch → fall back to SELECT so the row (and updated_at) is left untouched.
  // Matches pre-Drizzle behavior; without this guard, an empty PUT would bump updated_at
  // and create a misleading audit trail.
  if (!Object.values(patch).some((v) => v !== undefined)) {
    return findById(id, exec);
  }
  const [row] = await exec
    .update(supplierSales)
    .set({
      supplierId: sql`COALESCE(${patch.supplierId ?? null}, ${supplierSales.supplierId})`,
      supplierName: sql`COALESCE(${patch.supplierName ?? null}, ${supplierSales.supplierName})`,
      paymentTerms: sql`COALESCE(${patch.paymentTerms ?? null}, ${supplierSales.paymentTerms})`,
      discount: sql`COALESCE(${numericForDb(patch.discount) ?? null}::numeric, ${supplierSales.discount})`,
      discountType: sql`COALESCE(${patch.discountType ?? null}, ${supplierSales.discountType})`,
      status: sql`COALESCE(${patch.status ?? null}, ${supplierSales.status})`,
      notes: sql`COALESCE(${patch.notes ?? null}, ${supplierSales.notes})`,
      updatedAt: sql`greatest(clock_timestamp(), updated_at + interval '1 millisecond')`,
    })
    .where(eq(supplierSales.id, id))
    .returning();
  return row ? mapOrder(row) : null;
};

// Separate from update() so generic patches can't mutate the PK (issue #621). Relies on
// ON UPDATE CASCADE on every incoming FK; see server/test/db/renamablePkFkCascade.test.ts.
export const rename = async (
  currentId: string,
  newId: string,
  exec: DbExecutor = db,
): Promise<SupplierOrder | null> => {
  const [row] = await exec
    .update(supplierSales)
    .set({
      id: newId,
      updatedAt: sql`greatest(clock_timestamp(), updated_at + interval '1 millisecond')`,
    })
    .where(eq(supplierSales.id, currentId))
    .returning();
  return row ? mapOrder(row) : null;
};

export type SupplierOrderRestoreFields = Pick<
  SupplierOrder,
  'supplierId' | 'supplierName' | 'paymentTerms' | 'discount' | 'discountType' | 'status' | 'notes'
>;

export const restoreSnapshotOrder = async (
  id: string,
  snapshot: SupplierOrderRestoreFields,
  exec: DbExecutor = db,
): Promise<SupplierOrder | null> => {
  const [row] = await exec
    .update(supplierSales)
    .set({
      supplierId: snapshot.supplierId,
      supplierName: snapshot.supplierName,
      paymentTerms: snapshot.paymentTerms ?? 'immediate',
      discount: numericForDb(snapshot.discount),
      discountType: snapshot.discountType,
      status: snapshot.status,
      notes: snapshot.notes,
      updatedAt: sql`greatest(clock_timestamp(), updated_at + interval '1 millisecond')`,
    })
    .where(eq(supplierSales.id, id))
    .returning();
  return row ? mapOrder(row) : null;
};

export const deleteById = async (id: string, exec: DbExecutor = db): Promise<boolean> => {
  const result = await exec.delete(supplierSales).where(eq(supplierSales.id, id));
  return (result.rowCount ?? 0) > 0;
};

export type NewSupplierOrderItem = {
  id: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitType?: UnitType;
  unitPrice: number;
  discount: number;
  legacyDiscountRounding?: boolean;
  note: string | null;
  durationMonths: number;
  durationUnit: DurationUnit;
  pricingSemanticsVersion?: PricingSemanticsVersion;
};

export const insertItems = async (
  orderId: string,
  items: NewSupplierOrderItem[],
  exec: DbExecutor = db,
): Promise<SupplierOrderItem[]> => {
  if (items.length === 0) return [];
  const rows = await exec
    .insert(supplierSaleItems)
    .values(
      items.map((item) => ({
        id: item.id,
        saleId: orderId,
        productId: item.productId,
        productName: item.productName,
        quantity: numericForDb(item.quantity),
        unitType: normalizeUnitType(item.unitType),
        unitPrice: numericForDb(item.unitPrice),
        discount: numericForDb(item.discount),
        legacyDiscountRounding: item.legacyDiscountRounding ?? false,
        note: item.note,
        durationMonths: item.durationMonths,
        durationUnit: item.durationUnit,
        pricingSemanticsVersion: normalizePricingSemanticsVersion(item.pricingSemanticsVersion),
      })),
    )
    .returning();
  return rows.map(mapItem);
};

export const replaceItems = async (
  orderId: string,
  items: NewSupplierOrderItem[],
  exec: DbExecutor = db,
): Promise<SupplierOrderItem[]> =>
  runAtomically(exec, async (tx) => {
    const storedItems = await tx
      .delete(supplierSaleItems)
      .where(eq(supplierSaleItems.saleId, orderId))
      .returning({
        id: supplierSaleItems.id,
        pricingSemanticsVersion: supplierSaleItems.pricingSemanticsVersion,
      });
    const versionedItems = preservePricingSemanticsVersions(items, storedItems);
    return insertItems(orderId, versionedItems, tx);
  });
