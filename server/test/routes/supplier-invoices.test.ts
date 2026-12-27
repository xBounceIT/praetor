import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import * as realDrizzle from '../../db/drizzle.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realSupplierInvoicesRepo from '../../repositories/supplierInvoicesRepo.ts';
import * as realSupplierOrdersRepo from '../../repositories/supplierOrdersRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import * as realDocumentCodes from '../../services/documentCodes.ts';
import * as realAudit from '../../utils/audit.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { buildRouteTestApp } from '../helpers/buildRouteTestApp.ts';
import { makeDbError } from '../helpers/dbErrors.ts';
import { sessionFixture } from '../helpers/sessionFixture.ts';
import { TX_SENTINEL } from '../helpers/txSentinel.ts';
import { makeWithDbTransactionMock } from '../helpers/withDbTransactionMock.ts';

const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const supplierInvoicesRepoSnap = { ...realSupplierInvoicesRepo };
const supplierOrdersRepoSnap = { ...realSupplierOrdersRepo };
const documentCodesSnap = { ...realDocumentCodes };
const auditSnap = { ...realAudit };
const drizzleSnap = { ...realDrizzle };

const findAuthUserByIdMock = mock();
const userHasRoleMock = mock();
const getRolePermissionsMock = mock();

const listAllMock = mock();
const listAllItemsMock = mock();
const listAllWithItemsMock = mock();
const findInvoiceForLinkedSaleMock = mock();
const maxSequenceForYearMock = mock();
const createMock = mock();
const insertItemsMock = mock();
const findExistingMock = mock();
const lockExistingByIdMock = mock();
const findIdConflictMock = mock();
const updateMock = mock();
const renameMock = mock();
const replaceItemsMock = mock();
const findItemsForInvoiceMock = mock();
const findStatusAndSupplierNameMock = mock();
const deleteByIdMock = mock();
const allocateDocumentCodeMock = mock();

const findOrderByIdMock = mock();
const lockOrderExistingByIdMock = mock();
const findOrderItemsMock = mock();

const logAuditMock = mock(async () => undefined);
const { withDbTransactionMock, resetWithDbTransactionMock } = makeWithDbTransactionMock();

let routePlugin: FastifyPluginAsync;

beforeAll(async () => {
  installAuthMiddlewareMock();

  mock.module('../../repositories/usersRepo.ts', () => ({
    ...usersRepoSnap,
    findAuthUserById: findAuthUserByIdMock,
  }));
  mock.module('../../repositories/rolesRepo.ts', () => ({
    ...rolesRepoSnap,
    userHasRole: userHasRoleMock,
  }));
  mock.module('../../utils/permissions.ts', () => ({
    ...permissionsSnap,
    getRolePermissions: getRolePermissionsMock,
  }));
  mock.module('../../repositories/supplierInvoicesRepo.ts', () => ({
    ...supplierInvoicesRepoSnap,
    listAll: listAllMock,
    listAllItems: listAllItemsMock,
    listAllWithItems: listAllWithItemsMock,
    findInvoiceForLinkedSale: findInvoiceForLinkedSaleMock,
    maxSequenceForYear: maxSequenceForYearMock,
    create: createMock,
    insertItems: insertItemsMock,
    findExisting: findExistingMock,
    lockExistingById: lockExistingByIdMock,
    findIdConflict: findIdConflictMock,
    update: updateMock,
    rename: renameMock,
    replaceItems: replaceItemsMock,
    findItemsForInvoice: findItemsForInvoiceMock,
    findStatusAndSupplierName: findStatusAndSupplierNameMock,
    deleteById: deleteByIdMock,
  }));
  mock.module('../../repositories/supplierOrdersRepo.ts', () => ({
    ...supplierOrdersRepoSnap,
    findById: findOrderByIdMock,
    lockExistingById: lockOrderExistingByIdMock,
    findItemsForOrder: findOrderItemsMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));
  mock.module('../../services/documentCodes.ts', () => ({
    ...documentCodesSnap,
    allocateDocumentCode: allocateDocumentCodeMock,
  }));
  mock.module('../../db/drizzle.ts', () => ({
    ...drizzleSnap,
    withDbTransaction: withDbTransactionMock,
  }));

  routePlugin = (await import('../../routes/supplier-invoices.ts')).default as FastifyPluginAsync;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/supplierInvoicesRepo.ts', () => supplierInvoicesRepoSnap);
  mock.module('../../repositories/supplierOrdersRepo.ts', () => supplierOrdersRepoSnap);
  mock.module('../../services/documentCodes.ts', () => documentCodesSnap);
  mock.module('../../utils/audit.ts', () => auditSnap);
  mock.module('../../db/drizzle.ts', () => drizzleSnap);
});

const HAPPY_USER = {
  id: 'u1',
  name: 'Alice',
  username: 'alice',
  role: 'manager',
  avatarInitials: 'AL',
  isDisabled: false,
  sessionVersion: 1,
};

const FULL_PERMS = [
  'accounting.supplier_invoices.payment',
  'accounting.supplier_invoices.transition',
  'accounting.supplier_invoices.view',
  'accounting.supplier_invoices.create',
  'accounting.supplier_invoices.update',
  'accounting.supplier_invoices.delete',
];

const SAMPLE_INVOICE = {
  id: 'SINV-2025-0001',
  linkedSaleId: null,
  supplierId: 's1',
  supplierName: 'Acme Supply',
  issueDate: '2025-06-01',
  dueDate: '2025-07-01',
  status: 'draft',
  subtotal: 100,
  total: 100,
  amountPaid: 0,
  notes: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

const SAMPLE_ITEM = {
  id: 'sinv-item-1',
  invoiceId: 'SINV-2025-0001',
  productId: null,
  description: 'Widget',
  quantity: 1,
  unitPrice: 100,
  discount: 0,
};

const existingInvoiceForUpdate = (
  overrides: Partial<{
    id: string;
    status: string;
    issueDate: string;
    dueDate: string;
    total: number;
    amountPaid: number;
  }> = {},
) => ({
  id: 'SINV-2025-0001',
  status: 'draft',
  issueDate: '2025-06-01',
  dueDate: '2025-07-01',
  total: 100,
  amountPaid: 0,
  ...overrides,
});

const allMocks = [
  findAuthUserByIdMock,
  userHasRoleMock,
  getRolePermissionsMock,
  listAllMock,
  listAllItemsMock,
  listAllWithItemsMock,
  findInvoiceForLinkedSaleMock,
  maxSequenceForYearMock,
  createMock,
  insertItemsMock,
  findExistingMock,
  lockExistingByIdMock,
  findIdConflictMock,
  updateMock,
  renameMock,
  replaceItemsMock,
  findItemsForInvoiceMock,
  findStatusAndSupplierNameMock,
  deleteByIdMock,
  allocateDocumentCodeMock,
  findOrderByIdMock,
  lockOrderExistingByIdMock,
  findOrderItemsMock,
  logAuditMock,
  withDbTransactionMock,
];

let testApp: FastifyInstance;

beforeEach(async () => {
  for (const m of allMocks) m.mockReset();
  findAuthUserByIdMock.mockResolvedValue(HAPPY_USER);
  userHasRoleMock.mockResolvedValue(true);
  getRolePermissionsMock.mockResolvedValue(FULL_PERMS);
  resetWithDbTransactionMock();
  logAuditMock.mockImplementation(async () => undefined);
  allocateDocumentCodeMock.mockResolvedValue('SINV-2025-0001');
  lockOrderExistingByIdMock.mockResolvedValue(null);
  findOrderItemsMock.mockResolvedValue([]);
  findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);
  lockExistingByIdMock.mockResolvedValue({
    ...existingInvoiceForUpdate(),
    supplierName: 'Acme Supply',
  });

  testApp = await buildRouteTestApp(routePlugin, '/api/supplier-invoices');
});

afterEach(async () => {
  await testApp.close();
});

const authHeader = () => ({ authorization: `Bearer ${sessionFixture({ userId: 'u1' })}` });

describe('GET /api/supplier-invoices', () => {
  test('200 returns list with grouped items', async () => {
    listAllWithItemsMock.mockResolvedValue([{ ...SAMPLE_INVOICE, items: [SAMPLE_ITEM] }]);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/supplier-invoices',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe('SINV-2025-0001');
    expect(body[0].items).toHaveLength(1);
    expect(listAllWithItemsMock).toHaveBeenCalledTimes(1);
    expect(listAllMock).not.toHaveBeenCalled();
    expect(listAllItemsMock).not.toHaveBeenCalled();
  });

  test('200 invoice without items has empty array', async () => {
    listAllWithItemsMock.mockResolvedValue([{ ...SAMPLE_INVOICE, items: [] }]);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/supplier-invoices',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body[0].items).toEqual([]);
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({ method: 'GET', url: '/api/supplier-invoices' });
    expect(res.statusCode).toBe(401);
  });

  test('403 missing view permission', async () => {
    getRolePermissionsMock.mockResolvedValue([]);
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/supplier-invoices',
      headers: authHeader(),
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('POST /api/supplier-invoices', () => {
  const validBody = {
    supplierId: 's1',
    supplierName: 'Acme Supply',
    issueDate: '2025-06-01',
    dueDate: '2025-07-01',
    items: [{ description: 'Widget', quantity: 1, unitPrice: 100 }],
  };

  test('rejects an underpaid invoice and conflicting totals even without a key', async () => {
    for (const values of [{ status: 'paid', amountPaid: 0 }, { total: 1 }, { subtotal: 99 }]) {
      const response = await testApp.inject({
        method: 'POST',
        url: '/api/supplier-invoices',
        headers: authHeader(),
        payload: { ...validBody, ...values },
      });
      expect(response.statusCode).toBe(400);
    }
    expect(createMock).not.toHaveBeenCalled();
  });

  test('201 creates invoice with auto-generated id', async () => {
    createMock.mockResolvedValue(SAMPLE_INVOICE);
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, notes: null },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.id).toBe('SINV-2025-0001');
    expect(allocateDocumentCodeMock).toHaveBeenCalledWith('supplier_invoice', {
      date: '2025-06-01',
      exec: expect.anything(),
    });
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'supplier_invoice.created',
        entityType: 'supplier_invoice',
      }),
    );
  });

  test('201 treats omitted discounted markers as legacy while honoring explicit precise writes', async () => {
    createMock.mockResolvedValue(SAMPLE_INVOICE);
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [
          { description: 'Legacy', quantity: 150, unitPrice: 37.75, discount: 15 },
          {
            description: 'Precise',
            quantity: 150,
            unitPrice: 37.75,
            discount: 15,
            legacyDiscountRounding: false,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(201);
    expect(insertItemsMock).toHaveBeenCalledWith(
      'SINV-2025-0001',
      [
        expect.objectContaining({ legacyDiscountRounding: true }),
        expect.objectContaining({ legacyDiscountRounding: false }),
      ],
      expect.anything(),
    );
  });

  test('400 rejects a line discount above 100 percent', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [{ description: 'Widget', quantity: 1, unitPrice: 100, discount: 100.01 }],
      },
    });

    expect(res.statusCode).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
    expect(insertItemsMock).not.toHaveBeenCalled();
  });

  test('201 inherits the automatic invoice code from a parseable linked supplier order id', async () => {
    findOrderItemsMock.mockResolvedValue([{ pricingSemanticsVersion: 1 }]);
    findOrderByIdMock.mockResolvedValue({
      id: 'SORD_26_0045_manual',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    lockOrderExistingByIdMock.mockResolvedValue({
      id: 'SORD_26_0045_manual',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, linkedSaleId: 'SORD_26_0045_manual' });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, linkedSaleId: 'SORD_26_0045_manual' },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).toHaveBeenCalledWith('supplier_invoice', {
      date: '2025-06-01',
      exec: expect.anything(),
      sourceCodes: ['SORD_26_0045_manual'],
    });
    expect(insertItemsMock.mock.calls[0][1][0]).toEqual(
      expect.objectContaining({ pricingSemanticsVersion: 1 }),
    );
  });

  test('linked conversion applies the locked order discount after line discounts', async () => {
    const source = {
      id: 'SO-discount',
      linkedQuoteId: null,
      supplierId: 's1',
      supplierName: 'Supplier',
      status: 'sent',
      discount: 10,
      discountType: 'percentage',
    };
    findOrderByIdMock.mockResolvedValue(source);
    lockOrderExistingByIdMock.mockResolvedValue(source);
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);
    createMock.mockResolvedValue({
      ...SAMPLE_INVOICE,
      linkedSaleId: source.id,
      total: 81,
      subtotal: 81,
    });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        linkedSaleId: source.id,
        items: [{ ...validBody.items[0], discount: 10 }],
        total: 81,
        subtotal: 81,
      },
    });
    expect(res.statusCode).toBe(201);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderDiscount: 10,
        orderDiscountType: 'percentage',
        total: 81,
        subtotal: 81,
      }),
      expect.anything(),
    );
  });

  test('201 derives supplier identity from the locked source order', async () => {
    const sourceOrder = {
      id: 'SORD_26_0045_supplier',
      linkedQuoteId: null,
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    };
    findOrderByIdMock.mockResolvedValue(sourceOrder);
    lockOrderExistingByIdMock.mockResolvedValue(sourceOrder);
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, linkedSaleId: sourceOrder.id });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        linkedSaleId: sourceOrder.id,
        supplierId: 's2',
        supplierName: 'Different Supplier',
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        supplierId: sourceOrder.supplierId,
        supplierName: sourceOrder.supplierName,
      }),
      expect.anything(),
    );
  });

  test('201 preserves each source order pricing marker in a mixed supplier invoice', async () => {
    findOrderItemsMock.mockResolvedValue([
      { id: 'supplier-order-item-legacy', pricingSemanticsVersion: 1 },
      { id: 'supplier-order-item-current', pricingSemanticsVersion: 2 },
    ]);
    findOrderByIdMock.mockResolvedValue({
      id: 'SORD_26_0045_mixed',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    lockOrderExistingByIdMock.mockResolvedValue({
      id: 'SORD_26_0045_mixed',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, linkedSaleId: 'SORD_26_0045_mixed' });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        linkedSaleId: 'SORD_26_0045_mixed',
        items: [
          {
            id: 'supplier-order-item-legacy',
            description: 'Legacy annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
          {
            id: 'supplier-order-item-current',
            description: 'Current annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
        ],
      },
    });

    expect(res.statusCode).toBe(201);
    expect(
      (insertItemsMock.mock.calls[0][1] as Array<Record<string, unknown>>).map(
        (item) => item.pricingSemanticsVersion,
      ),
    ).toEqual([1, 2]);
  });

  test('201 inherits from linked supplier quote when the source order id is not parseable', async () => {
    findOrderByIdMock.mockResolvedValue({
      id: 'legacy-sord-id',
      linkedQuoteId: 'FORN_26_0045_manual',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    lockOrderExistingByIdMock.mockResolvedValue({
      id: 'legacy-sord-id',
      linkedQuoteId: 'FORN_26_0045_manual',
      supplierId: 's1',
      supplierName: 'Acme Supply',
      status: 'sent',
    });
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, linkedSaleId: 'legacy-sord-id' });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, linkedSaleId: 'legacy-sord-id' },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).toHaveBeenCalledWith('supplier_invoice', {
      date: '2025-06-01',
      exec: expect.anything(),
      sourceCodes: ['FORN_26_0045_manual', 'legacy-sord-id'],
    });
  });

  test('201 uses the centralized allocator output unmodified', async () => {
    allocateDocumentCodeMock.mockResolvedValue('SINV-2025-10000');
    createMock.mockImplementation(async (input: Record<string, unknown>) => ({
      ...SAMPLE_INVOICE,
      id: input.id as string,
    }));
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: validBody,
    });

    expect(res.statusCode).toBe(201);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'SINV-2025-10000' }),
      expect.anything(),
    );
    expect(JSON.parse(res.body).id).toBe('SINV-2025-10000');
  });

  test('201 uses caller-supplied id when provided', async () => {
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, id: 'CUSTOM-1' });
    insertItemsMock.mockResolvedValue([{ ...SAMPLE_ITEM, invoiceId: 'CUSTOM-1' }]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, id: 'CUSTOM-1' },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).not.toHaveBeenCalled();
    const body = JSON.parse(res.body);
    expect(body.id).toBe('CUSTOM-1');
  });

  test('400 rejects a manual invoice id that is unsafe in a URL path segment', async () => {
    const unsafeId = '../supplier-orders/SORD-1?force=true';
    createMock.mockResolvedValue({ ...SAMPLE_INVOICE, id: unsafeId });
    insertItemsMock.mockResolvedValue([{ ...SAMPLE_ITEM, invoiceId: unsafeId }]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, id: unsafeId },
    });

    expect(res.statusCode).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
    expect(insertItemsMock).not.toHaveBeenCalled();
  });

  test('400 missing supplierId', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, supplierId: '' },
    });
    expect(res.statusCode).toBe(400);
  });

  test('400 dueDate before issueDate', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, issueDate: '2025-07-01', dueDate: '2025-06-01' },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'dueDate must be on or after issueDate',
    });
  });

  test('400 empty items array', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, items: [] },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'Items must be a non-empty array' });
  });

  test('400 invalid item quantity (negative)', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [{ description: 'X', quantity: -1, unitPrice: 100 }],
      },
    });
    expect(res.statusCode).toBe(400);
  });

  test('400 amountPaid cannot exceed total', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, total: 100, amountPaid: 101 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'amountPaid cannot exceed total' });
    expect(createMock).not.toHaveBeenCalled();
  });

  test('201 compares and persists document amounts at currency precision', async () => {
    createMock.mockResolvedValue({
      ...SAMPLE_INVOICE,
      status: 'paid',
      subtotal: 4813.13,
      total: 4813.13,
      amountPaid: 4813.13,
    });
    insertItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: {
        ...validBody,
        status: 'paid',
        items: [{ description: 'Precision', quantity: 1, unitPrice: 4813.13 }],
        subtotal: 4813.125,
        total: 4813.125,
        amountPaid: 4813.13,
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subtotal: 4813.13,
        total: 4813.13,
        amountPaid: 4813.13,
      }),
      expect.anything(),
    );
  });

  test('400 paid status requires amountPaid to cover total', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, status: 'paid', total: 100, amountPaid: 50 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'amountPaid must be at least total when status is paid',
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  test('400 rejects an invalid status instead of reaching the database CHECK', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, status: 'void' },
    });

    expect(res.statusCode).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
  });

  test('404 linkedSaleId points to missing source order', async () => {
    findOrderByIdMock.mockResolvedValue(null);
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, linkedSaleId: 'so-missing' },
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Source order not found' });
  });

  test('409 source order is not in sent status', async () => {
    findOrderByIdMock.mockResolvedValue({ id: 'so-1', status: 'draft' });
    findInvoiceForLinkedSaleMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, linkedSaleId: 'so-1' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'Invoices can only be created from sent orders',
    });
  });

  test('409 invoice already exists for the linked order', async () => {
    findOrderByIdMock.mockResolvedValue({ id: 'so-1', status: 'sent' });
    findInvoiceForLinkedSaleMock.mockResolvedValue('SINV-EXISTING');

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, linkedSaleId: 'so-1' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'An invoice already exists for this order',
    });
  });

  test('409 unique violation surfaces as Invoice ID already exists when caller-supplied id', async () => {
    withDbTransactionMock.mockImplementation(async () => {
      throw makeDbError('23505', 'supplier_invoices_pkey');
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: { ...validBody, id: 'SINV-CUSTOM' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invoice ID already exists' });
  });

  test('403 missing create permission', async () => {
    getRolePermissionsMock.mockResolvedValue(['accounting.supplier_invoices.view']);
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      headers: authHeader(),
      payload: validBody,
    });
    expect(res.statusCode).toBe(403);
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/supplier-invoices',
      payload: validBody,
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('PUT /api/supplier-invoices/:id', () => {
  test('200 lets an existing unsafe invoice id be resubmitted unchanged', async () => {
    const legacyId = '../supplier-orders/SORD-1?force=true';
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ id: legacyId }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ id: legacyId }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, id: legacyId, notes: 'updated' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/..%2Fsupplier-orders%2FSORD-1%3Fforce%3Dtrue',
      headers: authHeader(),
      payload: { id: legacyId, notes: 'updated' },
    });

    expect(res.statusCode).toBe(200);
    expect(findExistingMock).toHaveBeenCalledWith(legacyId);
    expect(renameMock).not.toHaveBeenCalled();
  });

  test('200 decodes the transport escape for an existing dot-only invoice id', async () => {
    const legacyId = '..';
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ id: legacyId }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ id: legacyId }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, id: legacyId, notes: 'updated' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: `/api/supplier-invoices/${'~'.repeat(101)}..`,
      headers: authHeader(),
      payload: { id: legacyId, notes: 'updated' },
    });

    expect(res.statusCode).toBe(200);
    expect(findExistingMock).toHaveBeenCalledWith(legacyId);
    expect(renameMock).not.toHaveBeenCalled();
  });

  test('200 partial update on draft invoice', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, status: 'sent' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'sent', notes: null },
    });

    expect(res.statusCode).toBe(200);
    expect(updateMock).toHaveBeenCalled();
    expect(replaceItemsMock).not.toHaveBeenCalled();
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'supplier_invoice.updated' }),
    );
  });

  test('400 rejects an invalid status instead of reaching the database CHECK', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'void' },
    });

    expect(res.statusCode).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('200 update with new items uses replaceItems', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue(SAMPLE_INVOICE);
    replaceItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        items: [{ description: 'Widget', quantity: 1, unitPrice: 100 }],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(replaceItemsMock).toHaveBeenCalled();
  });

  test('draft replacement uses the stored order discount in currency', async () => {
    const existing = {
      ...existingInvoiceForUpdate(),
      orderDiscount: 15,
      orderDiscountType: 'currency',
      linkedSaleId: 'SO-original',
    };
    findExistingMock.mockResolvedValue(existing);
    lockExistingByIdMock.mockResolvedValue(existing);
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, total: 185, subtotal: 185 });
    replaceItemsMock.mockResolvedValue([SAMPLE_ITEM]);
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        items: [{ description: 'Widget', quantity: 2, unitPrice: 100 }],
        total: 185,
        subtotal: 185,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      existing.id,
      expect.objectContaining({ total: 185, subtotal: 185 }),
      expect.anything(),
    );
  });

  test('400 rejects a replacement line discount above 100 percent', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        items: [{ description: 'Widget', quantity: 1, unitPrice: 100, discount: 100.01 }],
      },
    });

    expect(res.statusCode).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
    expect(replaceItemsMock).not.toHaveBeenCalled();
  });

  test('preserves migrated rounding when an older client omits the additive marker', async () => {
    const legacyItem = { ...SAMPLE_ITEM, legacyDiscountRounding: true };
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue(SAMPLE_INVOICE);
    findItemsForInvoiceMock.mockResolvedValue([legacyItem]);
    replaceItemsMock.mockResolvedValue([legacyItem]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        items: [
          {
            id: SAMPLE_ITEM.id,
            description: SAMPLE_ITEM.description,
            quantity: 150,
            unitPrice: 37.75,
            discount: 15,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(replaceItemsMock.mock.calls[0]?.[1]?.[0]).toEqual(
      expect.objectContaining({ legacyDiscountRounding: true }),
    );
  });

  test('200 preserves each retained marker when editing a mixed supplier invoice', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue(SAMPLE_INVOICE);
    findItemsForInvoiceMock.mockResolvedValue([
      { ...SAMPLE_ITEM, id: 'supplier-invoice-item-legacy', pricingSemanticsVersion: 1 },
      { ...SAMPLE_ITEM, id: 'supplier-invoice-item-current', pricingSemanticsVersion: 2 },
    ]);
    replaceItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        items: [
          {
            id: 'supplier-invoice-item-legacy',
            description: 'Legacy annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
          {
            id: 'supplier-invoice-item-current',
            description: 'Current annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(
      (replaceItemsMock.mock.calls[0][1] as Array<Record<string, unknown>>).map(
        (item) => item.pricingSemanticsVersion,
      ),
    ).toEqual([1, 2]);
  });

  test('404 invoice not found', async () => {
    findExistingMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/missing',
      headers: authHeader(),
      payload: { status: 'sent' },
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invoice not found' });
  });

  test('409 non-draft invoice with locked field updates is read-only', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ status: 'sent' }));

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { supplierName: 'Renamed' },
    });

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('Non-draft invoices are read-only');
  });

  test('409 when the invoice becomes non-draft before the transactional update', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, supplierName: 'Renamed' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { supplierName: 'Renamed' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: 'Non-draft invoices are read-only' });
    expect(lockExistingByIdMock).toHaveBeenCalledWith('SINV-2025-0001', TX_SENTINEL);
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('409 when the status changes before a conflicting transactional status update', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, status: 'cancelled' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'cancelled' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: 'Non-draft invoices are read-only' });
    expect(lockExistingByIdMock).toHaveBeenCalledWith('SINV-2025-0001', TX_SENTINEL);
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('200 when a concurrent status update already applied the requested status', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, status: 'sent' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'sent' },
    });

    expect(res.statusCode).toBe(200);
    expect(updateMock).toHaveBeenCalledWith('SINV-2025-0001', {}, TX_SENTINEL);
  });

  test('409 when the invoice becomes non-draft before a transactional rename', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    renameMock.mockResolvedValue({ ...SAMPLE_INVOICE, id: 'SINV-2025-0002' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { id: 'SINV-2025-0002' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: 'Non-draft invoices are read-only' });
    expect(lockExistingByIdMock).toHaveBeenCalledWith('SINV-2025-0001', TX_SENTINEL);
    expect(renameMock).not.toHaveBeenCalled();
  });

  test('200 allows a non-draft status update that resends the unchanged invoice id', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ status: 'sent' }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, status: 'sent' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { id: 'SINV-2025-0001', status: 'sent' },
    });

    expect(res.statusCode).toBe(200);
    expect(renameMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith('SINV-2025-0001', {}, TX_SENTINEL);
  });

  test('audits a status transition from the transactionally locked status', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ status: 'sent' }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    updateMock.mockResolvedValue({ ...SAMPLE_INVOICE, status: 'cancelled' });
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'cancelled' },
    });

    expect(res.statusCode).toBe(200);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'supplier_invoice.updated',
        details: expect.objectContaining({ fromValue: 'sent', toValue: 'cancelled' }),
      }),
    );
  });

  test('409 id conflict on rename', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    findIdConflictMock.mockResolvedValue(true);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { id: 'SINV-2025-0002' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invoice ID already exists' });
  });

  test('400 rejects renaming an invoice to an id that is unsafe in a URL path segment', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { id: '../supplier-orders/SORD-1?force=true' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'id can only contain letters, numbers, underscores, and hyphens',
    });
    expect(findExistingMock).not.toHaveBeenCalled();
    expect(renameMock).not.toHaveBeenCalled();
  });

  test('400 dueDate before issueDate using effective dates', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { dueDate: '2025-05-01' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'dueDate must be on or after issueDate',
    });
  });

  test('400 amountPaid cannot exceed existing total', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { amountPaid: 101 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'amountPaid cannot exceed total' });
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('200 compares and persists updated document amounts at currency precision', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue({
      ...SAMPLE_INVOICE,
      status: 'paid',
      subtotal: 4813.13,
      total: 4813.13,
      amountPaid: 4813.13,
    });
    replaceItemsMock.mockResolvedValue([{ ...SAMPLE_ITEM, unitPrice: 4813.13 }]);
    findItemsForInvoiceMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: {
        status: 'paid',
        items: [{ description: 'Precision', quantity: 1, unitPrice: 4813.13 }],
        subtotal: 4813.125,
        total: 4813.125,
        amountPaid: 4813.13,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      'SINV-2025-0001',
      expect.objectContaining({
        subtotal: 4813.13,
        total: 4813.13,
        amountPaid: 4813.13,
      }),
      expect.anything(),
    );
  });

  test('400 total cannot be lowered below existing amountPaid', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ amountPaid: 80 }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ amountPaid: 80 }),
      supplierName: 'Acme Supply',
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { total: 50 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'amountPaid cannot exceed total' });
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('400 paid status requires amountPaid to cover total', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ amountPaid: 50 }));

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'paid' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'amountPaid must be at least total when status is paid',
    });
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('400 paid status rejects existing amountPaid above total', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate({ amountPaid: 101 }));
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ amountPaid: 101 }),
      supplierName: 'Acme Supply',
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'paid' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'amountPaid cannot exceed total' });
    expect(updateMock).not.toHaveBeenCalled();
  });

  test('400 empty items array on update', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { items: [] },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'Items must be a non-empty array' });
  });

  test('404 update returns null after transaction', async () => {
    findExistingMock.mockResolvedValue(existingInvoiceForUpdate());
    updateMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'sent' },
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invoice not found' });
  });

  test('403 missing update permission', async () => {
    getRolePermissionsMock.mockResolvedValue(['accounting.supplier_invoices.view']);
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
      payload: { status: 'sent' },
    });
    expect(res.statusCode).toBe(403);
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/supplier-invoices/SINV-2025-0001',
      payload: { status: 'sent' },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('DELETE /api/supplier-invoices/:id', () => {
  test('204 happy path emits audit', async () => {
    findStatusAndSupplierNameMock.mockResolvedValue({
      status: 'draft',
      supplierName: 'Acme Supply',
    });
    deleteByIdMock.mockResolvedValue(true);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(204);
    expect(deleteByIdMock).toHaveBeenCalledWith('SINV-2025-0001', TX_SENTINEL);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'supplier_invoice.deleted',
        entityId: 'SINV-2025-0001',
      }),
    );
  });

  test('404 not found', async () => {
    findStatusAndSupplierNameMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/missing',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invoice not found' });
  });

  test('409 non-draft invoice cannot be deleted', async () => {
    findStatusAndSupplierNameMock.mockResolvedValue({
      status: 'sent',
      supplierName: 'Acme Supply',
    });

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'Only draft invoices can be deleted',
    });
    expect(deleteByIdMock).not.toHaveBeenCalled();
  });

  test('409 when the invoice becomes non-draft before the transactional delete', async () => {
    findStatusAndSupplierNameMock.mockResolvedValue({
      status: 'draft',
      supplierName: 'Acme Supply',
    });
    lockExistingByIdMock.mockResolvedValue({
      ...existingInvoiceForUpdate({ status: 'sent' }),
      supplierName: 'Acme Supply',
    });
    deleteByIdMock.mockResolvedValue(true);

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'Only draft invoices can be deleted',
    });
    expect(lockExistingByIdMock).toHaveBeenCalledWith('SINV-2025-0001', TX_SENTINEL);
    expect(deleteByIdMock).not.toHaveBeenCalled();
  });

  test('403 missing delete permission', async () => {
    getRolePermissionsMock.mockResolvedValue(['accounting.supplier_invoices.view']);
    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/SINV-2025-0001',
      headers: authHeader(),
    });
    expect(res.statusCode).toBe(403);
  });

  test('401 missing token', async () => {
    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/supplier-invoices/SINV-2025-0001',
    });
    expect(res.statusCode).toBe(401);
  });
});
