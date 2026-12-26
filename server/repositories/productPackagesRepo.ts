import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { productPackages, productPackageItems, products } from '../db/schema/index.ts';
import { ConflictError, NotFoundError } from '../utils/http-errors.ts';
import type { ProductPackage } from '../utils/packageGroup.ts';

// Only the original API accepts or returns quantity during the transition.
export type CatalogEntry = Omit<ProductPackage, 'items'> & {
  items: { productId: string; quantity?: number }[];
};

// Never project catalog costs, margins or supplier data through this endpoint.
export async function list(
  legacy: boolean,
  exec: DbExecutor = db,
  withVersion = false,
  id?: string,
) {
  const rows = await exec
    .select({
      id: productPackages.id,
      name: productPackages.name,
      productId: productPackageItems.productId,
      quantity: productPackageItems.quantity,
      packageCode: productPackages.packageCode,
      notes: productPackages.notes,
    })
    .from(productPackages)
    .innerJoin(productPackageItems, eq(productPackageItems.packageId, productPackages.id))
    .where(id === undefined ? undefined : eq(productPackages.id, id))
    .orderBy(
      asc(productPackages.name),
      asc(productPackageItems.position),
      asc(productPackageItems.productId),
    );
  const result = new Map<string, CatalogEntry>();
  for (const row of rows) {
    const entry = result.get(row.id) ?? {
      id: row.id,
      name: row.name,
      packageCode: row.packageCode,
      notes: row.notes,
      items: [],
    };
    entry.items.push({ productId: row.productId, quantity: Number(row.quantity) });
    result.set(row.id, entry);
  }
  return [...result.values()].map((entry) => {
    // Both projections must guard the same ordered aggregate, including hidden quantities.
    const version = withVersion
      ? createHash('sha256').update(JSON.stringify(entry)).digest('hex')
      : undefined;
    const { id, name, items, packageCode, notes } = entry;
    return legacy
      ? { id, name, items, version }
      : {
          id,
          name,
          packageCode,
          notes,
          items: items.map(({ productId }) => ({ productId })),
          version,
        };
  });
}

export async function readPackage(id: string, legacy: boolean, tx: DbExecutor) {
  const [entry] = await list(legacy, tx, true, id);
  if (!entry) throw new NotFoundError('Package');
  return entry;
}

export async function checkVersion(id: string, expected: string, tx: DbExecutor) {
  // Use a fresh statement after waiting so the child rows reflect the preceding commit.
  const [parent] = await tx
    .select({ id: productPackages.id })
    .from(productPackages)
    .where(eq(productPackages.id, id))
    .for('update');
  if (!parent) throw new NotFoundError('Package');
  const current = await readPackage(id, false, tx);
  if (current.version !== expected)
    throw new ConflictError('Package changed. Reload the catalog before saving.');
}

export function save(
  entry: CatalogEntry,
  { create, legacy }: { create: boolean; legacy: boolean },
  exec: DbExecutor = db,
) {
  return runAtomically(exec, async (tx) => {
    const { id, name, packageCode, notes, items } = entry;
    // Hold the catalog rows through the commit so a concurrent disable/delete cannot
    // leave a partially resolved package. Serialize replacements on the parent row.
    const productIds = items.map(({ productId }) => productId);
    const found = await tx
      .select({ disabled: products.isDisabled })
      .from(products)
      .where(inArray(products.id, productIds))
      .orderBy(products.id)
      .for('share');
    if (found.length !== items.length || found.some((row) => row.disabled))
      return 'unavailable' as const;
    // On PUT Drizzle skips omitted fields, and RETURNING
    // gives the caller the preserved value without a second read.
    const [saved] = create
      ? await tx.insert(productPackages).values({ id, name, packageCode, notes }).returning()
      : await tx
          .update(productPackages)
          .set({ name, packageCode, notes })
          .where(eq(productPackages.id, id))
          .returning();
    if (!saved) return 'missing' as const;
    // V2 preserves quantities on retained links. Only the original API writes them.
    if (!create) {
      await tx
        .delete(productPackageItems)
        .where(
          and(
            eq(productPackageItems.packageId, id),
            notInArray(productPackageItems.productId, productIds),
          ),
        );
    }
    await tx
      .insert(productPackageItems)
      .values(
        items.map(({ productId, quantity }, position) => ({
          packageId: id,
          productId,
          quantity: legacy ? String(quantity) : '1',
          position,
        })),
      )
      .onConflictDoUpdate({
        target: [productPackageItems.packageId, productPackageItems.productId],
        set: {
          position: sql`excluded.position`,
          ...(legacy && { quantity: sql`excluded.quantity` }),
        },
      });
    return { ...saved, items };
  });
}

export async function remove(id: string, exec: DbExecutor = db) {
  const [removed] = await exec
    .delete(productPackages)
    .where(eq(productPackages.id, id))
    .returning();
  return removed;
}
