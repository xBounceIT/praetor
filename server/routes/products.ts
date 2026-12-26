import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type DbExecutor, runAtomically } from '../db/drizzle.ts';
import { requireAction } from '../middleware/actionGuard.ts';
import { authenticateToken, requireAnyPermission } from '../middleware/auth.ts';
import * as productsRepo from '../repositories/productsRepo.ts';
import * as suppliersRepo from '../repositories/suppliersRepo.ts';
import { standardErrorResponses, standardRateLimitedErrorResponses } from '../schemas/common.ts';
import {
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_CODE_MAX_LENGTH,
  PRODUCT_COST_MAX,
  PRODUCT_TYPE_MAX_LENGTH,
  PRODUCT_CATEGORY_MAX_LENGTH,
} from '../utils/catalogLimits.ts';
import { COST_UNITS, type CostUnit } from '../utils/cost-unit.ts';
import { getUniqueViolation, getForeignKeyViolation } from '../utils/db-errors.ts';
import { roundCurrency } from '../utils/invoice-math.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import { PRODUCT_LIST_PERMISSIONS } from '../utils/permissions.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  parseBooleanField,
  parseLocalizedNonNegativeNumber,
  requireNonEmptyString,
  validateEnum,
} from '../utils/validation.ts';
import {
  catalogWrite,
  rejectCatalog,
  invalidCatalog,
  catalogQuery,
  mutationHeaders,
} from './catalog-write.ts';

const INTERNAL_CATEGORY_NAME_UNIQUE_INDEX = 'internal_product_categories_name_type_key';
const INTERNAL_CATEGORY_NAME_CONFLICT_MESSAGE =
  'Category with this name already exists for this type';
const PRODUCT_TYPE_NAME_UNIQUE_INDEX = 'product_types_name_unique';
const PRODUCT_TYPE_NAME_CONFLICT_MESSAGE = 'Product type with this name already exists';

const isInternalCategoryNameConflict = (error: unknown): boolean =>
  getUniqueViolation(error)?.constraint === INTERNAL_CATEGORY_NAME_UNIQUE_INDEX;

const isProductTypeNameConflict = (error: unknown): boolean =>
  getUniqueViolation(error)?.constraint === PRODUCT_TYPE_NAME_UNIQUE_INDEX;

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const productSchema = {
  type: 'object',
  properties: {
    version: { type: 'string' },
    id: { type: 'string' },
    name: { type: 'string' },
    productCode: { type: 'string' },
    description: { type: ['string', 'null'] },
    costo: { type: 'number' },
    molPercentage: { type: 'number' },
    costUnit: { type: 'string', enum: COST_UNITS },
    category: { type: ['string', 'null'] },
    subcategory: { type: ['string', 'null'] },
    type: { type: 'string' },
    supplierId: { type: ['string', 'null'] },
    supplierName: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    createdAt: { type: ['number', 'null'] },
  },
  required: ['id', 'name', 'productCode', 'costo', 'molPercentage', 'costUnit', 'type'],
} as const;

const typeNameSchema = { type: 'string', maxLength: PRODUCT_TYPE_MAX_LENGTH } as const;
const categoryNameSchema = { type: 'string', maxLength: PRODUCT_CATEGORY_MAX_LENGTH } as const;

const catalogCategorySchema = {
  ...categoryNameSchema,
  description:
    'For internal products, a nonempty category must be registered for the product type.',
} as const;

const catalogMolSchema = {
  type: 'number',
  description:
    'Rounded half up to two decimals before validation. Must then be greater than 0 and less than 100.',
} as const;

const parseCatalogMol = (input: unknown) => {
  const result = parseLocalizedNonNegativeNumber(input, 'molPercentage');
  if (!result.ok) return result;
  const value = roundCurrency(result.value);
  if (!(value > 0 && value < 100)) {
    return {
      ok: false,
      message:
        'molPercentage must be greater than 0 and less than 100 after rounding to two decimals',
    } as const;
  }
  return { ok: true, value } as const;
};

const parseCatalogCost = (input: unknown) => {
  const result = parseLocalizedNonNegativeNumber(input, 'costo');
  if (!result.ok) return result;
  const value = roundCurrency(result.value);
  if (value > PRODUCT_COST_MAX) {
    return {
      ok: false,
      message: `costo must not exceed ${PRODUCT_COST_MAX} after rounding`,
    } as const;
  }
  return { ok: true, value } as const;
};

const productFields = {
  name: { type: 'string', maxLength: PRODUCT_NAME_MAX_LENGTH },
  productCode: { type: 'string', maxLength: PRODUCT_CODE_MAX_LENGTH },
  description: { type: 'string' },
  costo: {
    type: 'number',
    minimum: 0,
    description: `Maximum ${PRODUCT_COST_MAX} after rounding half up to two decimals.`,
  },
  molPercentage: catalogMolSchema,
  category: catalogCategorySchema,
  subcategory: categoryNameSchema,
  type: typeNameSchema,
  supplierId: { type: 'string' },
  costUnit: { type: 'string', enum: COST_UNITS },
} as const;

const productCreateBodySchema = {
  type: 'object',
  properties: productFields,
  required: ['name', 'productCode', 'costo', 'molPercentage', 'type'],
} as const;

const productUpdateBodySchema = {
  type: 'object',
  properties: { ...productFields, isDisabled: { type: 'boolean' } },
} as const;

// Validates `typeName` is a non-empty string that matches a registered product_type row.
// Returns the row's costUnit so callers don't need a follow-up lookup.
const requireValidType = async (
  typeName: unknown,
  tx?: DbExecutor,
): Promise<{ ok: true; value: string; costUnit: CostUnit } | { ok: false; message: string }> => {
  const r = requireNonEmptyString(typeName, 'type');
  if (!r.ok) return r;
  const costUnit = await productsRepo.findProductTypeByName(r.value, tx);
  if (costUnit === null) {
    return {
      ok: false,
      message: `Invalid type "${r.value}". Type must be a registered product type.`,
    };
  }
  return { ok: true, value: r.value, costUnit };
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  fastify.addHook('onRequest', authenticateToken);

  // GET / - List all products
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        requireAnyPermission(...PRODUCT_LIST_PERMISSIONS),
      ],
      schema: {
        tags: ['products'],
        summary: 'List products',
        response: {
          200: { type: 'array', items: productSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (_request: FastifyRequest, _reply: FastifyReply) => {
      return await productsRepo.listAllProducts();
    },
  );

  // POST / - Create product
  fastify.post(
    '/',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.create')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        summary: 'Create product',
        body: productCreateBodySchema,
        response: {
          201: productSchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('products', async (request, tx, audit) => {
      const {
        name,
        productCode,
        description,
        costo,
        molPercentage,
        category,
        subcategory,
        type,
        supplierId,
        costUnit,
      } = request.body as {
        name: unknown;
        productCode: unknown;
        description: unknown;
        costo: unknown;
        molPercentage: unknown;
        category: unknown;
        subcategory: unknown;
        type: unknown;
        supplierId: unknown;
        costUnit: unknown;
      };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return invalidCatalog(nameResult.message);

      const productCodeResult = requireNonEmptyString(productCode, 'productCode');
      if (!productCodeResult.ok) return invalidCatalog(productCodeResult.message);

      if (!/^[a-zA-Z0-9_-]+$/.test(productCodeResult.value)) {
        return invalidCatalog(
          'Product code can only contain letters, numbers, underscores, and hyphens',
        );
      }

      const [nameTaken, codeTaken] = await Promise.all([
        productsRepo.existsProductByName(nameResult.value, null, tx),
        productsRepo.existsProductByCode(productCodeResult.value, null, tx),
      ]);
      if (nameTaken) return invalidCatalog('Product name must be unique');
      if (codeTaken) return invalidCatalog('Product code must be unique');

      if (costo === undefined || costo === null || costo === '') {
        return invalidCatalog('costo is required');
      }
      const costoResult = parseCatalogCost(costo);
      if (!costoResult.ok) return invalidCatalog(costoResult.message);

      if (molPercentage === undefined || molPercentage === null || molPercentage === '') {
        return invalidCatalog('molPercentage is required');
      }
      const molPercentageResult = parseCatalogMol(molPercentage);
      if (!molPercentageResult.ok) return invalidCatalog(molPercentageResult.message);

      if (type === undefined || type === null || type === '') {
        return invalidCatalog('type is required');
      }
      const typeResult = await requireValidType(type, tx);
      if (!typeResult.ok) return invalidCatalog(typeResult.message);

      // Internal products always derive their unit from type.
      // External products keep their explicitly configured unit.
      let expectedCostUnit: CostUnit = typeResult.costUnit;
      if (supplierId) {
        const costUnitResult = validateEnum(costUnit, COST_UNITS, 'costUnit');
        if (costUnitResult.ok) expectedCostUnit = costUnitResult.value;
      }

      const id = generatePrefixedId('p');
      const created = await productsRepo.insertProduct(
        {
          id,
          name: nameResult.value,
          productCode: productCodeResult.value,
          description: (description as string | null) || null,
          costo: costoResult.value,
          molPercentage: molPercentageResult.value,
          costUnit: expectedCostUnit,
          category: (category as string | null) || null,
          subcategory: (subcategory as string | null) || null,
          type: typeResult.value,
          supplierId: (supplierId as string | null) || null,
        },
        tx,
      );

      if (supplierId) {
        created.supplierName = await suppliersRepo.findNameById(supplierId as string, tx);
      }

      audit({
        request,
        action: 'product.created',
        entityType: 'product',
        entityId: id,
        details: {
          targetLabel: created.name,
          secondaryLabel: created.productCode,
        },
      });
      return created;
    }),
  );

  // PUT /:id - Update product
  fastify.put(
    '/:id',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.update')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Update product',
        params: idParamSchema,
        body: productUpdateBodySchema,
        response: {
          200: productSchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('products', async (request, tx, audit) => {
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as {
        name?: unknown;
        productCode?: unknown;
        description?: unknown;
        costo?: unknown;
        molPercentage?: unknown;
        category?: unknown;
        subcategory?: unknown;
        type?: unknown;
        supplierId?: unknown;
        costUnit?: unknown;
        isDisabled?: unknown;
      };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      const fields: productsRepo.ProductUpdateFields = {};

      let validatedName: string | null = null;
      if (body.name !== undefined) {
        const nameResult = requireNonEmptyString(body.name, 'name');
        if (!nameResult.ok) return invalidCatalog(nameResult.message);
        validatedName = nameResult.value;
      }

      let validatedProductCode: string | null = null;
      if (body.productCode !== undefined) {
        const productCodeResult = requireNonEmptyString(body.productCode, 'productCode');
        if (!productCodeResult.ok) return invalidCatalog(productCodeResult.message);

        if (!/^[a-zA-Z0-9_-]+$/.test(productCodeResult.value)) {
          return invalidCatalog(
            'Product code can only contain letters, numbers, underscores, and hyphens',
          );
        }
        validatedProductCode = productCodeResult.value;
      }

      const [nameTaken, codeTaken] = await Promise.all([
        validatedName !== null
          ? productsRepo.existsProductByName(validatedName, idResult.value, tx)
          : Promise.resolve(false),
        validatedProductCode !== null
          ? productsRepo.existsProductByCode(validatedProductCode, idResult.value, tx)
          : Promise.resolve(false),
      ]);
      if (nameTaken) return invalidCatalog('Product name must be unique');
      if (codeTaken) return invalidCatalog('Product code must be unique');

      if (validatedName !== null) fields.name = validatedName;
      if (validatedProductCode !== null) fields.productCode = validatedProductCode;

      if (body.description !== undefined) {
        fields.description = (body.description as string | null) || null;
      }

      if (body.costo !== undefined) {
        const costoResult = parseCatalogCost(body.costo);
        if (!costoResult.ok) return invalidCatalog(costoResult.message);
        fields.costo = costoResult.value;
      }

      if (body.molPercentage !== undefined) {
        const molPercentageResult = parseCatalogMol(body.molPercentage);
        if (!molPercentageResult.ok) return invalidCatalog(molPercentageResult.message);
        fields.molPercentage = molPercentageResult.value;
      }

      // currentProduct is only needed when we have to recompute cost_unit or default
      // supplier-related fields. For pure name/productCode/description/costo/molPercentage/
      // isDisabled updates, the row's existence is implicitly checked by updateProductDynamic.
      const needsCurrentProduct =
        body.type !== undefined ||
        body.category !== undefined ||
        body.supplierId !== undefined ||
        body.costUnit !== undefined;

      let updatedType: string | null = null;
      let typeCostUnit: CostUnit | null = null;
      let updatedSupplierId: string | null = null;

      if (needsCurrentProduct) {
        const currentProduct = await productsRepo.findProductCoreById(idResult.value, tx);
        if (!currentProduct) {
          return rejectCatalog({
            statusCode: 404,
            message: 'Product not found',
            action: 'product.update.not_found',
            entityType: 'product',
            entityId: idResult.value,
          });
        }
        updatedType = currentProduct.type;
        updatedSupplierId = currentProduct.supplierId;
      }

      if (body.supplierId !== undefined) {
        updatedSupplierId = body.supplierId ? (body.supplierId as string) : null;
        fields.supplierId = updatedSupplierId;
      }

      if (body.type !== undefined) {
        const typeResult = await requireValidType(body.type, tx);
        if (!typeResult.ok) return invalidCatalog(typeResult.message);
        fields.type = typeResult.value;
        updatedType = typeResult.value;
        typeCostUnit = typeResult.costUnit;
      }

      if (body.category !== undefined) {
        fields.category = (body.category as string | null) || null;
      }

      if (body.subcategory !== undefined) {
        fields.subcategory = (body.subcategory as string | null) || null;
      }

      // Internal products always derive their unit from type. External products keep
      // an explicitly configurable unit.
      const isExternal = updatedSupplierId !== null;
      const costUnitRelevantFieldsChanged =
        body.type !== undefined || body.category !== undefined || body.supplierId !== undefined;

      if (!isExternal && costUnitRelevantFieldsChanged && updatedType) {
        fields.costUnit = typeCostUnit ?? (await productsRepo.getCostUnitForType(updatedType, tx));
      } else if (isExternal && body.costUnit !== undefined) {
        const costUnitResult = validateEnum(body.costUnit, COST_UNITS, 'costUnit');
        if (!costUnitResult.ok) return invalidCatalog(costUnitResult.message);
        fields.costUnit = costUnitResult.value;
      }

      const isDisabledResult = parseBooleanField(body, 'isDisabled');
      if (!isDisabledResult.ok) return invalidCatalog(isDisabledResult.message);
      if (isDisabledResult.value !== undefined) {
        fields.isDisabled = isDisabledResult.value;
      }

      const product =
        Object.keys(fields).length === 0
          ? await productsRepo.findProductById(idResult.value, tx)
          : await productsRepo.updateProductDynamic(idResult.value, fields, tx);

      if (!product) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Product not found',
          action: 'product.update.not_found',
          entityType: 'product',
          entityId: idResult.value,
        });
      }

      if (product.supplierId) {
        product.supplierName = await suppliersRepo.findNameById(product.supplierId, tx);
      }

      const changedFields = [
        body.name !== undefined ? 'name' : null,
        body.productCode !== undefined ? 'productCode' : null,
        body.description !== undefined ? 'description' : null,
        body.costo !== undefined ? 'costo' : null,
        body.molPercentage !== undefined ? 'molPercentage' : null,
        body.category !== undefined ? 'category' : null,
        body.subcategory !== undefined ? 'subcategory' : null,
        body.type !== undefined ? 'type' : null,
        body.costUnit !== undefined ? 'costUnit' : null,
        isDisabledResult.value !== undefined ? 'isDisabled' : null,
        body.supplierId !== undefined ? 'supplierId' : null,
      ].filter((field): field is string => field !== null);

      let action = 'product.updated';
      if (changedFields.length === 1 && changedFields[0] === 'isDisabled') {
        action = isDisabledResult.value ? 'product.disabled' : 'product.enabled';
      }

      audit({
        request,
        action,
        entityType: 'product',
        entityId: idResult.value,
        details: {
          targetLabel: product.name,
          secondaryLabel: product.productCode,
        },
      });
      return product;
    }),
  );

  // DELETE /:id - Delete product
  fastify.delete(
    '/:id',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.delete')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Delete product',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('products', async (request, tx, audit) => {
      const { id } = request.params as unknown as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      let deleted;
      try {
        deleted = await productsRepo.deleteProductById(idResult.value, tx);
      } catch (error) {
        if (getForeignKeyViolation(error))
          return rejectCatalog({
            statusCode: 409,
            message: 'Product is in use',
            action: 'product.delete.conflict',
          });
        throw error;
      }

      if (!deleted) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Product not found',
          action: 'product.delete.not_found',
          entityType: 'product',
          entityId: idResult.value,
        });
      }

      audit({
        request,
        action: 'product.deleted',
        entityType: 'product',
        entityId: idResult.value,
        details: {
          targetLabel: deleted.name,
          secondaryLabel: deleted.productCode,
        },
      });
      return null;
    }),
  );

  const categorySchema = {
    type: 'object',
    properties: {
      version: { type: 'string' },
      id: { type: 'string' },
      name: { type: 'string' },
      type: { type: 'string' },
      costUnit: { type: 'string', enum: COST_UNITS },
      createdAt: { type: 'number' },
      updatedAt: { type: 'number' },
      productCount: { type: 'number' },
      hasLinkedProducts: { type: 'boolean' },
    },
    required: ['id', 'name', 'type', 'costUnit', 'hasLinkedProducts'],
  } as const;

  const subcategorySchema = {
    type: 'object',
    properties: {
      version: { type: 'string' },
      name: { type: 'string' },
      productCount: { type: 'number' },
      hasLinkedProducts: { type: 'boolean' },
    },
    required: ['name', 'productCount', 'hasLinkedProducts'],
  } as const;

  // GET /internal-categories - List internal product categories by type
  fastify.get(
    '/internal-categories',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.view')],
      schema: {
        tags: ['products'],
        summary: 'List internal product categories by type',
        querystring: {
          type: 'object',
          properties: {
            type: { type: 'string' },
          },
          required: ['type'],
        },
        response: {
          200: { type: 'array', items: categorySchema },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { type } = request.query as { type: string };

      const typeResult = await requireValidType(type);
      if (!typeResult.ok) return badRequest(reply, typeResult.message);

      return await productsRepo.listInternalCategoriesByType(typeResult.value);
    },
  );

  // POST /internal-categories - Create internal category
  fastify.post(
    '/internal-categories',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.create')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        summary: 'Create internal product category',
        body: {
          type: 'object',
          properties: {
            name: categoryNameSchema,
            type: typeNameSchema,
          },
          required: ['name', 'type'],
        },
        response: {
          201: categorySchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('categories', async (request, tx, audit) => {
      const { name, type } = request.body as {
        name: unknown;
        type: unknown;
      };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return invalidCatalog(nameResult.message);

      const typeResult = await requireValidType(type, tx);
      if (!typeResult.ok) return invalidCatalog(typeResult.message);

      if (
        await productsRepo.existsInternalCategoryByNameType(
          nameResult.value,
          typeResult.value,
          null,
          tx,
        )
      ) {
        return invalidCatalog(INTERNAL_CATEGORY_NAME_CONFLICT_MESSAGE);
      }

      const id = generatePrefixedId('ipc');
      let created: productsRepo.InternalCategoryRow;
      try {
        created = await productsRepo.insertInternalCategory(
          id,
          nameResult.value,
          typeResult.value,
          typeResult.costUnit,
          tx,
        );
      } catch (error) {
        if (isInternalCategoryNameConflict(error)) {
          return invalidCatalog(INTERNAL_CATEGORY_NAME_CONFLICT_MESSAGE);
        }
        throw error;
      }

      audit({
        request,
        action: 'internal_category.created',
        entityType: 'internal_product_category',
        entityId: id,
        details: {
          targetLabel: nameResult.value,
          secondaryLabel: typeResult.value,
        },
      });

      return created;
    }),
  );

  // PUT /internal-categories/:id - Update internal category
  fastify.put(
    '/internal-categories/:id',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.update')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Update internal product category',
        params: idParamSchema,
        body: {
          type: 'object',
          properties: {
            name: categoryNameSchema,
          },
        },
        response: {
          200: categorySchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('categories', async (request, tx, audit) => {
      const { id } = request.params as { id: string };
      const body = request.body as { name?: unknown };

      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      const current = await productsRepo.findInternalCategoryById(idResult.value, tx);
      if (!current) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_category.update.not_found',
          entityType: 'product_category',
          entityId: idResult.value,
        });
      }

      let newName = current.name;
      if (body.name !== undefined) {
        const nameResult = requireNonEmptyString(body.name, 'name');
        if (!nameResult.ok) return invalidCatalog(nameResult.message);
        newName = nameResult.value;
      }

      const isRename = newName !== current.name;
      const [expectedCostUnit, nameTaken] = await Promise.all([
        productsRepo.getCostUnitForType(current.type, tx),
        isRename
          ? productsRepo.existsInternalCategoryByNameType(newName, current.type, idResult.value, tx)
          : Promise.resolve(false),
      ]);
      if (nameTaken) {
        return invalidCatalog(INTERNAL_CATEGORY_NAME_CONFLICT_MESSAGE);
      }

      // Linked-transaction check + rename must share one transaction and lock matched
      // product rows so a concurrent document line cannot attach between check and mutate.
      type CategoryUpdateOutcome =
        | { ok: true; row: productsRepo.InternalCategoryRow }
        | { ok: false; reason: 'not_found' }
        | { ok: false; reason: 'linked'; linkedCount: number };

      let outcome: CategoryUpdateOutcome;
      try {
        outcome = await runAtomically(tx, async (tx): Promise<CategoryUpdateOutcome> => {
          if (isRename) {
            const linkedCheck = await productsRepo.checkProductsLinkedToTransactions(
              current.name,
              current.type,
              undefined,
              tx,
            );
            if (linkedCheck.linked) {
              return { ok: false, reason: 'linked', linkedCount: linkedCheck.count };
            }
          }
          const row = await productsRepo.updateInternalCategoryFields(
            idResult.value,
            newName,
            expectedCostUnit,
            tx,
          );
          if (!row) return { ok: false, reason: 'not_found' };
          if (isRename) {
            await productsRepo.propagateCategoryNameToProducts(
              current.name,
              newName,
              current.type,
              expectedCostUnit,
              tx,
            );
          }
          return { ok: true, row };
        });
      } catch (error) {
        if (isInternalCategoryNameConflict(error)) {
          return invalidCatalog(INTERNAL_CATEGORY_NAME_CONFLICT_MESSAGE);
        }
        throw error;
      }

      if (!outcome.ok && outcome.reason === 'linked') {
        return rejectCatalog({
          statusCode: 409,
          message: 'Cannot rename category',
          action: 'product_category.update.conflict',
          entityType: 'product_category',
          entityId: idResult.value,
          details: {
            targetLabel: current.name,
            secondaryLabel: 'linked_to_transactions',
            counts: { products: outcome.linkedCount },
          },
          extraBody: {
            message: `Category "${current.name}" has ${outcome.linkedCount} product(s) linked to transactions. Rename would affect historical records.`,
            linkedCount: outcome.linkedCount,
          },
        });
      }

      if (!outcome.ok) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_category.update.not_found',
          entityType: 'product_category',
          entityId: idResult.value,
        });
      }

      const updated = outcome.row;

      audit({
        request,
        action: 'internal_category.updated',
        entityType: 'internal_product_category',
        entityId: idResult.value,
        details: {
          targetLabel: newName,
          secondaryLabel: current.type,
        },
      });

      // Count after propagation: `products.category` is free-form (no FK to
      // internal_product_categories), so the propagation rowcount alone can under-report
      // when pre-existing rows already used `newName`.
      const productCount = await productsRepo.countProductsForCategory(newName, current.type, tx);

      return {
        ...updated,
        productCount,
        hasLinkedProducts: false, // Rename only succeeds if no products were linked
      };
    }),
  );

  // DELETE /internal-categories/:id - Delete internal category
  fastify.delete(
    '/internal-categories/:id',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.delete')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Delete internal product category',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('categories', async (request, tx, audit) => {
      const { id } = request.params as { id: string };

      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      const category = await productsRepo.findInternalCategoryById(idResult.value, tx);
      if (!category) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_category.delete.not_found',
          entityType: 'product_category',
          entityId: idResult.value,
        });
      }
      const { name, type } = category;

      type CategoryDeleteOutcome =
        | { ok: true }
        | { ok: false; reason: 'linked'; linkedCount: number };

      const outcome = await runAtomically(tx, async (tx): Promise<CategoryDeleteOutcome> => {
        const linkedCheck = await productsRepo.checkProductsLinkedToTransactions(
          name,
          type,
          undefined,
          tx,
        );
        if (linkedCheck.linked) {
          return { ok: false, reason: 'linked', linkedCount: linkedCheck.count };
        }
        await productsRepo.clearProductsCategoryAndDeleteInternalCategory(
          name,
          type,
          idResult.value,
          tx,
        );
        return { ok: true };
      });

      if (!outcome.ok) {
        return rejectCatalog({
          statusCode: 409,
          message: `Cannot delete category "${name}" because ${outcome.linkedCount} product(s) are linked to offers, orders, or invoices`,
          action: 'product_category.delete.conflict',
          entityType: 'product_category',
          entityId: idResult.value,
          details: {
            targetLabel: name,
            secondaryLabel: 'linked_to_transactions',
            counts: { products: outcome.linkedCount },
          },
        });
      }

      audit({
        request,
        action: 'internal_category.deleted',
        entityType: 'internal_product_category',
        entityId: idResult.value,
        details: {
          targetLabel: name,
          secondaryLabel: type,
        },
      });

      return null;
    }),
  );

  // GET /internal-subcategories - List internal subcategories by type and category
  fastify.get(
    '/internal-subcategories',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.view')],
      schema: {
        tags: ['products'],
        summary: 'List internal product subcategories',
        querystring: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            category: { type: 'string' },
          },
          required: ['type', 'category'],
        },
        response: {
          200: { type: 'array', items: subcategorySchema },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { type, category } = request.query as { type: string; category: string };

      const typeResult = await requireValidType(type);
      if (!typeResult.ok) return badRequest(reply, typeResult.message);

      const categoryResult = requireNonEmptyString(category, 'category');
      if (!categoryResult.ok) return badRequest(reply, categoryResult.message);

      const categoryId = await productsRepo.findCategoryIdByNameAndType(
        categoryResult.value,
        typeResult.value,
      );
      if (!categoryId) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Category not found',
          action: 'product_subcategory.list.not_found',
          entityType: 'product_category',
          entityId: typeResult.value,
        });
      }

      return await productsRepo.listInternalSubcategoriesByType(categoryId);
    },
  );

  // POST /internal-subcategories - Create internal subcategory
  fastify.post(
    '/internal-subcategories',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.create')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        summary: 'Create internal product subcategory',
        body: {
          type: 'object',
          properties: {
            name: categoryNameSchema,
            type: typeNameSchema,
            category: categoryNameSchema,
          },
          required: ['name', 'type', 'category'],
        },
        response: {
          201: subcategorySchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('subcategories', async (request, tx, audit) => {
      const { name, type, category } = request.body as {
        name: unknown;
        type: unknown;
        category: unknown;
      };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return invalidCatalog(nameResult.message);

      const typeResult = await requireValidType(type, tx);
      if (!typeResult.ok) return invalidCatalog(typeResult.message);

      const categoryResult = requireNonEmptyString(category, 'category');
      if (!categoryResult.ok) return invalidCatalog(categoryResult.message);

      const categoryId = await productsRepo.findCategoryIdByNameAndType(
        categoryResult.value,
        typeResult.value,
        tx,
      );
      if (!categoryId) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_subcategory.create.not_found',
          entityType: 'product_category',
          entityId: typeResult.value,
        });
      }

      if (
        await productsRepo.existsInternalSubcategoryByNameInCategory(
          nameResult.value,
          categoryId,
          tx,
        )
      ) {
        return invalidCatalog('Subcategory with this name already exists for this category');
      }

      const id = generatePrefixedId('ips');
      const created = await productsRepo.insertInternalSubcategory(
        id,
        categoryId,
        nameResult.value,
        tx,
      );

      audit({
        request,
        action: 'internal_subcategory.created',
        entityType: 'internal_product_subcategory',
        entityId: id,
        details: {
          targetLabel: nameResult.value,
          secondaryLabel: categoryResult.value,
        },
      });

      return {
        name: created.name,
        productCount: 0,
        hasLinkedProducts: false,
      };
    }),
  );

  // PUT /internal-subcategories/:name - Rename internal subcategory
  fastify.put(
    '/internal-subcategories/:name',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.update')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Rename internal product subcategory',
        params: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
        body: {
          type: 'object',
          properties: {
            newName: categoryNameSchema,
            type: typeNameSchema,
            category: categoryNameSchema,
          },
          required: ['newName', 'type', 'category'],
        },
        response: {
          200: subcategorySchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('subcategories', async (request, tx, audit) => {
      const { name } = request.params as { name: string };
      const body = request.body as { newName: unknown; type: unknown; category: unknown };

      const oldNameResult = requireNonEmptyString(name, 'name');
      if (!oldNameResult.ok) return invalidCatalog(oldNameResult.message);

      const newNameResult = requireNonEmptyString(body.newName, 'newName');
      if (!newNameResult.ok) return invalidCatalog(newNameResult.message);

      const typeResult = await requireValidType(body.type, tx);
      if (!typeResult.ok) return invalidCatalog(typeResult.message);

      const categoryResult = requireNonEmptyString(body.category, 'category');
      if (!categoryResult.ok) return invalidCatalog(categoryResult.message);

      const categoryId = await productsRepo.findCategoryIdByNameAndType(
        categoryResult.value,
        typeResult.value,
        tx,
      );
      if (!categoryId) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_subcategory.update.not_found',
          entityType: 'product_category',
          entityId: typeResult.value,
        });
      }

      if (oldNameResult.value.toLowerCase() !== newNameResult.value.toLowerCase()) {
        if (
          await productsRepo.existsInternalSubcategoryByNameInCategory(
            newNameResult.value,
            categoryId,
            tx,
          )
        ) {
          return invalidCatalog('Subcategory with this name already exists for this category');
        }
      }

      // Block rename when products are already linked - preserves historical references.
      // Check + rename share one transaction and lock matched product rows so a concurrent
      // document line cannot attach between the gate and the mutation.
      type SubcategoryRenameOutcome =
        | { ok: true; subId: string }
        | { ok: false; reason: 'not_found' }
        | { ok: false; reason: 'linked'; linkedCount: number };

      const outcome = await runAtomically(tx, async (tx): Promise<SubcategoryRenameOutcome> => {
        const linkedCheck = await productsRepo.checkProductsLinkedToTransactions(
          categoryResult.value,
          typeResult.value,
          oldNameResult.value,
          tx,
        );
        if (linkedCheck.linked) {
          return { ok: false, reason: 'linked', linkedCount: linkedCheck.count };
        }
        const sub = await productsRepo.updateInternalSubcategoryName(
          categoryId,
          oldNameResult.value,
          newNameResult.value,
          tx,
        );
        if (!sub) return { ok: false, reason: 'not_found' };
        await productsRepo.propagateSubcategoryNameToProducts(
          oldNameResult.value,
          newNameResult.value,
          typeResult.value,
          categoryResult.value,
          tx,
        );
        return { ok: true, subId: sub.id };
      });

      if (!outcome.ok && outcome.reason === 'linked') {
        return rejectCatalog({
          statusCode: 409,
          message: 'Cannot rename subcategory',
          action: 'product_subcategory.update.conflict',
          entityType: 'product_subcategory',
          entityId: oldNameResult.value,
          details: {
            targetLabel: oldNameResult.value,
            secondaryLabel: 'linked_to_transactions',
            counts: { products: outcome.linkedCount },
          },
          extraBody: {
            message: `Subcategory "${oldNameResult.value}" has ${outcome.linkedCount} product(s) linked to transactions. Rename would affect historical records.`,
            linkedCount: outcome.linkedCount,
          },
        });
      }

      if (!outcome.ok) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Subcategory not found',
          action: 'product_subcategory.update.not_found',
          entityType: 'product_subcategory',
          entityId: oldNameResult.value,
        });
      }

      audit({
        request,
        action: 'internal_subcategory.renamed',
        entityType: 'internal_product_subcategory',
        entityId: outcome.subId,
        details: {
          targetLabel: newNameResult.value,
          secondaryLabel: `From: ${oldNameResult.value}`,
        },
      });

      // Count after propagation: `products.subcategory` is free-form (no FK to
      // internal_product_subcategories), so the propagation rowcount alone can under-report
      // when pre-existing rows already used `newName`.
      const productCount = await productsRepo.countProductsForSubcategory(
        newNameResult.value,
        typeResult.value,
        categoryResult.value,
        tx,
      );

      return {
        name: newNameResult.value,
        productCount,
        hasLinkedProducts: false, // Rename only succeeds if no products were linked to transactions
      };
    }),
  );

  // DELETE /internal-subcategories/:name - Delete internal subcategory
  fastify.delete(
    '/internal-subcategories/:name',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.delete')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        summary: 'Delete internal product subcategory',
        params: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
        querystring: {
          type: 'object',
          properties: {
            ...catalogQuery.properties,
            type: { type: 'string' },
            category: { type: 'string' },
          },
          required: ['type', 'category'],
        },
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('subcategories', async (request, tx, audit) => {
      const { name } = request.params as { name: string };
      const { type, category } = request.query as { type: string; category: string };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return invalidCatalog(nameResult.message);

      const typeResult = await requireValidType(type, tx);
      if (!typeResult.ok) return invalidCatalog(typeResult.message);

      const categoryResult = requireNonEmptyString(category, 'category');
      if (!categoryResult.ok) return invalidCatalog(categoryResult.message);

      const categoryId = await productsRepo.findCategoryIdByNameAndType(
        categoryResult.value,
        typeResult.value,
        tx,
      );
      if (!categoryId) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Category not found',
          action: 'product_subcategory.delete.not_found',
          entityType: 'product_category',
          entityId: typeResult.value,
        });
      }

      type SubcategoryDeleteOutcome =
        | { ok: true; subId: string }
        | { ok: false; reason: 'not_found' }
        | { ok: false; reason: 'linked'; linkedCount: number };

      const outcome = await runAtomically(tx, async (tx): Promise<SubcategoryDeleteOutcome> => {
        const linkedCheck = await productsRepo.checkProductsLinkedToTransactions(
          categoryResult.value,
          typeResult.value,
          nameResult.value,
          tx,
        );
        if (linkedCheck.linked) {
          return { ok: false, reason: 'linked', linkedCount: linkedCheck.count };
        }
        const subDeleted = await productsRepo.deleteInternalSubcategoryAndClearProducts(
          categoryId,
          nameResult.value,
          typeResult.value,
          categoryResult.value,
          tx,
        );
        if (!subDeleted) return { ok: false, reason: 'not_found' };
        return { ok: true, subId: subDeleted.id };
      });

      if (!outcome.ok && outcome.reason === 'linked') {
        return rejectCatalog({
          statusCode: 409,
          message: `Cannot delete subcategory "${nameResult.value}" because ${outcome.linkedCount} product(s) are linked to offers, orders, or invoices`,
          action: 'product_subcategory.delete.conflict',
          entityType: 'product_subcategory',
          entityId: nameResult.value,
          details: {
            targetLabel: nameResult.value,
            secondaryLabel: 'linked_to_transactions',
            counts: { products: outcome.linkedCount },
          },
        });
      }

      if (!outcome.ok) {
        return rejectCatalog({
          statusCode: 404,
          message: 'Subcategory not found',
          action: 'product_subcategory.delete.not_found',
          entityType: 'product_subcategory',
          entityId: nameResult.value,
        });
      }

      audit({
        request,
        action: 'internal_subcategory.deleted',
        entityType: 'internal_product_subcategory',
        entityId: outcome.subId,
        details: {
          targetLabel: nameResult.value,
          secondaryLabel: categoryResult.value,
        },
      });

      return null;
    }),
  );

  const productTypeSchema = {
    type: 'object',
    properties: {
      version: { type: 'string' },
      id: { type: 'string' },
      name: { type: 'string' },
      costUnit: { type: 'string', enum: COST_UNITS },
      createdAt: { type: 'number' },
      updatedAt: { type: 'number' },
      productCount: { type: 'number' },
      categoryCount: { type: 'number' },
    },
    required: ['id', 'name', 'costUnit'],
  } as const;

  // GET /internal-types - List all product types
  fastify.get(
    '/internal-types',
    {
      onRequest: [requireAnyPermission('catalog.internal_listing.view')],
      schema: {
        tags: ['products'],
        summary: 'List all product types',
        response: {
          200: { type: 'array', items: productTypeSchema },
          ...standardErrorResponses,
        },
      },
    },
    async (_request: FastifyRequest, _reply: FastifyReply) => {
      return await productsRepo.listAllProductTypesWithCounts();
    },
  );

  // POST /internal-types - Create a new product type
  fastify.post(
    '/internal-types',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.create')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        summary: 'Create a new product type',
        body: {
          type: 'object',
          properties: {
            name: typeNameSchema,
            costUnit: { type: 'string', enum: COST_UNITS },
          },
          required: ['name', 'costUnit'],
        },
        response: {
          201: productTypeSchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('types', async (request, tx, audit) => {
      const { name, costUnit } = request.body as {
        name: unknown;
        costUnit: unknown;
      };

      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return invalidCatalog(nameResult.message);

      const costUnitResult = validateEnum(costUnit, COST_UNITS, 'costUnit');
      if (!costUnitResult.ok) return invalidCatalog(costUnitResult.message);

      if (await productsRepo.existsProductTypeByName(nameResult.value, null, tx)) {
        return invalidCatalog(PRODUCT_TYPE_NAME_CONFLICT_MESSAGE);
      }

      const id = generatePrefixedId('pt');
      let created: productsRepo.ProductTypeRow;
      try {
        created = await productsRepo.insertProductType(
          id,
          nameResult.value,
          costUnitResult.value,
          tx,
        );
      } catch (error) {
        if (isProductTypeNameConflict(error)) {
          return invalidCatalog(PRODUCT_TYPE_NAME_CONFLICT_MESSAGE);
        }
        throw error;
      }

      audit({
        request,
        action: 'product_type.created',
        entityType: 'product_type',
        entityId: id,
        details: {
          targetLabel: nameResult.value,
          secondaryLabel: costUnitResult.value,
        },
      });

      return created;
    }),
  );

  // PUT /internal-types/:id - Update a product type
  fastify.put(
    '/internal-types/:id',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.update')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Update a product type',
        params: idParamSchema,
        body: {
          type: 'object',
          properties: {
            name: typeNameSchema,
            costUnit: { type: 'string', enum: COST_UNITS },
          },
        },
        response: {
          200: productTypeSchema,
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('types', async (request, tx, audit) => {
      const { id } = request.params as { id: string };
      const body = request.body as { name?: unknown; costUnit?: unknown };

      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      let requestedName: string | undefined;
      if (body.name !== undefined) {
        const nameResult = requireNonEmptyString(body.name, 'name');
        if (!nameResult.ok) return invalidCatalog(nameResult.message);
        requestedName = nameResult.value;
      }

      let requestedCostUnit: CostUnit | undefined;
      if (body.costUnit !== undefined) {
        const costUnitResult = validateEnum(body.costUnit, COST_UNITS, 'costUnit');
        if (!costUnitResult.ok) return invalidCatalog(costUnitResult.message);
        requestedCostUnit = costUnitResult.value;
      }

      type ProductTypeUpdateOutcome =
        | { status: 'not_found' }
        | { status: 'duplicate' }
        | {
            status: 'updated';
            updated: productsRepo.ProductTypeRow;
            newName: string;
            newCostUnit: CostUnit;
          };

      let updateResult: ProductTypeUpdateOutcome;
      try {
        updateResult = await runAtomically(tx, async (tx): Promise<ProductTypeUpdateOutcome> => {
          const current = await productsRepo.lockProductTypeById(idResult.value, tx);
          if (!current) return { status: 'not_found' };

          const newName = requestedName ?? current.name;
          const newCostUnit = requestedCostUnit ?? current.costUnit;
          if (
            newName !== current.name &&
            (await productsRepo.existsProductTypeByName(newName, idResult.value, tx))
          ) {
            return { status: 'duplicate' };
          }
          const updated = await productsRepo.updateProductTypeFields(
            idResult.value,
            newName,
            newCostUnit,
            tx,
          );
          if (!updated) return { status: 'not_found' };
          if (newName !== current.name) {
            await productsRepo.propagateProductTypeName(current.name, newName, tx);
          }
          if (newCostUnit !== current.costUnit) {
            await productsRepo.propagateProductTypeCostUnit(newName, newCostUnit, tx);
          }
          return { status: 'updated', updated, newName, newCostUnit };
        });
      } catch (error) {
        if (isProductTypeNameConflict(error)) {
          return invalidCatalog(PRODUCT_TYPE_NAME_CONFLICT_MESSAGE);
        }
        throw error;
      }

      if (updateResult.status === 'duplicate') {
        return invalidCatalog(PRODUCT_TYPE_NAME_CONFLICT_MESSAGE);
      }
      if (updateResult.status === 'not_found') {
        return rejectCatalog({
          statusCode: 404,
          message: 'Product type not found',
          action: 'product_type.update.not_found',
          entityType: 'product_type',
          entityId: idResult.value,
        });
      }
      const { updated, newName, newCostUnit } = updateResult;

      audit({
        request,
        action: 'product_type.updated',
        entityType: 'product_type',
        entityId: idResult.value,
        details: {
          targetLabel: newName,
          secondaryLabel: newCostUnit,
        },
      });

      const [productCount, categoryCount] = await Promise.all([
        productsRepo.countProductsForType(newName, tx),
        productsRepo.countCategoriesForType(newName, tx),
      ]);

      return {
        ...updated,
        productCount,
        categoryCount,
      };
    }),
  );

  // DELETE /internal-types/:id - Delete a product type
  fastify.delete(
    '/internal-types/:id',
    {
      preHandler: requireAction('catalog.internal_listing.classify'),
      onRequest: [requireAnyPermission('catalog.internal_listing.delete')],
      schema: {
        tags: ['products'],
        headers: mutationHeaders,
        querystring: catalogQuery,
        summary: 'Delete a product type',
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    catalogWrite('types', async (request, tx, audit) => {
      const { id } = request.params as { id: string };

      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return invalidCatalog(idResult.message);

      const result = await productsRepo.deleteProductTypeIfUnused(idResult.value, tx);
      if (result.status === 'not_found') {
        return rejectCatalog({
          statusCode: 404,
          message: 'Product type not found',
          action: 'product_type.delete.not_found',
          entityType: 'product_type',
          entityId: idResult.value,
        });
      }
      const { name } = result.type;

      if (result.status === 'in_use' && result.productCount > 0) {
        return rejectCatalog({
          statusCode: 409,
          message: `Cannot delete type "${name}" because ${result.productCount} product(s) are using it`,
          action: 'product_type.delete.conflict',
          entityType: 'product_type',
          entityId: idResult.value,
          details: {
            targetLabel: name,
            secondaryLabel: 'in_use_by_products',
            counts: { products: result.productCount },
          },
        });
      }
      if (result.status === 'in_use' && result.categoryCount > 0) {
        return rejectCatalog({
          statusCode: 409,
          message: `Cannot delete type "${name}" because ${result.categoryCount} category(s) are using it`,
          action: 'product_type.delete.conflict',
          entityType: 'product_type',
          entityId: idResult.value,
          details: {
            targetLabel: name,
            secondaryLabel: 'in_use_by_categories',
            counts: { categories: result.categoryCount },
          },
        });
      }

      audit({
        request,
        action: 'product_type.deleted',
        entityType: 'product_type',
        entityId: idResult.value,
        details: {
          targetLabel: name,
        },
      });

      return null;
    }),
  );
}
