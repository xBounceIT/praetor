import { getTableColumns, and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db, executeRows, runAtomically } from '../db/drizzle.ts';
import { invoiceItems, invoices } from '../db/schema/invoices.ts';
import { requireDateOnly } from '../utils/date.ts';
import { type DurationUnit, normalizeDurationUnit } from '../utils/duration-unit.ts';
import { formatSequenceSuffix } from '../utils/order-ids.ts';
import type { PackageGroup } from '../utils/packageGroup.ts';
import { numericForDb, parseDbNumber } from '../utils/parse.ts';
import {
  normalizeHistoricalPricingSemanticsVersion,
  normalizePricingSemanticsVersion,
  type PricingSemanticsVersion,
  preservePricingSemanticsVersions,
} from '../utils/pricing-semantics.ts';

export type Invoice = {
  version?: string;
  id: string;
  linkedSaleId: string | null;
  clientId: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  status: string;
  subtotal: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
};

export type InvoiceItem = {
  id: string;
  invoiceId: string;
  productId: string | null;
  packageGroup?: PackageGroup | null;
  description: string;
  unitOfMeasure: 'unit' | 'hours';
  quantity: number;
  unitPrice: number;
  discount: number;
  // Per-item VAT (IVA) rate in percent. 0 for exempt/legacy rows.
  taxRate: number;
  // Canonical stored months; pricing derives the numeric value shown in `durationUnit`.
  durationMonths: number;
  // Display unit for `durationMonths`: 'months' (default) or 'years'.
  durationUnit: DurationUnit;
  pricingSemanticsVersion: PricingSemanticsVersion;
};

export type InvoiceWithItems = Invoice & { items: InvoiceItem[] };

const mapInvoice = (row: typeof invoices.$inferSelect): Invoice => ({
  ...(row.writeVersion ? { version: row.writeVersion } : {}),
  id: row.id,
  linkedSaleId: row.linkedSaleId,
  clientId: row.clientId,
  clientName: row.clientName,
  issueDate: requireDateOnly(row.issueDate, 'invoice.issueDate'),
  dueDate: requireDateOnly(row.dueDate, 'invoice.dueDate'),
  status: row.status,
  subtotal: parseDbNumber(row.subtotal, 0),
  taxTotal: parseDbNumber(row.taxTotal, 0),
  total: parseDbNumber(row.total, 0),
  amountPaid: parseDbNumber(row.amountPaid, 0),
  notes: row.notes,
  createdAt: row.createdAt?.getTime() ?? 0,
  updatedAt: row.updatedAt?.getTime() ?? 0,
});

const mapItem = (row: typeof invoiceItems.$inferSelect): InvoiceItem => ({
  id: row.id,
  invoiceId: row.invoiceId,
  productId: row.productId,
  ...(row.packageGroup ? { packageGroup: row.packageGroup } : {}),
  description: row.description,
  unitOfMeasure: row.unitOfMeasure === 'hours' ? 'hours' : 'unit',
  quantity: parseDbNumber(row.quantity, 0),
  unitPrice: parseDbNumber(row.unitPrice, 0),
  discount: parseDbNumber(row.discount, 0),
  taxRate: parseDbNumber(row.taxRate, 0),
  durationMonths: row.durationMonths ?? 1,
  durationUnit: normalizeDurationUnit(row.durationUnit),
  pricingSemanticsVersion: normalizeHistoricalPricingSemanticsVersion(row.pricingSemanticsVersion),
});

export const generateNextId = async (year: string, exec: DbExecutor = db): Promise<string> => {
  if (!/^\d{4}$/.test(year)) {
    throw new TypeError('invoice year must be a 4-digit year');
  }

  // PostgreSQL regex `~` operator + server-side split_part avoids round-tripping every
  // matching id back to the app just to extract the sequence number.
  const rows = await executeRows<{ maxSequence: string | number | null }>(
    exec,
    sql`SELECT COALESCE(MAX(CAST(split_part(id, '-', 3) AS BIGINT)), 0) AS "maxSequence"
          FROM invoices
         WHERE id ~ ${`^INV-${year}-[0-9]+$`}`,
  );
  const nextSequence = BigInt(rows[0]?.maxSequence ?? 0) + 1n;
  return `INV-${year}-${formatSequenceSuffix(nextSequence)}`;
};

// Memory-side cap on unfiltered listAll. There is no index on `created_at`, so Postgres
// still sorts the full table before applying LIMIT — this bounds heap usage, not DB work.
export const LIST_ALL_LIMIT = 1000;

export const listAll = async (exec: DbExecutor = db): Promise<Invoice[]> => {
  const rows = await exec
    .select({
      ...getTableColumns(invoices),
      writeVersion: sql<string>`coalesce(write_version, instance_id, md5('invoices:' || id)::uuid)`,
    })
    .from(invoices)
    .orderBy(desc(invoices.createdAt))
    .limit(LIST_ALL_LIMIT);
  return rows.map(mapInvoice);
};

// Legacy rows share position zero. Retain the previous deterministic order for ties.
const itemOrder = [asc(invoiceItems.position), asc(invoiceItems.createdAt), asc(invoiceItems.id)];

export const listAllItems = async (exec: DbExecutor = db): Promise<InvoiceItem[]> => {
  const rows = await exec
    .select()
    .from(invoiceItems)
    .orderBy(...itemOrder);
  return rows.map(mapItem);
};

const listItemsForInvoices = async (
  invoiceIds: string[],
  exec: DbExecutor,
): Promise<InvoiceItem[]> => {
  const rows = await exec
    .select()
    .from(invoiceItems)
    .where(inArray(invoiceItems.invoiceId, invoiceIds))
    .orderBy(...itemOrder);
  return rows.map(mapItem);
};

export const listAllWithItems = async (exec: DbExecutor = db): Promise<InvoiceWithItems[]> => {
  const invoiceList = await listAll(exec);
  if (invoiceList.length === 0) return [];

  const items = await listItemsForInvoices(
    invoiceList.map((invoice) => invoice.id),
    exec,
  );
  const itemsByInvoice = new Map<string, InvoiceItem[]>();
  for (const item of items) {
    const list = itemsByInvoice.get(item.invoiceId);
    if (list) list.push(item);
    else itemsByInvoice.set(item.invoiceId, [item]);
  }
  return invoiceList.map((invoice) => ({
    ...invoice,
    items: itemsByInvoice.get(invoice.id) ?? [],
  }));
};

export const findDates = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<{ issueDate: string; dueDate: string } | null> => {
  const rows = await exec
    .select({ issueDate: invoices.issueDate, dueDate: invoices.dueDate })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (!rows[0]) return null;
  return {
    issueDate: requireDateOnly(rows[0].issueDate, 'invoice.issueDate'),
    dueDate: requireDateOnly(rows[0].dueDate, 'invoice.dueDate'),
  };
};

export const findTotal = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<number | null> => {
  const rows = await exec
    .select({ total: invoices.total })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (!rows[0]) return null;
  return parseDbNumber(rows[0].total, 0);
};

export const findAmountPaid = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<number | null> => {
  const rows = await exec
    .select({ amountPaid: invoices.amountPaid })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (!rows[0]) return null;
  return parseDbNumber(rows[0].amountPaid, 0);
};

export const findStatus = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ status: invoices.status })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  return rows[0]?.status ?? null;
};

export const findStatusAndClientName = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<{ status: string; clientName: string } | null> => {
  const rows = await exec
    .select({ status: invoices.status, clientName: invoices.clientName })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  return rows[0] ?? null;
};

export const findIdConflict = async (
  newId: string,
  currentId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.id, newId), ne(invoices.id, currentId)));
  return rows.length > 0;
};

export const findItemsForInvoice = async (
  invoiceId: string,
  exec: DbExecutor = db,
): Promise<InvoiceItem[]> => {
  const rows = await exec
    .select()
    .from(invoiceItems)
    .where(eq(invoiceItems.invoiceId, invoiceId))
    .orderBy(...itemOrder);
  return rows.map(mapItem);
};

export const findInvoiceForLinkedSale = async (
  saleId: string,
  exec: DbExecutor = db,
): Promise<string | null> => {
  const rows = await exec
    .select({ id: invoices.id })
    .from(invoices)
    .where(eq(invoices.linkedSaleId, saleId))
    .limit(1);
  return rows[0]?.id ?? null;
};

export type NewInvoice = {
  id: string;
  linkedSaleId: string | null;
  clientId: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  status: string;
  subtotal: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  notes: string | null;
};

export const create = async (input: NewInvoice, exec: DbExecutor = db): Promise<Invoice> => {
  const rows = await exec
    .insert(invoices)
    .values({
      id: input.id,
      linkedSaleId: input.linkedSaleId,
      clientId: input.clientId,
      clientName: input.clientName,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      status: input.status,
      subtotal: numericForDb(input.subtotal),
      taxTotal: numericForDb(input.taxTotal),
      total: numericForDb(input.total),
      amountPaid: numericForDb(input.amountPaid),
      notes: input.notes,
    })
    .returning();
  return mapInvoice(rows[0]);
};

export type InvoiceUpdate = {
  clientId?: string;
  clientName?: string;
  issueDate?: string;
  dueDate?: string;
  status?: string;
  subtotal?: number;
  taxTotal?: number;
  total?: number;
  amountPaid?: number;
  notes?: string | null;
};

const invoiceUpdateValues = (patch: InvoiceUpdate) => {
  const set: Record<string, unknown> = {};
  if (patch.clientId !== undefined) set.clientId = patch.clientId;
  if (patch.clientName !== undefined) set.clientName = patch.clientName;
  if (patch.issueDate !== undefined) set.issueDate = patch.issueDate;
  if (patch.dueDate !== undefined) set.dueDate = patch.dueDate;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.subtotal !== undefined) set.subtotal = numericForDb(patch.subtotal);
  if (patch.taxTotal !== undefined) set.taxTotal = numericForDb(patch.taxTotal);
  if (patch.total !== undefined) set.total = numericForDb(patch.total);
  if (patch.amountPaid !== undefined) set.amountPaid = numericForDb(patch.amountPaid);
  if (patch.notes !== undefined) set.notes = patch.notes;
  set.updatedAt = sql`CURRENT_TIMESTAMP`;
  return set;
};

export const update = async (
  id: string,
  patch: InvoiceUpdate,
  exec: DbExecutor = db,
): Promise<Invoice | null> => {
  const rows = await exec
    .update(invoices)
    .set(invoiceUpdateValues(patch))
    .where(eq(invoices.id, id))
    .returning();
  return rows[0] ? mapInvoice(rows[0]) : null;
};

export const updateDraft = async (
  id: string,
  patch: InvoiceUpdate,
  exec: DbExecutor = db,
): Promise<Invoice | null> => {
  const rows = await exec
    .update(invoices)
    .set(invoiceUpdateValues(patch))
    .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')))
    .returning();
  return rows[0] ? mapInvoice(rows[0]) : null;
};

// Separate from updateDraft() so generic patches can't mutate the PK (issue #621). The
// draft-only predicate keeps non-draft invoices immutable. Relies on ON UPDATE CASCADE on
// every incoming FK; see server/test/db/renamablePkFkCascade.test.ts.
export const renameDraft = async (
  currentId: string,
  newId: string,
  exec: DbExecutor = db,
): Promise<Invoice | null> => {
  const rows = await exec
    .update(invoices)
    .set({ id: newId, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(and(eq(invoices.id, currentId), eq(invoices.status, 'draft')))
    .returning();
  return rows[0] ? mapInvoice(rows[0]) : null;
};

export type NewInvoiceItem = {
  id: string;
  productId: string | null;
  packageGroup?: PackageGroup | null;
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

export const insertItems = async (
  invoiceId: string,
  items: NewInvoiceItem[],
  exec: DbExecutor = db,
): Promise<InvoiceItem[]> => {
  if (items.length === 0) return [];
  const rows = await exec
    .insert(invoiceItems)
    .values(
      items.map((item, position) => ({
        position,
        id: item.id,
        invoiceId,
        productId: item.productId,
        packageGroup: item.packageGroup,
        description: item.description,
        unitOfMeasure: item.unitOfMeasure,
        quantity: numericForDb(item.quantity),
        unitPrice: numericForDb(item.unitPrice),
        discount: numericForDb(item.discount),
        taxRate: numericForDb(item.taxRate),
        durationMonths: item.durationMonths ?? 1,
        durationUnit: item.durationUnit ?? 'months',
        pricingSemanticsVersion: normalizePricingSemanticsVersion(item.pricingSemanticsVersion),
      })),
    )
    .returning();
  return rows.sort((a, b) => a.position - b.position).map(mapItem);
};

export const replaceItems = async (
  invoiceId: string,
  items: NewInvoiceItem[],
  exec: DbExecutor = db,
): Promise<InvoiceItem[]> =>
  runAtomically(exec, async (tx) => {
    const storedItems = await tx
      .delete(invoiceItems)
      .where(eq(invoiceItems.invoiceId, invoiceId))
      .returning({
        id: invoiceItems.id,
        pricingSemanticsVersion: invoiceItems.pricingSemanticsVersion,
      });
    const versionedItems = preservePricingSemanticsVersions(items, storedItems);
    return insertItems(invoiceId, versionedItems, tx);
  });

export const deleteById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ id: string; clientName: string } | null> => {
  const rows = await exec
    .delete(invoices)
    .where(eq(invoices.id, id))
    .returning({ id: invoices.id, clientName: invoices.clientName });
  return rows[0] ?? null;
};

export const deleteDraftById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ id: string; clientName: string } | null> => {
  const rows = await exec
    .delete(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')))
    .returning({ id: invoices.id, clientName: invoices.clientName });
  return rows[0] ?? null;
};

export async function findWithItems(id: string, tx: DbExecutor) {
  const [row] = await tx.select().from(invoices).where(eq(invoices.id, id));
  return row ? { ...mapInvoice(row), items: await findItemsForInvoice(id, tx) } : null;
}
