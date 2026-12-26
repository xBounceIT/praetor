import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db, executeRows, runAtomically } from '../db/drizzle.ts';
import { productCategories } from '../db/schema/productCategories.ts';
import { products } from '../db/schema/products.ts';
import { productSubcategories } from '../db/schema/productSubcategories.ts';
import { productTypes } from '../db/schema/productTypes.ts';
import { suppliers } from '../db/schema/suppliers.ts';
import type { CostUnit } from '../utils/cost-unit.ts';
import { ConflictError, ForeignKeyError } from '../utils/http-errors.ts';
import { numericForDb, parseDbNumber, parseNullableDbNumber } from '../utils/parse.ts';

// Accepts whatever pg returns for a timestamp column. Drizzle's typed `.select()` paths
// give us `Date`, but raw `executeRows` queries (this file uses both) can surface a string
// if the pg type parsers are reconfigured - coerce defensively, like projectsRepo does.
const epochMs = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  return new Date(v as string | number | Date).getTime();
};

const LEGACY_HOURS_TYPES = new Set(['service', 'consulting']);

const lockProductTypeReference = async (typeName: string, exec: DbExecutor): Promise<void> => {
  const rows = await exec
    .select({ id: productTypes.id })
    .from(productTypes)
    .where(eq(productTypes.name, typeName))
    .for('share');
  if (!rows[0]) throw new ForeignKeyError(`Product type "${typeName}"`);
};

// Hold the category through commit so a concurrent rename must also propagate to this product.
const lockInternalCategoryReference = async (name: string, type: string, exec: DbExecutor) => {
  const id = await findCategoryIdByNameAndType(name, type, exec, true);
  if (!id)
    throw new ConflictError(
      'Product category no longer available for this type. Reload the catalog.',
    );
  return id;
};
const validateClassification = async (
  row: {
    type: string;
    category: string | null;
    subcategory: string | null;
    supplierId: string | null;
  },
  tx: DbExecutor,
) => {
  if (row.supplierId) return;
  const id = row.category ? await lockInternalCategoryReference(row.category, row.type, tx) : null;
  if (
    row.subcategory &&
    (!id ||
      !(
        await tx
          .select({ id: productSubcategories.id })
          .from(productSubcategories)
          .where(
            and(
              eq(productSubcategories.categoryId, id),
              eq(productSubcategories.name, row.subcategory),
            ),
          )
          .for('share')
      )[0])
  )
    throw new ConflictError('Product subcategory no longer available. Reload the catalog.');
};

// Transaction-item tables holding a `product_id` foreign key.
const TRANSACTION_ITEM_TABLES = [
  'quote_items',
  'customer_offer_items',
  'sale_items',
  'invoice_items',
  'supplier_quote_items',
  'supplier_sale_items',
  'supplier_invoice_items',
] as const;

const PRODUCT_LINKED_EXISTS_CLAUSE = sql.join(
  TRANSACTION_ITEM_TABLES.map(
    (t) => sql`SELECT 1 FROM ${sql.identifier(t)} WHERE product_id = pr.id`,
  ),
  sql` UNION ALL `,
);

export type ProductSnapshot = {
  productCostUnit: CostUnit;
  productCost: number;
  productMolPercentage: number | null;
};

/**
 * Reads product cost (`costo`) and MOL% (`mol_percentage`) for a set of product ids,
 * deduplicates the inputs, and returns a Map keyed by product id.
 */
export const getSnapshots = async (
  productIds: string[],
  exec: DbExecutor = db,
): Promise<Map<string, ProductSnapshot>> => {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  const snapshots = new Map<string, ProductSnapshot>();
  if (uniqueIds.length === 0) return snapshots;

  const rows = await exec
    .select({
      id: products.id,
      costo: products.costo,
      molPercentage: products.molPercentage,
      productCostUnit: products.costUnit,
    })
    .from(products)
    .where(inArray(products.id, uniqueIds));

  for (const row of rows) {
    snapshots.set(row.id, {
      productCost: parseDbNumber(row.costo, 0),
      productCostUnit: row.productCostUnit,
      productMolPercentage: parseNullableDbNumber(row.molPercentage),
    });
  }
  return snapshots;
};

// ===========================================================================
// Product CRUD endpoints
// ===========================================================================

export type ProductRow = {
  version?: string;
  id: string;
  name: string;
  productCode: string;
  createdAt: number | null;
  description: string | null;
  costo: number;
  molPercentage: number;
  costUnit: CostUnit;
  category: string | null;
  subcategory: string | null;
  type: string;
  supplierId: string | null;
  supplierName?: string | null;
  isDisabled: boolean;
};

export type ProductCore = {
  type: string;
  supplierId: string | null;
  category: string | null;
};

export type NewProduct = {
  id: string;
  name: string;
  productCode: string;
  description: string | null;
  costo: number;
  molPercentage: number;
  costUnit: CostUnit;
  category: string | null;
  subcategory: string | null;
  type: string;
  supplierId: string | null;
};

export type ProductUpdateFields = Partial<{
  name: string;
  productCode: string;
  description: string | null;
  costo: number;
  molPercentage: number;
  type: string;
  category: string | null;
  subcategory: string | null;
  supplierId: string | null;
  costUnit: CostUnit;
  isDisabled: boolean;
}>;

type ProductSelectRow = typeof products.$inferSelect & {
  version?: string;
  supplierName?: string | null;
};

const mapProductRow = (row: ProductSelectRow): ProductRow => ({
  ...(row.version && { version: row.version }),
  id: row.id,
  name: row.name,
  productCode: row.productCode,
  createdAt: epochMs(row.createdAt),
  description: row.description,
  costo: parseDbNumber(row.costo, 0),
  molPercentage: parseDbNumber(row.molPercentage, 0),
  costUnit: row.costUnit,
  category: row.category,
  subcategory: row.subcategory,
  type: row.type,
  supplierId: row.supplierId,
  supplierName: row.supplierName ?? null,
  isDisabled: row.isDisabled ?? false,
});

const PRODUCT_COLUMNS = {
  version: sql<string>`md5(to_jsonb(products)::text)`,
  id: products.id,
  name: products.name,
  productCode: products.productCode,
  createdAt: products.createdAt,
  description: products.description,
  costo: products.costo,
  molPercentage: products.molPercentage,
  costUnit: products.costUnit,
  category: products.category,
  subcategory: products.subcategory,
  type: products.type,
  supplierId: products.supplierId,
  isDisabled: products.isDisabled,
} as const;

export const listAllProducts = async (exec: DbExecutor = db): Promise<ProductRow[]> => {
  const rows = await exec
    .select({ ...PRODUCT_COLUMNS, supplierName: suppliers.name })
    .from(products)
    .leftJoin(suppliers, eq(products.supplierId, suppliers.id))
    .orderBy(asc(products.name));
  return rows.map(mapProductRow);
};

export const findProductById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ProductRow | null> => {
  const rows = await exec.select(PRODUCT_COLUMNS).from(products).where(eq(products.id, id));
  return rows[0] ? mapProductRow(rows[0]) : null;
};

export const findProductCoreById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ProductCore | null> => {
  const rows = await exec
    .select({
      type: products.type,
      supplierId: products.supplierId,
      category: products.category,
    })
    .from(products)
    .where(eq(products.id, id));
  return rows[0] ?? null;
};

export const existsProductByName = async (
  name: string,
  excludeId: string | null,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const conditions = [sql`LOWER(${products.name}) = LOWER(${name})`];
  if (excludeId) conditions.push(ne(products.id, excludeId));
  const rows = await exec
    .select({ id: products.id })
    .from(products)
    .where(and(...conditions))
    .limit(1);
  return rows.length > 0;
};

export const existsProductByCode = async (
  code: string,
  excludeId: string | null,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const conditions = [eq(products.productCode, code)];
  if (excludeId) conditions.push(ne(products.id, excludeId));
  const rows = await exec
    .select({ id: products.id })
    .from(products)
    .where(and(...conditions))
    .limit(1);
  return rows.length > 0;
};

export const insertProduct = async (
  product: NewProduct,
  exec: DbExecutor = db,
): Promise<ProductRow> =>
  runAtomically(exec, async (tx) => {
    await lockProductTypeReference(product.type, tx);
    await validateClassification(product, tx);
    const rows = await tx
      .insert(products)
      .values({
        id: product.id,
        name: product.name,
        productCode: product.productCode,
        description: product.description,
        costo: numericForDb(product.costo),
        molPercentage: numericForDb(product.molPercentage),
        costUnit: product.costUnit,
        category: product.category,
        subcategory: product.subcategory,
        type: product.type,
        supplierId: product.supplierId,
      })
      .returning();
    return mapProductRow(rows[0]);
  });

export const updateProductDynamic = async (
  id: string,
  fields: ProductUpdateFields,
  exec: DbExecutor = db,
): Promise<ProductRow | null> => {
  const setClause: Partial<typeof products.$inferInsert> = {};
  if (fields.name !== undefined) setClause.name = fields.name;
  if (fields.productCode !== undefined) setClause.productCode = fields.productCode;
  if (fields.description !== undefined) setClause.description = fields.description;
  if (fields.costo !== undefined) setClause.costo = numericForDb(fields.costo);
  if (fields.molPercentage !== undefined)
    setClause.molPercentage = numericForDb(fields.molPercentage);
  if (fields.type !== undefined) setClause.type = fields.type;
  if (fields.category !== undefined) setClause.category = fields.category;
  if (fields.subcategory !== undefined) setClause.subcategory = fields.subcategory;
  if (fields.supplierId !== undefined) setClause.supplierId = fields.supplierId;
  if (fields.costUnit !== undefined) setClause.costUnit = fields.costUnit;
  if (fields.isDisabled !== undefined) setClause.isDisabled = fields.isDisabled;

  if (Object.keys(setClause).length === 0) return null;

  const classify = ['category', 'subcategory', 'supplierId', 'type'].some((key) => key in fields);
  const update = async (tx: DbExecutor): Promise<ProductRow | null> => {
    if (fields.type !== undefined) await lockProductTypeReference(fields.type, tx);
    const [row] = await tx.update(products).set(setClause).where(eq(products.id, id)).returning();
    // Rename and deletion lock products before categories. Follow that order and
    // validate against the actual type before commit, rolling back stale edits.
    if (classify && row) await validateClassification(row, tx);
    return row ? mapProductRow(row) : null;
  };
  return !classify ? update(exec) : runAtomically(exec, update);
};

export const deleteProductById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ name: string; productCode: string } | null> => {
  const rows = await exec
    .delete(products)
    .where(eq(products.id, id))
    .returning({ name: products.name, productCode: products.productCode });
  return rows[0] ?? null;
};

// ===========================================================================
// Product types (user-managed)
// ===========================================================================

export type ProductTypeRow = {
  version?: string;
  id: string;
  name: string;
  costUnit: CostUnit;
  createdAt: number | null;
  updatedAt: number | null;
  productCount: number;
  categoryCount: number;
};

export type ProductTypeCore = {
  id: string;
  name: string;
  costUnit: CostUnit;
};

type ProductTypeSelectRow = typeof productTypes.$inferSelect & {
  version?: string;
  productCount?: string | number | null;
  categoryCount?: string | number | null;
};

const mapProductTypeRow = (row: ProductTypeSelectRow): ProductTypeRow => ({
  ...(row.version && { version: row.version }),
  id: row.id,
  name: row.name,
  costUnit: row.costUnit,
  createdAt: epochMs(row.createdAt),
  updatedAt: epochMs(row.updatedAt),
  productCount: parseDbNumber(row.productCount, 0),
  categoryCount: parseDbNumber(row.categoryCount, 0),
});

export const listAllProductTypesWithCounts = async (
  exec: DbExecutor = db,
): Promise<ProductTypeRow[]> => {
  const rows = await executeRows<ProductTypeSelectRow>(
    exec,
    sql`SELECT
          t.id, md5(to_jsonb(t)::text) AS version,
          t.name,
          t.cost_unit AS "costUnit",
          t.created_at AS "createdAt",
          t.updated_at AS "updatedAt",
          COALESCE(p.count, 0) AS "productCount",
          COALESCE(c.count, 0) AS "categoryCount"
        FROM product_types t
        LEFT JOIN (
          SELECT type, COUNT(*) AS count FROM products GROUP BY type
        ) p ON t.name = p.type
        LEFT JOIN (
          SELECT type, COUNT(*) AS count FROM internal_product_categories GROUP BY type
        ) c ON t.name = c.type
        ORDER BY t.name ASC`,
  );
  return rows.map(mapProductTypeRow);
};

export const findProductTypeByName = async (
  name: string,
  exec: DbExecutor = db,
): Promise<CostUnit | null> => {
  const rows = await exec
    .select({ costUnit: productTypes.costUnit })
    .from(productTypes)
    .where(eq(productTypes.name, name));
  return rows[0]?.costUnit ?? null;
};

// Falls back to the historical defaults for service/consulting types when the row is missing.
export const getCostUnitForType = async (
  typeName: string,
  exec: DbExecutor = db,
): Promise<CostUnit> => {
  const found = await findProductTypeByName(typeName, exec);
  if (found !== null) return found;
  return LEGACY_HOURS_TYPES.has(typeName) ? 'hours' : 'unit';
};

export const existsProductTypeByName = async (
  name: string,
  excludeId: string | null,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const conditions = [sql`LOWER(${productTypes.name}) = LOWER(${name})`];
  if (excludeId) conditions.push(ne(productTypes.id, excludeId));
  const rows = await exec
    .select({ id: productTypes.id })
    .from(productTypes)
    .where(and(...conditions))
    .limit(1);
  return rows.length > 0;
};

export const findProductTypeById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<ProductTypeCore | null> => {
  const rows = await exec
    .select({ id: productTypes.id, name: productTypes.name, costUnit: productTypes.costUnit })
    .from(productTypes)
    .where(eq(productTypes.id, id));
  return rows[0] ?? null;
};

export const lockProductTypeById = async (
  id: string,
  exec: DbExecutor,
): Promise<ProductTypeCore | null> => {
  const rows = await exec
    .select({ id: productTypes.id, name: productTypes.name, costUnit: productTypes.costUnit })
    .from(productTypes)
    .where(eq(productTypes.id, id))
    .for('update');
  return rows[0] ?? null;
};

export const insertProductType = async (
  id: string,
  name: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<ProductTypeRow> => {
  const rows = await exec.insert(productTypes).values({ id, name, costUnit }).returning();
  return mapProductTypeRow(rows[0]);
};

export const updateProductTypeFields = async (
  id: string,
  name: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<ProductTypeRow | null> => {
  const rows = await exec
    .update(productTypes)
    .set({ name, costUnit, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(productTypes.id, id))
    .returning();
  return rows[0] ? mapProductTypeRow(rows[0]) : null;
};

// Both propagate fns issue TWO updates that must be atomic: if the second update fails after
// the first commits, products and product_categories drift out of sync (a category points at
// a type/costUnit no row in products still uses, or vice versa). `runAtomically` wraps a
// standalone call in `withDbTransaction` while reusing a caller-supplied `exec` so we don't
// open a nested transaction.
export const propagateProductTypeName = (
  oldName: string,
  newName: string,
  exec: DbExecutor = db,
): Promise<void> =>
  runAtomically(exec, async (tx) => {
    await tx.update(products).set({ type: newName }).where(eq(products.type, oldName));
    await tx
      .update(productCategories)
      .set({ type: newName })
      .where(eq(productCategories.type, oldName));
  });

export const propagateProductTypeCostUnit = (
  typeName: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<void> =>
  runAtomically(exec, async (tx) => {
    await tx
      .update(products)
      .set({ costUnit })
      .where(and(eq(products.type, typeName), isNull(products.supplierId)));
    await tx
      .update(productCategories)
      .set({ costUnit })
      .where(eq(productCategories.type, typeName));
  });

export const countProductsForType = async (
  typeName: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const [row] = await exec
    .select({ value: count() })
    .from(products)
    .where(eq(products.type, typeName));
  return row?.value ?? 0;
};

export const countCategoriesForType = async (
  typeName: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const [row] = await exec
    .select({ value: count() })
    .from(productCategories)
    .where(eq(productCategories.type, typeName));
  return row?.value ?? 0;
};

export type DeleteProductTypeResult =
  | { status: 'deleted'; type: ProductTypeCore }
  | { status: 'not_found' }
  | {
      status: 'in_use';
      type: ProductTypeCore;
      productCount: number;
      categoryCount: number;
    };

export const deleteProductTypeIfUnused = (
  id: string,
  exec: DbExecutor = db,
): Promise<DeleteProductTypeResult> =>
  runAtomically(exec, async (tx) => {
    const type = await lockProductTypeById(id, tx);
    if (!type) return { status: 'not_found' };

    const [productCount, categoryCount] = await Promise.all([
      countProductsForType(type.name, tx),
      countCategoriesForType(type.name, tx),
    ]);
    if (productCount > 0 || categoryCount > 0) {
      return { status: 'in_use', type, productCount, categoryCount };
    }

    const deleted = await tx.delete(productTypes).where(eq(productTypes.id, id));
    return (deleted.rowCount ?? 0) > 0 ? { status: 'deleted', type } : { status: 'not_found' };
  });

// ===========================================================================
// Internal product categories
// ===========================================================================

export type InternalCategoryRow = {
  version?: string;
  id: string;
  name: string;
  type: string;
  costUnit: CostUnit;
  createdAt: number | null;
  updatedAt: number | null;
  productCount: number;
  hasLinkedProducts: boolean;
};

type InternalCategorySelectRow = typeof productCategories.$inferSelect & {
  version?: string;
  productCount?: string | number | null;
  hasLinkedProducts?: boolean | null;
};

const mapInternalCategoryRow = (row: InternalCategorySelectRow): InternalCategoryRow => ({
  ...(row.version && { version: row.version }),
  id: row.id,
  name: row.name,
  type: row.type,
  costUnit: row.costUnit,
  createdAt: epochMs(row.createdAt),
  updatedAt: epochMs(row.updatedAt),
  productCount: parseDbNumber(row.productCount, 0),
  hasLinkedProducts: row.hasLinkedProducts ?? false,
});

export const listInternalCategoriesByType = async (
  type: string,
  exec: DbExecutor = db,
): Promise<InternalCategoryRow[]> => {
  const rows = await executeRows<InternalCategorySelectRow>(
    exec,
    sql`SELECT c.id, md5(to_jsonb(c)::text) AS version, c.name, c.type,
              c.cost_unit AS "costUnit",
              c.created_at AS "createdAt", c.updated_at AS "updatedAt",
              COALESCE(p.count, 0) AS "productCount",
              COALESCE(lp.has_linked, false) AS "hasLinkedProducts"
        FROM internal_product_categories c
        LEFT JOIN (
          SELECT category, COUNT(*) AS count
            FROM products
           WHERE type = ${type} AND supplier_id IS NULL
           GROUP BY category
        ) p ON c.name = p.category
        LEFT JOIN (
          SELECT pr.category, true AS has_linked
            FROM products pr
           WHERE pr.type = ${type}
             AND pr.supplier_id IS NULL
             AND EXISTS (${PRODUCT_LINKED_EXISTS_CLAUSE})
           GROUP BY pr.category
        ) lp ON c.name = lp.category
        WHERE c.type = ${type}
        ORDER BY c.name ASC`,
  );
  return rows.map(mapInternalCategoryRow);
};

export const findInternalCategoryById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<{ id: string; name: string; type: string } | null> => {
  const rows = await exec
    .select({
      id: productCategories.id,
      name: productCategories.name,
      type: productCategories.type,
    })
    .from(productCategories)
    .where(eq(productCategories.id, id));
  return rows[0] ?? null;
};

export const findCategoryIdByNameAndType = async (
  name: string,
  type: string,
  exec: DbExecutor = db,
  lock = false,
): Promise<string | null> => {
  const query = exec
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(and(eq(productCategories.name, name), eq(productCategories.type, type)));
  const rows = await (lock ? query.for('share') : query);
  return rows[0]?.id ?? null;
};

export const existsInternalCategoryByNameType = async (
  name: string,
  type: string,
  excludeId: string | null,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const conditions = [
    sql`LOWER(${productCategories.name}) = LOWER(${name})`,
    eq(productCategories.type, type),
  ];
  if (excludeId) conditions.push(ne(productCategories.id, excludeId));
  const rows = await exec
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(and(...conditions))
    .limit(1);
  return rows.length > 0;
};

export const insertInternalCategory = async (
  id: string,
  name: string,
  type: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<InternalCategoryRow> =>
  runAtomically(exec, async (tx) => {
    await lockProductTypeReference(type, tx);
    const rows = await tx
      .insert(productCategories)
      .values({ id, name, type, costUnit })
      .returning();
    return mapInternalCategoryRow(rows[0]);
  });

export const updateInternalCategoryFields = async (
  id: string,
  name: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<InternalCategoryRow | null> => {
  const rows = await exec
    .update(productCategories)
    .set({ name, costUnit, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(productCategories.id, id))
    .returning();
  return rows[0] ? mapInternalCategoryRow(rows[0]) : null;
};

export const propagateCategoryNameToProducts = async (
  oldName: string,
  newName: string,
  type: string,
  costUnit: CostUnit,
  exec: DbExecutor = db,
): Promise<number> => {
  const result = await exec
    .update(products)
    .set({ category: newName, costUnit })
    .where(
      and(eq(products.category, oldName), eq(products.type, type), isNull(products.supplierId)),
    );
  return result.rowCount ?? 0;
};

export const clearProductsCategoryByName = async (
  name: string,
  type: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec
    .update(products)
    .set({ category: null, subcategory: null })
    .where(and(eq(products.category, name), eq(products.type, type), isNull(products.supplierId)));
};

export const deleteInternalCategoryById = async (
  id: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const result = await exec.delete(productCategories).where(eq(productCategories.id, id));
  return (result.rowCount ?? 0) > 0;
};

export const clearProductsCategoryAndDeleteInternalCategory = (
  name: string,
  type: string,
  id: string,
  exec: DbExecutor = db,
): Promise<boolean> =>
  runAtomically(exec, async (tx) => {
    await clearProductsCategoryByName(name, type, tx);
    return deleteInternalCategoryById(id, tx);
  });

export const countProductsForCategory = async (
  name: string,
  type: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const [row] = await exec
    .select({ value: count() })
    .from(products)
    .where(and(eq(products.category, name), eq(products.type, type), isNull(products.supplierId)));
  return row?.value ?? 0;
};

// ===========================================================================
// Internal product subcategories
// ===========================================================================

export type SubcategoryRow = {
  version?: string;
  name: string;
  productCount: number;
  hasLinkedProducts: boolean;
};

export const listInternalSubcategoriesByType = async (
  categoryId: string,
  exec: DbExecutor = db,
): Promise<SubcategoryRow[]> => {
  const rows = await executeRows<{
    version: string;
    name: string;
    productCount: string | number | null;
    hasLinkedProducts: boolean | null;
  }>(
    exec,
    sql`SELECT s.name, md5(to_jsonb(s)::text) AS version,
              COALESCE(p.count, 0) AS "productCount",
              COALESCE(lp.has_linked, false) AS "hasLinkedProducts"
        FROM internal_product_subcategories s
        LEFT JOIN (
          SELECT pr.subcategory, COUNT(*) AS count
            FROM products pr
            JOIN internal_product_categories c
              ON c.name = pr.category AND c.type = pr.type
           WHERE c.id = ${categoryId} AND pr.supplier_id IS NULL
           GROUP BY pr.subcategory
        ) p ON s.name = p.subcategory
        LEFT JOIN (
          SELECT pr.subcategory, true AS has_linked
            FROM products pr
            JOIN internal_product_categories c
              ON c.name = pr.category AND c.type = pr.type
           WHERE c.id = ${categoryId}
             AND pr.supplier_id IS NULL
             AND EXISTS (${PRODUCT_LINKED_EXISTS_CLAUSE})
           GROUP BY pr.subcategory
        ) lp ON s.name = lp.subcategory
        WHERE s.category_id = ${categoryId}
        ORDER BY s.name ASC`,
  );
  return rows.map((row) => ({
    version: row.version,
    name: row.name,
    productCount: parseDbNumber(row.productCount, 0),
    hasLinkedProducts: row.hasLinkedProducts ?? false,
  }));
};

export const existsInternalSubcategoryByNameInCategory = async (
  name: string,
  categoryId: string,
  exec: DbExecutor = db,
): Promise<boolean> => {
  const rows = await exec
    .select({ id: productSubcategories.id })
    .from(productSubcategories)
    .where(
      and(
        eq(productSubcategories.categoryId, categoryId),
        sql`LOWER(${productSubcategories.name}) = LOWER(${name})`,
      ),
    )
    .limit(1);
  return rows.length > 0;
};

export const insertInternalSubcategory = async (
  id: string,
  categoryId: string,
  name: string,
  exec: DbExecutor = db,
): Promise<{ name: string }> => {
  const rows = await exec
    .insert(productSubcategories)
    .values({ id, categoryId, name })
    .returning({ name: productSubcategories.name });
  return rows[0];
};

export const updateInternalSubcategoryName = async (
  categoryId: string,
  oldName: string,
  newName: string,
  exec: DbExecutor = db,
): Promise<{ id: string } | null> => {
  const rows = await exec
    .update(productSubcategories)
    .set({ name: newName, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(
      and(eq(productSubcategories.categoryId, categoryId), eq(productSubcategories.name, oldName)),
    )
    .returning({ id: productSubcategories.id });
  return rows[0] ?? null;
};

export const propagateSubcategoryNameToProducts = async (
  oldName: string,
  newName: string,
  type: string,
  category: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const result = await exec
    .update(products)
    .set({ subcategory: newName })
    .where(
      and(
        eq(products.type, type),
        eq(products.category, category),
        isNull(products.supplierId),
        eq(products.subcategory, oldName),
      ),
    );
  return result.rowCount ?? 0;
};

export const clearProductsSubcategoryByName = async (
  name: string,
  type: string,
  category: string,
  exec: DbExecutor = db,
): Promise<void> => {
  await exec
    .update(products)
    .set({ subcategory: null })
    .where(
      and(
        eq(products.type, type),
        eq(products.category, category),
        isNull(products.supplierId),
        eq(products.subcategory, name),
      ),
    );
};

export const deleteInternalSubcategoryByCategoryAndName = async (
  categoryId: string,
  name: string,
  exec: DbExecutor = db,
): Promise<{ id: string } | null> => {
  const rows = await exec
    .delete(productSubcategories)
    .where(
      and(eq(productSubcategories.categoryId, categoryId), eq(productSubcategories.name, name)),
    )
    .returning({ id: productSubcategories.id });
  return rows[0] ?? null;
};

export const deleteInternalSubcategoryAndClearProducts = (
  categoryId: string,
  name: string,
  type: string,
  category: string,
  exec: DbExecutor = db,
): Promise<{ id: string } | null> =>
  runAtomically(exec, async (tx) => {
    const deleted = await deleteInternalSubcategoryByCategoryAndName(categoryId, name, tx);
    if (!deleted) return null;
    await clearProductsSubcategoryByName(name, type, category, tx);
    return deleted;
  });

export const countProductsForSubcategory = async (
  name: string,
  type: string,
  category: string,
  exec: DbExecutor = db,
): Promise<number> => {
  const [row] = await exec
    .select({ value: count() })
    .from(products)
    .where(
      and(
        eq(products.type, type),
        eq(products.category, category),
        isNull(products.supplierId),
        eq(products.subcategory, name),
      ),
    );
  return row?.value ?? 0;
};

// ===========================================================================
// Cross-domain link checks
// ===========================================================================

// TOCTOU gate for category/subcategory rename and delete. Locks matching internal
// catalog products (`SELECT ... FOR UPDATE`) so concurrent document-item inserts that
// FK-reference those rows wait until this transaction commits or rolls back, then counts
// links across quote/offer/order/invoice item tables. Must be called inside
// `withDbTransaction` — the row locks are released on commit/rollback.
export const checkProductsLinkedToTransactions = async (
  category: string,
  type: string,
  subcategory: string | undefined,
  exec: DbExecutor = db,
): Promise<{ linked: boolean; count: number }> => {
  const subcategoryClause =
    subcategory !== undefined ? sql`AND subcategory = ${subcategory}` : sql``;
  const linkCountSubqueries = sql.join(
    TRANSACTION_ITEM_TABLES.map(
      (t) =>
        sql`SELECT COUNT(*)::bigint AS c FROM ${sql.identifier(t)} WHERE product_id IN (SELECT id FROM matched)`,
    ),
    sql` UNION ALL `,
  );

  const matched = sql`SELECT id FROM products
    WHERE category = ${category} AND type = ${type} AND supplier_id IS NULL
    ${subcategoryClause}`;
  // Acquire the locks in a separate statement. At READ COMMITTED, a combined
  // statement keeps the pre-wait snapshot and can miss the newly committed line.
  await exec.execute(sql`SELECT count(*) FROM (${matched} ORDER BY id FOR UPDATE) locked`);
  const rows = await executeRows<{ total: string | number | null }>(
    exec,
    sql`WITH matched AS MATERIALIZED (${matched})
        SELECT COALESCE(SUM(c), 0)::bigint AS total FROM (${linkCountSubqueries}) sub`,
  );
  const totalLinks = parseDbNumber(rows[0]?.total, 0);

  return { linked: totalLinks > 0, count: totalLinks };
};

// Name-based references span four tables. Serialize catalog writes before the
// first validation read so renames, propagation and case-folded checks agree.
export async function lockCatalog(tx: DbExecutor) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(1128354892, 1)`);
}
export type CatalogKind = 'products' | 'types' | 'categories' | 'subcategories';
export async function catalogRow(
  kind: CatalogKind,
  id: string | undefined,
  tx: DbExecutor,
  name?: string,
  scope?: Record<string, unknown>,
) {
  switch (kind) {
    case 'products': {
      if (!id) return;
      const [row] = await tx
        .select(PRODUCT_COLUMNS)
        .from(products)
        .where(eq(products.id, id))
        .for('update');
      if (!row) return;
      const [supplier] = row.supplierId
        ? await tx
            .select({ name: suppliers.name })
            .from(suppliers)
            .where(eq(suppliers.id, row.supplierId))
        : [];
      return mapProductRow({ ...row, supplierName: supplier?.name });
    }
    case 'types':
      return (await listAllProductTypesWithCounts(tx)).find((r) => r.id === id);
    case 'categories': {
      const category = id && (await findInternalCategoryById(id, tx));
      if (!category) return;
      return (await listInternalCategoriesByType(category.type, tx)).find((r) => r.id === id);
    }
    case 'subcategories': {
      if (id) {
        const [sub] = await tx
          .select()
          .from(productSubcategories)
          .where(eq(productSubcategories.id, id));
        if (!sub) return;
        return (await listInternalSubcategoriesByType(sub.categoryId, tx)).find(
          (r) => r.name === sub.name,
        );
      }
      if (!name || typeof scope?.category !== 'string' || typeof scope.type !== 'string') return;
      const categoryId = await findCategoryIdByNameAndType(
        scope.category.trim(),
        scope.type.trim(),
        tx,
      );
      if (!categoryId) return;
      return (await listInternalSubcategoriesByType(categoryId, tx)).find(
        (r) => r.name === name.trim(),
      );
    }
  }
}
