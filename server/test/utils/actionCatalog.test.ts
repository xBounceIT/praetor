import { describe, expect, test } from 'bun:test';
import type { FastifyRequest, FastifyReply } from 'fastify';
import {
  guardDocumentFields,
  guardProjectFields,
  requireAction,
  requireDocumentStatus,
} from '../../middleware/actionGuard.ts';
import {
  actionIds,
  definitionFor,
  isAction,
  isReadAction,
  missingRequirements,
  canReadCosts,
} from '../../utils/actionCatalog.ts';
import { hasPermission } from '../../utils/permissions.ts';
import { projectAmounts } from '../../utils/projectEconomics.ts';

const requestFor = (permissions: string[], body: object = {}) =>
  ({ user: { permissions }, method: 'PUT', body }) as FastifyRequest;
function response() {
  const result = {
    statusCode: 200,
    code(n: number) {
      this.statusCode = n;
      return this;
    },
    send() {
      return this;
    },
  };
  return result as unknown as FastifyReply;
}
describe('Action catalog', () => {
  test('every declared grant works in isolation and denies missing, unrelated and unknown grants', async () => {
    for (const id of actionIds) {
      const check = requireAction(id);
      const allowed = response();
      await check(requestFor([id]), allowed);
      expect(allowed.statusCode, id).toBe(200);
      const denied = response();
      await check(requestFor(actionIds.filter((other) => other !== id)), denied);
      expect(denied.statusCode, id).toBe(403);
      expect(missingRequirements(id, actionIds), id).toEqual([]);
      for (const group of definitionFor(id).requires ?? []) {
        expect(group.length).toBeGreaterThan(0);
        for (const parent of group) expect(isAction(parent), parent).toBe(true);
      }
    }
    for (const id of ['__proto__', 'constructor', 'unknown.verb', 'projects.economics.*']) {
      expect(hasPermission([id], id)).toBe(false);
      expect(isReadAction(id)).toBe(false);
    }
  });
  test('revenue and cost grants never confer scope or write access', async () => {
    const input = {
      name: 'Example',
      revenue: 102,
      cost: 100,
      totalRevenue: 102,
      profit: 2,
      margin: 2,
      hourlyCost: 20,
      budgetUsedPct: 98,
      periodCost: 100,
      costToDate: 100,
    };
    expect<Partial<typeof input>>(projectAmounts(input, ['reports.cost.view'])).toEqual({
      name: 'Example',
    });
    expect(input.revenue).toBe(102);
    expect(canReadCosts(['reports.cost.view'])).toBe(false);
    expect(canReadCosts(['projects.economics.view'])).toBe(false);
    expect(canReadCosts(['projects.economics.view', 'reports.cost.view'])).toBe(true);
    for (const field of [{ revenue: null }, { revenue: 0 }, { revenue: 12 }]) {
      for (const extra of [
        [],
        ['projects.economics.view'],
        ['projects.economics.edit'],
        ['projects.economics.view', 'projects.economics.edit'],
      ]) {
        const granted = ['projects.manage_all.update', ...extra];
        const reply = response();
        await guardProjectFields(requestFor(granted, field), reply);
        expect(reply.statusCode).toBe(extra.length === 2 ? 200 : 403);
        expect(hasPermission(granted, 'projects.manage_all.view')).toBe(false);
      }
    }
  });
  test('ordinary document content edits require no state transition', async () => {
    for (const resource of [
      'sales.client_quotes',
      'sales.client_offers',
      'accounting.clients_orders',
      'accounting.supplier_orders',
    ] as const) {
      const guard = guardDocumentFields(resource);
      const grants = [resource + '.update'];
      const reply = response();
      await guard(requestFor(grants, { description: 'Updated' }), reply);
      expect(reply.statusCode).toBe(200);
      await expect(
        guard(requestFor(grants, { status: 'draft' }), response()),
      ).rejects.toMatchObject({
        statusCode: 403,
      });
    }
  });
  test('approval, denial, reopen and payment checks are independent even on restored state', async () => {
    for (const resource of ['sales.client_offers', 'accounting.clients_orders'] as const) {
      for (const [status, operation] of [
        ['accepted', 'accept'],
        ['confirmed', 'accept'],
        ['denied', 'deny'],
        ['draft', 'transition'],
      ]) {
        const bare = requestFor([resource + '.update'], { status });
        expect(() => requireDocumentStatus(bare, resource, status)).toThrow();
        await expect(guardDocumentFields(resource)(bare, response())).rejects.toMatchObject({
          statusCode: 403,
        });
        const allowed = response();
        await guardDocumentFields(resource)(
          requestFor([resource + '.update', resource + '.' + operation], { status }),
          allowed,
        );
        expect(allowed.statusCode).toBe(200);
      }
    }
    for (const resource of [
      'accounting.clients_invoices',
      'accounting.supplier_invoices',
    ] as const) {
      for (const body of [{ amountPaid: 0 }, { status: 'paid' }]) {
        const denied = response(),
          allowed = response();
        const grants = [resource + '.update', resource + '.transition'];
        await guardDocumentFields(resource)(requestFor(grants, body), denied);
        await guardDocumentFields(resource)(
          requestFor([...grants, resource + '.payment'], body),
          allowed,
        );
        expect(denied.statusCode).toBe(403);
        expect(allowed.statusCode).toBe(200);
      }
    }
  });
});
