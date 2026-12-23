import { asc, eq, inArray } from 'drizzle-orm';
import { type DbExecutor, db, runAtomically } from '../db/drizzle.ts';
import { productPackages, productPackageItems, products } from '../db/schema/index.ts';

export type ProductPackage = {
  id: string;
  name: string;
  items: { productId: string; quantity: number }[];
};

// Never project catalog costs, margins or supplier data through this endpoint.
export async function list(exec: DbExecutor = db) {
  const rows = await exec
    .select({
      id: productPackages.id,
      name: productPackages.name,
      productId: productPackageItems.productId,
      quantity: productPackageItems.quantity,
    })
    .from(productPackages)
    .innerJoin(productPackageItems, eq(productPackageItems.packageId, productPackages.id))
    .orderBy(asc(productPackages.name), asc(productPackageItems.position));
  const result = new Map<string, ProductPackage>();
  for (const row of rows) {
    const entry = result.get(row.id) ?? { id: row.id, name: row.name, items: [] };
    entry.items.push({ productId: row.productId, quantity: Number(row.quantity) });
    result.set(row.id, entry);
  }
  return [...result.values()];
}

export function save(entry: ProductPackage, create: boolean, exec: DbExecutor = db) {
  return runAtomically(exec, async (tx) => {
    const { id, name, items } = entry;
    // Hold the catalog rows through the commit so a concurrent disable/delete cannot
    // leave a partially resolved package. Serialize replacements on the parent row.
    const found = await tx
      .select({ disabled: products.isDisabled })
      .from(products)
      .where(
        inArray(
          products.id,
          items.map((item) => item.productId),
        ),
      )
      .orderBy(products.id)
      .for('share');
    if (found.length !== items.length || found.some((row) => row.disabled)) return 'unavailable';
    if (create) await tx.insert(productPackages).values({ id, name });
    else {
      const [updated] = await tx
        .update(productPackages)
        .set({ name })
        .where(eq(productPackages.id, id))
        .returning({ id: productPackages.id });
      if (!updated) return 'missing';
      await tx.delete(productPackageItems).where(eq(productPackageItems.packageId, id));
    }
    await tx.insert(productPackageItems).values(
      items.map((item, position) => ({
        packageId: id,
        productId: item.productId,
        quantity: String(item.quantity),
        position,
      })),
    );
    return 'saved';
  });
}

export async function remove(id: string, exec: DbExecutor = db) {
  const [removed] = await exec
    .delete(productPackages)
    .where(eq(productPackages.id, id))
    .returning();
  return removed;
}
