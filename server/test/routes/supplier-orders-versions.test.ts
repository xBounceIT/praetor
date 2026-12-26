import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import * as realDrizzle from '../../db/drizzle.ts';
import * as realProductsRepo from '../../repositories/productsRepo.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realSupplierOrdersRepo from '../../repositories/supplierOrdersRepo.ts';
import * as realSupplierOrderVersionsRepo from '../../repositories/supplierOrderVersionsRepo.ts';
import * as realSupplierQuotesRepo from '../../repositories/supplierQuotesRepo.ts';
import * as realSuppliersRepo from '../../repositories/suppliersRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import * as realDocumentCodes from '../../services/documentCodes.ts';
import * as realAudit from '../../utils/audit.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { buildRouteTestApp } from '../helpers/buildRouteTestApp.ts';
import { sessionFixture } from '../helpers/sessionFixture.ts';
import { TX_SENTINEL } from '../helpers/txSentinel.ts';
import { makeWithDbTransactionMock } from '../helpers/withDbTransactionMock.ts';

const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const supplierOrdersRepoSnap = { ...realSupplierOrdersRepo };
const supplierOrderVersionsRepoSnap = { ...realSupplierOrderVersionsRepo };
const suppliersRepoSnap = { ...realSuppliersRepo };
const productsRepoSnap = { ...realProductsRepo };
const supplierQuotesRepoSnap = { ...realSupplierQuotesRepo };
const documentCodesSnap = { ...realDocumentCodes };
const auditSnap = { ...realAudit };
const drizzleSnap = { ...realDrizzle };

const findAuthUserByIdMock = mock();
const userHasRoleMock = mock();
const getRolePermissionsMock = mock();

const soExistsByIdMock = mock();
const soFindExistingMock = mock();
const soLockExistingByIdMock = mock();
const soFindLinkedInvoiceIdMock = mock();
const soFindFullForSnapshotMock = mock();
const soFindItemsForOrderMock = mock();
const soFindIdConflictMock = mock();
const soFindExistingByLinkedQuoteMock = mock();
const soCreateMock = mock();
const soInsertItemsMock = mock();
const soUpdateMock = mock();
const soRenameMock = mock();
const soRestoreSnapshotOrderMock = mock();
const soReplaceItemsMock = mock();
const soDeleteByIdMock = mock();

const suppliersExistsByIdMock = mock();
const productsGetSnapshotsMock = mock();
const sqFindByIdMock = mock();
const sqLockEffectiveStatusByIdMock = mock();
const sqFindItemsForQuoteMock = mock();

const sovListForOrderMock = mock();
const sovFindByIdMock = mock();
const sovInsertMock = mock();
const sovBuildSnapshotMock = mock();
const allocateDocumentCodeMock = mock();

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
  mock.module('../../repositories/supplierOrdersRepo.ts', () => ({
    ...supplierOrdersRepoSnap,
    reconcileCustomerLinks: async () => true,
    existsById: soExistsByIdMock,
    findExisting: soFindExistingMock,
    lockExistingById: soLockExistingByIdMock,
    findLinkedInvoiceId: soFindLinkedInvoiceIdMock,
    findFullForSnapshot: soFindFullForSnapshotMock,
    findItemsForOrder: soFindItemsForOrderMock,
    findIdConflict: soFindIdConflictMock,
    findExistingByLinkedQuote: soFindExistingByLinkedQuoteMock,
    create: soCreateMock,
    insertItems: soInsertItemsMock,
    update: soUpdateMock,
    rename: soRenameMock,
    restoreSnapshotOrder: soRestoreSnapshotOrderMock,
    replaceItems: soReplaceItemsMock,
    deleteById: soDeleteByIdMock,
  }));
  mock.module('../../repositories/suppliersRepo.ts', () => ({
    ...suppliersRepoSnap,
    existsById: suppliersExistsByIdMock,
  }));
  mock.module('../../repositories/productsRepo.ts', () => ({
    ...productsRepoSnap,
    getSnapshots: productsGetSnapshotsMock,
  }));
  mock.module('../../repositories/supplierOrderVersionsRepo.ts', () => ({
    ...supplierOrderVersionsRepoSnap,
    listForOrder: sovListForOrderMock,
    findById: sovFindByIdMock,
    insert: sovInsertMock,
    buildSnapshot: sovBuildSnapshotMock,
  }));
  mock.module('../../repositories/supplierQuotesRepo.ts', () => ({
    ...supplierQuotesRepoSnap,
    findById: sqFindByIdMock,
    lockEffectiveStatusById: sqLockEffectiveStatusByIdMock,
    findItemsForQuote: sqFindItemsForQuoteMock,
  }));
  mock.module('../../services/documentCodes.ts', () => ({
    ...documentCodesSnap,
    allocateDocumentCode: allocateDocumentCodeMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));
  mock.module('../../db/drizzle.ts', () => ({
    ...drizzleSnap,
    withDbTransaction: withDbTransactionMock,
  }));

  routePlugin = (await import('../../routes/supplier-orders.ts')).default as FastifyPluginAsync;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/supplierOrdersRepo.ts', () => supplierOrdersRepoSnap);
  mock.module('../../repositories/suppliersRepo.ts', () => suppliersRepoSnap);
  mock.module('../../repositories/productsRepo.ts', () => productsRepoSnap);
  mock.module(
    '../../repositories/supplierOrderVersionsRepo.ts',
    () => supplierOrderVersionsRepoSnap,
  );
  mock.module('../../repositories/supplierQuotesRepo.ts', () => supplierQuotesRepoSnap);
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
  'accounting.supplier_orders.history',
  'accounting.supplier_orders.restore',
  'accounting.supplier_orders.transition',
  'accounting.supplier_orders.view',
  'accounting.supplier_orders.create',
  'accounting.supplier_orders.update',
  'accounting.supplier_orders.delete',
];

const SAMPLE_ORDER = {
  id: 'so-1',
  linkedQuoteId: null,
  supplierId: 's-1',
  supplierName: 'Acme',
  paymentTerms: 'immediate',
  discount: 0,
  discountType: 'percentage' as const,
  status: 'draft',
  notes: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

const SAMPLE_ITEM = {
  id: 'ssi-1',
  orderId: 'so-1',
  productId: 'p-1',
  productName: 'Widget',
  quantity: 2,
  unitType: 'unit' as const,
  unitPrice: 100,
  discount: 0,
  note: null,
};

const SAMPLE_SNAPSHOT = {
  schemaVersion: 1 as const,
  order: SAMPLE_ORDER,
  items: [SAMPLE_ITEM],
};

const SAMPLE_VERSION_ROW = {
  id: 'sov-1',
  orderId: 'so-1',
  reason: 'update' as const,
  createdByUserId: 'u1',
  createdAt: 1_700_000_001_000,
};

const SAMPLE_VERSION = { ...SAMPLE_VERSION_ROW, snapshot: SAMPLE_SNAPSHOT };

const allMocks = [
  findAuthUserByIdMock,
  userHasRoleMock,
  getRolePermissionsMock,
  soExistsByIdMock,
  soFindExistingMock,
  soLockExistingByIdMock,
  soFindLinkedInvoiceIdMock,
  soFindFullForSnapshotMock,
  soFindItemsForOrderMock,
  soFindIdConflictMock,
  soFindExistingByLinkedQuoteMock,
  soCreateMock,
  soInsertItemsMock,
  soUpdateMock,
  soRenameMock,
  soRestoreSnapshotOrderMock,
  soReplaceItemsMock,
  soDeleteByIdMock,
  suppliersExistsByIdMock,
  productsGetSnapshotsMock,
  sqFindByIdMock,
  sqLockEffectiveStatusByIdMock,
  sqFindItemsForQuoteMock,
  sovListForOrderMock,
  sovFindByIdMock,
  sovInsertMock,
  sovBuildSnapshotMock,
  allocateDocumentCodeMock,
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
  sqFindItemsForQuoteMock.mockResolvedValue([]);
  sovBuildSnapshotMock.mockImplementation((order, items) => ({
    schemaVersion: 1,
    order,
    items,
  }));
  // Default safe values for repos that PUT calls but most tests don't care about.
  soFindExistingMock.mockResolvedValue(SAMPLE_ORDER);
  soLockExistingByIdMock.mockResolvedValue(SAMPLE_ORDER);
  soFindLinkedInvoiceIdMock.mockResolvedValue(null);
  soFindItemsForOrderMock.mockResolvedValue([SAMPLE_ITEM]);
  soFindIdConflictMock.mockResolvedValue(false);
  soFindExistingByLinkedQuoteMock.mockResolvedValue(null);
  soCreateMock.mockImplementation((input: Record<string, unknown>) =>
    Promise.resolve({ ...SAMPLE_ORDER, ...input }),
  );
  soInsertItemsMock.mockImplementation((orderId: string) =>
    Promise.resolve([{ ...SAMPLE_ITEM, orderId }]),
  );
  soDeleteByIdMock.mockResolvedValue(true);
  sqFindByIdMock.mockResolvedValue({
    id: 'sq-1',
    supplierId: 's-1',
    supplierName: 'Acme',
    expirationDate: '2999-12-31',
    linkedClientQuoteStatus: 'accepted',
    linkedClientQuoteExpiration: '2999-12-31',
    linkedOfferStatus: null,
    linkedOfferExpiration: null,
  });
  sqLockEffectiveStatusByIdMock.mockResolvedValue({
    expirationDate: '2999-12-31',
    linkedClientStatus: 'accepted',
    linkedClientQuoteExpiration: '2999-12-31',
    linkedOfferStatus: null,
    linkedOfferExpiration: null,
  });
  allocateDocumentCodeMock.mockResolvedValue('SORD-2999-0001');

  testApp = await buildRouteTestApp(routePlugin, '/api/accounting/supplier-orders');
});

afterEach(async () => {
  await testApp.close();
});

const authHeader = () => ({ authorization: `Bearer ${sessionFixture({ userId: 'u1' })}` });

describe('supplier-order identifier safety', () => {
  const validCreateBody = {
    linkedQuoteId: 'sq-1',
    supplierId: 's-1',
    supplierName: 'Acme',
    items: [{ productName: 'Widget', quantity: 2, unitPrice: 100 }],
  };

  test('400 rejects a new order id that can alter an API route', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validCreateBody, id: '../supplier-invoices/SINV-1?' },
    });

    expect(res.statusCode).toBe(400);
    expect(soCreateMock).not.toHaveBeenCalled();
  });

  test('400 rejects renaming an order to an id that can alter an API route', async () => {
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { id: '../supplier-invoices/SINV-1?' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({
      error: 'id can only contain letters, numbers, underscores, and hyphens',
    });
    expect(soFindExistingMock).not.toHaveBeenCalled();
    expect(soRenameMock).not.toHaveBeenCalled();
  });

  test('keeps an unchanged legacy order id operable through one encoded path segment', async () => {
    const legacyId = 'legacy/../supplier-order';
    const legacyOrder = { ...SAMPLE_ORDER, id: legacyId };
    soFindExistingMock.mockResolvedValue(legacyOrder);
    soLockExistingByIdMock.mockResolvedValue(legacyOrder);
    soUpdateMock.mockResolvedValue({ ...legacyOrder, notes: 'updated' });
    soFindItemsForOrderMock.mockResolvedValue([{ ...SAMPLE_ITEM, orderId: legacyId }]);

    const res = await testApp.inject({
      method: 'PUT',
      url: `/api/accounting/supplier-orders/${encodeURIComponent(legacyId)}`,
      headers: authHeader(),
      payload: { id: legacyId, notes: 'updated' },
    });

    expect(res.statusCode).toBe(200);
    expect(soFindExistingMock).toHaveBeenCalledWith(legacyId);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith(legacyId, TX_SENTINEL);
    expect(soRenameMock).not.toHaveBeenCalled();
  });
});

describe('supplier-order mutation serialization', () => {
  test('PUT rechecks status under the row lock before editing draft-only fields', async () => {
    soLockExistingByIdMock.mockResolvedValue({ ...SAMPLE_ORDER, status: 'sent' });
    soUpdateMock.mockResolvedValue({ ...SAMPLE_ORDER, notes: 'stale edit' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { notes: 'stale edit' },
    });

    expect(res.statusCode).toBe(409);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soUpdateMock).not.toHaveBeenCalled();
  });

  test('PUT rechecks invoice linkage under the row lock before mutation', async () => {
    soFindExistingMock.mockResolvedValue({ ...SAMPLE_ORDER, status: 'sent' });
    soLockExistingByIdMock.mockResolvedValue({ ...SAMPLE_ORDER, status: 'sent' });
    soFindLinkedInvoiceIdMock.mockImplementation(async (_orderId: string, exec?: unknown) =>
      exec ? 'sinv-1' : null,
    );
    soUpdateMock.mockResolvedValue(SAMPLE_ORDER);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { status: 'draft' },
    });

    expect(res.statusCode).toBe(409);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soFindLinkedInvoiceIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soUpdateMock).not.toHaveBeenCalled();
  });

  test('DELETE rechecks status under the row lock before deleting', async () => {
    soLockExistingByIdMock.mockResolvedValue({ ...SAMPLE_ORDER, status: 'sent' });

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soDeleteByIdMock).not.toHaveBeenCalled();
  });

  test('DELETE rechecks invoice linkage under the row lock before deleting', async () => {
    soFindLinkedInvoiceIdMock.mockImplementation(async (_orderId: string, exec?: unknown) =>
      exec ? 'sinv-1' : null,
    );

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soFindLinkedInvoiceIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soDeleteByIdMock).not.toHaveBeenCalled();
  });

  test('DELETE locks, checks, and mutates through one transaction', async () => {
    const callOrder: string[] = [];
    soLockExistingByIdMock.mockImplementation(async () => {
      callOrder.push('lock');
      return SAMPLE_ORDER;
    });
    soFindLinkedInvoiceIdMock.mockImplementation(async () => {
      callOrder.push('check-link');
      return null;
    });
    soDeleteByIdMock.mockImplementation(async () => {
      callOrder.push('delete');
      return true;
    });

    const res = await testApp.inject({
      method: 'DELETE',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(204);
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soFindLinkedInvoiceIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soDeleteByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(callOrder).toEqual(['lock', 'check-link', 'delete']);
  });
});

describe('PUT /api/accounting/supplier-orders/:id document discount validation', () => {
  test('200 edits a draft carrying null notes from the order editor', async () => {
    soFindExistingMock.mockResolvedValue(SAMPLE_ORDER);
    soUpdateMock.mockResolvedValue({ ...SAMPLE_ORDER, paymentTerms: 'immediate' });
    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { paymentTerms: 'immediate', notes: null },
    });

    expect(res.statusCode).toBe(200);
    expect(soUpdateMock).toHaveBeenCalled();
  });

  test('200 allows unrelated updates to preserve a legacy percentage discount above 100', async () => {
    soFindExistingMock.mockResolvedValue({
      ...SAMPLE_ORDER,
      discount: 150,
      discountType: 'percentage',
    });
    soUpdateMock.mockResolvedValue({ ...SAMPLE_ORDER, discount: 150, notes: 'edited' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { notes: 'edited' },
    });

    expect(res.statusCode).toBe(200);
    expect(soUpdateMock).toHaveBeenCalled();
  });

  test('200 allows updates that resend an unchanged legacy percentage discount above 100', async () => {
    soFindExistingMock.mockResolvedValue({
      ...SAMPLE_ORDER,
      discount: 150,
      discountType: 'percentage',
    });
    soLockExistingByIdMock.mockResolvedValue({
      ...SAMPLE_ORDER,
      discount: 150,
      discountType: 'percentage',
    });
    soUpdateMock.mockResolvedValue({ ...SAMPLE_ORDER, discount: 150, notes: 'edited' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { discount: 150, discountType: 'percentage', notes: 'edited' },
    });

    expect(res.statusCode).toBe(200);
    expect(soUpdateMock).toHaveBeenCalled();
  });

  test('400 rejects changing an over-100 currency discount to percentage', async () => {
    soFindExistingMock.mockResolvedValue({
      ...SAMPLE_ORDER,
      discount: 150,
      discountType: 'currency',
    });
    soLockExistingByIdMock.mockResolvedValue({
      ...SAMPLE_ORDER,
      discount: 150,
      discountType: 'currency',
    });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { discountType: 'percentage' },
    });

    expect(res.statusCode).toBe(400);
    expect(soUpdateMock).not.toHaveBeenCalled();
  });

  test('200 preserves each retained marker when editing a mixed supplier order', async () => {
    soFindExistingMock.mockResolvedValue(SAMPLE_ORDER);
    soUpdateMock.mockResolvedValue(SAMPLE_ORDER);
    soFindItemsForOrderMock.mockResolvedValue([
      { ...SAMPLE_ITEM, id: 'supplier-order-item-legacy', pricingSemanticsVersion: 1 },
      { ...SAMPLE_ITEM, id: 'supplier-order-item-current', pricingSemanticsVersion: 2 },
    ]);
    soReplaceItemsMock.mockResolvedValue([SAMPLE_ITEM]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: {
        items: [
          {
            id: 'supplier-order-item-legacy',
            productName: 'Legacy annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
          {
            id: 'supplier-order-item-current',
            productName: 'Current annual service',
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
      (soReplaceItemsMock.mock.calls[0][1] as Array<Record<string, unknown>>).map(
        (item) => item.pricingSemanticsVersion,
      ),
    ).toEqual([1, 2]);
  });
});

describe('POST /api/accounting/supplier-orders', () => {
  const validBody = {
    linkedQuoteId: 'sq-1',
    supplierId: 's-1',
    supplierName: 'Acme',
    items: [{ productName: 'Widget', quantity: 2, unitPrice: 100 }],
  };

  test('400 rejects a percentage document discount above 100%', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validBody, discount: 100.01, discountType: 'percentage' },
    });

    expect(res.statusCode).toBe(400);
    expect(soCreateMock).not.toHaveBeenCalled();
  });

  test('201 accepts a fixed-currency document discount above 100', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validBody, discount: 150, discountType: 'currency' },
    });

    expect(res.statusCode).toBe(201);
    expect(soCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ discount: 150, discountType: 'currency' }),
      expect.anything(),
    );
  });

  test('201 auto-generates an order id when omitted', async () => {
    sqFindItemsForQuoteMock.mockResolvedValue([{ pricingSemanticsVersion: 1 }]);
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validBody, notes: null },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).toHaveBeenCalledWith('supplier_order', {
      exec: expect.anything(),
      sourceCode: 'sq-1',
    });
    expect(soCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'SORD-2999-0001', notes: null }),
      expect.anything(),
    );
    expect(soInsertItemsMock.mock.calls[0][1][0]).toEqual(
      expect.objectContaining({ pricingSemanticsVersion: 1 }),
    );
    expect(JSON.parse(res.body).id).toBe('SORD-2999-0001');
  });

  test('201 preserves each source quote marker in a mixed supplier order', async () => {
    sqFindItemsForQuoteMock.mockResolvedValue([
      { id: 'supplier-quote-item-legacy', pricingSemanticsVersion: 1 },
      { id: 'supplier-quote-item-current', pricingSemanticsVersion: 2 },
    ]);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [
          {
            id: 'supplier-quote-item-legacy',
            productName: 'Legacy annual service',
            quantity: 1,
            unitPrice: 10,
            durationMonths: 12,
            durationUnit: 'years',
          },
          {
            id: 'supplier-quote-item-current',
            productName: 'Current annual service',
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
      (soInsertItemsMock.mock.calls[0][1] as Array<Record<string, unknown>>).map(
        (item) => item.pricingSemanticsVersion,
      ),
    ).toEqual([1, 2]);
  });

  test('201 inherits the automatic order code from a parseable linked supplier quote id', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validBody, linkedQuoteId: 'FORN_26_0045_manual' },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).toHaveBeenCalledWith('supplier_order', {
      exec: expect.anything(),
      sourceCode: 'FORN_26_0045_manual',
    });
  });

  test('201 preserves a caller-supplied order id', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: { ...validBody, id: 'MANUAL-SO-1' },
    });

    expect(res.statusCode).toBe(201);
    expect(allocateDocumentCodeMock).not.toHaveBeenCalled();
    expect(soCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'MANUAL-SO-1' }),
      expect.anything(),
    );
  });

  test('400 rejects a line discount to us above 100 percent', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [{ productName: 'Widget', quantity: 2, unitPrice: 100, discount: 100.01 }],
      },
    });

    expect(res.statusCode).toBe(400);
    expect(soInsertItemsMock).not.toHaveBeenCalled();
  });

  test('201 accepts the inclusive 100 percent line discount boundary', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [
          {
            productName: 'Widget',
            quantity: 2,
            unitType: 'days',
            unitPrice: 100,
            discount: 100,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(201);
    expect(soInsertItemsMock).toHaveBeenCalledWith(
      'SORD-2999-0001',
      [expect.objectContaining({ discount: 100, unitType: 'days' })],
      expect.anything(),
    );
  });

  test('201 treats omitted discounted markers as legacy while honoring explicit precise writes', async () => {
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders',
      headers: authHeader(),
      payload: {
        ...validBody,
        items: [
          { productName: 'Legacy', quantity: 150, unitPrice: 37.75, discount: 15 },
          {
            productName: 'Precise',
            quantity: 150,
            unitPrice: 37.75,
            discount: 15,
            legacyDiscountRounding: false,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(201);
    expect(soInsertItemsMock).toHaveBeenCalledWith(
      'SORD-2999-0001',
      [
        expect.objectContaining({ legacyDiscountRounding: true }),
        expect.objectContaining({ legacyDiscountRounding: false }),
      ],
      expect.anything(),
    );
  });
});

describe('GET /api/accounting/supplier-orders/:id/versions', () => {
  test('200 returns versions newest-first when order exists', async () => {
    soExistsByIdMock.mockResolvedValue(true);
    sovListForOrderMock.mockResolvedValue([SAMPLE_VERSION_ROW]);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/so-1/versions',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe('sov-1');
    expect(sovListForOrderMock).toHaveBeenCalledWith('so-1');
  });

  test('404 when order does not exist', async () => {
    soExistsByIdMock.mockResolvedValue(false);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/missing/versions',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
  });

  test('403 missing view permission', async () => {
    getRolePermissionsMock.mockResolvedValue([]);
    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/so-1/versions',
      headers: authHeader(),
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('GET /api/accounting/supplier-orders/:id/versions/:versionId', () => {
  test('200 returns version with snapshot scoped by both ids', async () => {
    sovFindByIdMock.mockResolvedValue(SAMPLE_VERSION);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.id).toBe('sov-1');
    expect(body.snapshot.order.id).toBe('so-1');
    expect(sovFindByIdMock).toHaveBeenCalledWith('so-1', 'sov-1');
  });

  test('200 defaults missing legacy rounding markers in a discounted snapshot', async () => {
    sovFindByIdMock.mockResolvedValue({
      ...SAMPLE_VERSION,
      snapshot: {
        ...SAMPLE_SNAPSHOT,
        items: [
          { ...SAMPLE_ITEM, quantity: 150, unitPrice: 37.75, discount: 15 },
          {
            ...SAMPLE_ITEM,
            id: 'ssi-precise',
            discount: 15,
            legacyDiscountRounding: false,
          },
        ],
      },
    });

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.snapshot.items[0].legacyDiscountRounding).toBe(true);
    expect(body.snapshot.items[1].legacyDiscountRounding).toBe(false);
  });

  test('404 when version not found (also covers cross-order ids)', async () => {
    sovFindByIdMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'GET',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-other',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/accounting/supplier-orders/:id/versions/:versionId/restore', () => {
  const setupHappyPath = () => {
    soFindLinkedInvoiceIdMock.mockResolvedValue(null);
    soLockExistingByIdMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'draft',
    });
    sovFindByIdMock.mockResolvedValue(SAMPLE_VERSION);
    soFindFullForSnapshotMock.mockResolvedValue({
      order: SAMPLE_ORDER,
      items: [SAMPLE_ITEM],
    });
    sovInsertMock.mockResolvedValue({ ...SAMPLE_VERSION_ROW, reason: 'restore' });
    suppliersExistsByIdMock.mockResolvedValue(true);
    productsGetSnapshotsMock.mockResolvedValue(
      new Map([['p-1', { productCost: 50, productMolPercentage: null }]]),
    );
    soRestoreSnapshotOrderMock.mockResolvedValue(SAMPLE_ORDER);
    soReplaceItemsMock.mockResolvedValue([SAMPLE_ITEM]);
  };

  test('200 happy path snapshots current then applies version atomically', async () => {
    setupHappyPath();

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.id).toBe('so-1');
    expect(body.items).toHaveLength(1);
    // TOCTOU guard: gate-read must use the FOR UPDATE helper, not the non-locking findExisting
    expect(soLockExistingByIdMock).toHaveBeenCalledWith('so-1', TX_SENTINEL);
    expect(soFindExistingMock).not.toHaveBeenCalled();

    // Pre-restore snapshot inserted with reason='restore'
    expect(sovInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'so-1', reason: 'restore', createdByUserId: 'u1' }),
      TX_SENTINEL,
    );
    // Reference checks ran (inside the same tx, so the executor is forwarded)
    expect(suppliersExistsByIdMock).toHaveBeenCalledWith('s-1', TX_SENTINEL);
    expect(productsGetSnapshotsMock).toHaveBeenCalledWith(['p-1'], TX_SENTINEL);
    // Order and items applied
    expect(soRestoreSnapshotOrderMock).toHaveBeenCalledWith(
      'so-1',
      expect.objectContaining({ supplierId: 's-1', supplierName: 'Acme' }),
      TX_SENTINEL,
    );
    expect(soReplaceItemsMock).toHaveBeenCalled();
    // Atomically wrapped
    expect(withDbTransactionMock).toHaveBeenCalled();
    // Audit logged
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'supplier_order.restored',
        entityType: 'supplier_order',
        entityId: 'so-1',
        details: expect.objectContaining({ toValue: 'sov-1' }),
      }),
    );
  });

  test('409 rejects restoring a snapshot with a percentage discount above 100%', async () => {
    setupHappyPath();
    sovFindByIdMock.mockResolvedValue({
      ...SAMPLE_VERSION,
      snapshot: {
        ...SAMPLE_SNAPSHOT,
        order: { ...SAMPLE_ORDER, discount: 100.01, discountType: 'percentage' as const },
      },
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body).error).toContain('invalid discount');
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
    expect(sovInsertMock).not.toHaveBeenCalled();
  });

  test('restores quantity/duration units and defaults legacy snapshot fields', async () => {
    setupHappyPath();
    // One duration-bearing item and one legacy item (snapshot predates duration → no keys).
    const durationItem = {
      ...SAMPLE_ITEM,
      id: 'ssi-dur',
      unitType: 'days' as const,
      legacyDiscountRounding: true,
      durationMonths: 24,
      durationUnit: 'years' as const,
    };
    const { unitType: _legacyUnitType, ...legacyItemBase } = SAMPLE_ITEM;
    const legacyItem = { ...legacyItemBase, id: 'ssi-legacy' };
    const legacyDiscountItem = {
      ...SAMPLE_ITEM,
      id: 'ssi-legacy-discount',
      quantity: 150,
      unitPrice: 37.75,
      discount: 15,
    };
    sovFindByIdMock.mockResolvedValue({
      ...SAMPLE_VERSION,
      snapshot: { ...SAMPLE_SNAPSHOT, items: [durationItem, legacyItem, legacyDiscountItem] },
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    const restoredItems = soReplaceItemsMock.mock.calls[0]?.[1] as Array<Record<string, unknown>>;
    expect(restoredItems[0]).toEqual(
      expect.objectContaining({
        unitType: 'days',
        legacyDiscountRounding: true,
        durationMonths: 24,
        durationUnit: 'years',
      }),
    );
    expect(restoredItems[1]).toEqual(
      expect.objectContaining({ unitType: 'hours', durationMonths: 1, durationUnit: 'months' }),
    );
    expect(restoredItems[2]).toEqual(expect.objectContaining({ legacyDiscountRounding: true }));
  });

  test('409 when linked invoice exists', async () => {
    soLockExistingByIdMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'draft',
    });
    soFindLinkedInvoiceIdMock.mockResolvedValue('inv-1');

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
    expect(sovInsertMock).not.toHaveBeenCalled();
  });

  test('404 when current order does not exist', async () => {
    soFindLinkedInvoiceIdMock.mockResolvedValue(null);
    soLockExistingByIdMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
    expect(soFindLinkedInvoiceIdMock).not.toHaveBeenCalled();
    expect(sovFindByIdMock).not.toHaveBeenCalled();
  });

  test('409 when order is non-draft', async () => {
    soFindLinkedInvoiceIdMock.mockResolvedValue(null);
    soLockExistingByIdMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'sent',
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
    expect(soFindLinkedInvoiceIdMock).not.toHaveBeenCalled();
    expect(sovFindByIdMock).not.toHaveBeenCalled();
  });

  test('409 when snapshot supplier no longer exists', async () => {
    setupHappyPath();
    suppliersExistsByIdMock.mockResolvedValue(false);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body).error).toContain('Snapshot supplier');
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
  });

  test('409 when snapshot product no longer exists', async () => {
    setupHappyPath();
    productsGetSnapshotsMock.mockResolvedValue(new Map());

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body).error).toContain('Snapshot product');
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
  });

  test('404 when version not found (and no cross-order leak)', async () => {
    soFindLinkedInvoiceIdMock.mockResolvedValue(null);
    soLockExistingByIdMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'draft',
    });
    sovFindByIdMock.mockResolvedValue(null);

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-other/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(404);
    // findById should be scoped on (orderId, versionId) so a foreign versionId returns null
    expect(sovFindByIdMock).toHaveBeenCalledWith('so-1', 'sov-other', TX_SENTINEL);
    expect(soRestoreSnapshotOrderMock).not.toHaveBeenCalled();
  });

  test('403 without update permission (view only)', async () => {
    getRolePermissionsMock.mockResolvedValue([
      'accounting.supplier_orders.history',
      'accounting.supplier_orders.view',
    ]);
    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });
    expect(res.statusCode).toBe(403);
  });

  test('snapshot product check skips null/empty productIds', async () => {
    setupHappyPath();
    sovFindByIdMock.mockResolvedValue({
      ...SAMPLE_VERSION,
      snapshot: {
        ...SAMPLE_SNAPSHOT,
        items: [
          { ...SAMPLE_ITEM, id: 'ssi-1', productId: null },
          { ...SAMPLE_ITEM, id: 'ssi-2', productId: '' },
          { ...SAMPLE_ITEM, id: 'ssi-3', productId: 'p-1' },
        ],
      },
    });

    const res = await testApp.inject({
      method: 'POST',
      url: '/api/accounting/supplier-orders/so-1/versions/sov-1/restore',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    expect(productsGetSnapshotsMock).toHaveBeenCalledWith(['p-1'], TX_SENTINEL);
  });
});

describe('PUT /api/accounting/supplier-orders/:id snapshots pre-update state', () => {
  test('preserves migrated rounding when an older client omits the additive marker', async () => {
    const legacyItem = { ...SAMPLE_ITEM, legacyDiscountRounding: true };
    soFindExistingMock.mockResolvedValue(SAMPLE_ORDER);
    soFindFullForSnapshotMock.mockResolvedValue({ order: SAMPLE_ORDER, items: [legacyItem] });
    soUpdateMock.mockResolvedValue(SAMPLE_ORDER);
    soReplaceItemsMock.mockResolvedValue([legacyItem]);

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: {
        items: [
          {
            id: SAMPLE_ITEM.id,
            productName: SAMPLE_ITEM.productName,
            quantity: 150,
            unitPrice: 37.75,
            discount: 15,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(soReplaceItemsMock.mock.calls[0]?.[1]?.[0]).toEqual(
      expect.objectContaining({ legacyDiscountRounding: true }),
    );
  });

  test('PUT with content changes inserts a snapshot inside the transaction', async () => {
    soFindExistingMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'draft',
    });
    soFindFullForSnapshotMock.mockResolvedValue({
      order: SAMPLE_ORDER,
      items: [SAMPLE_ITEM],
    });
    soUpdateMock.mockResolvedValue({ ...SAMPLE_ORDER, status: 'sent' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { status: 'sent' },
    });

    expect(res.statusCode).toBe(200);
    expect(soFindFullForSnapshotMock).toHaveBeenCalled();
    expect(sovInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'so-1', reason: 'update', createdByUserId: 'u1' }),
      TX_SENTINEL,
    );
  });

  test('PUT with id-only rename does NOT snapshot (no content change)', async () => {
    soFindExistingMock.mockResolvedValue({
      id: 'so-1',
      linkedQuoteId: null,
      supplierId: 's-1',
      supplierName: 'Acme',
      status: 'draft',
    });
    soRenameMock.mockResolvedValue({ ...SAMPLE_ORDER, id: 'so-1-renamed' });

    const res = await testApp.inject({
      method: 'PUT',
      url: '/api/accounting/supplier-orders/so-1',
      headers: authHeader(),
      payload: { id: 'so-1-renamed' },
    });

    expect(res.statusCode).toBe(200);
    expect(sovInsertMock).not.toHaveBeenCalled();
    expect(soFindFullForSnapshotMock).not.toHaveBeenCalled();
    // PK rename goes through the dedicated repo call (issue #621), not the generic update().
    expect(soRenameMock).toHaveBeenCalledWith('so-1', 'so-1-renamed', TX_SENTINEL);
    expect(soUpdateMock).not.toHaveBeenCalled();
  });
});
