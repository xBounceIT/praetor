import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { productPackages, productPackageItems, products } from '../db/schema/index.ts';
import type { ProductPackage } from '../utils/packageGroup.ts';

// Never project catalog costs, margins or supplier data through this endpoint.
export async function list(exec: DbExecutor = db) {
  const rows = await exec
    .select({
      id: productPackages.id,
      name: productPackages.name,
      packageCode: productPackages.packageCode,
      notes: productPackages.notes,
      productId: productPackageItems.productId,
    })
    .from(productPackages)
    .innerJoin(productPackageItems, eq(productPackageItems.packageId, productPackages.id))
    .orderBy(asc(productPackages.name), asc(productPackageItems.position));
  const result = new Map<string, ProductPackage>();
  for (const row of rows) {
    const entry = result.get(row.id) ?? {
      id: row.id,
      name: row.name,
      packageCode: row.packageCode,
      notes: row.notes,
      items: [],
    };
    entry.items.push({ productId: row.productId });
    result.set(row.id, entry);
  }
  return [...result.values()];
}

export function save(entry: ProductPackage, create: boolean, exec: DbExecutor = db) {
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
    // Keep historical quantities on retained links. A new link always carries the
    // neutral value required by the original schema, never a quantity from the client.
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
        productIds.map((productId, position) => ({
          packageId: id,
          productId,
          quantity: '1',
          position,
        })),
      )
      .onConflictDoUpdate({
        target: [productPackageItems.packageId, productPackageItems.productId],
        set: { position: sql`excluded.position` },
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
