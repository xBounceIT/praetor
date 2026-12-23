import { describe, expect, test } from 'bun:test';
import type { Subscription } from '../../services/api/inventory';
import { expiryBucket, subscriptionCosts, newItem } from '../../utils/inventory';
import { hasViewAccess } from '../../utils/permissions';

describe('internal inventory', () => {
  test('calendar days include today and day 30 across a year boundary', () => {
    const today = '2026-12-14';
    expect(expiryBucket(null, today)).toBe('none');
    expect(expiryBucket('2026-12-13', today)).toBe('expired');
    expect(expiryBucket(today, today)).toBe('soon');
    expect(expiryBucket('2027-01-13', today)).toBe('soon');
    expect(expiryBucket('2027-01-14', today)).toBe('later');
  });
  test('separates known active costs by cadence and distinguishes zero from unrecorded', () => {
    const row = (
      billingFrequency: Subscription['billingFrequency'],
      amount: number | null,
      active = true,
    ): Subscription => ({
      id: 'test',
      version: 1,
      product: 'Demo',
      supplier: 'Demo',
      type: 'term',
      amount,
      active,
      billingFrequency,
      expiresOn: '2026-06-01',
      purchasedOn: null,
      invoiceNumber: null,
      notes: null,
    });
    expect(
      subscriptionCosts([
        row('annual', null),
        row('annual', 50, false),
        row('one_time', 400),
        row('monthly', 0.1),
        row('monthly', 0.2),
        row('quarterly', 0),
      ]),
    ).toEqual({ annual: null, monthly: 0.3, one_time: 400, quarterly: 0 });
  });
  test('uses a configured active type and leaves new assets available', () => {
    const directory = {
      people: [],
      assets: [],
      catalog: [
        {
          id: 'pc',
          version: 1,
          kind: 'type' as const,
          scope: 'personal' as const,
          active: false,
          name: 'PC',
        },
        {
          id: 'custom',
          version: 1,
          kind: 'type' as const,
          scope: 'internal' as const,
          active: true,
          name: 'Dock',
        },
      ],
    };
    expect(newItem('inventory/personal', directory)).toMatchObject({
      type: '',
      placement: 'personal',
      userId: null,
      amount: null,
    });
    expect(newItem('inventory/internal', directory)).toMatchObject({
      type: 'custom',
      placement: 'internal',
      userId: null,
    });
  });
  test('keeps subscription access separate from both equipment views', () => {
    const personal = ['inventory.own_assets.view'];
    expect(hasViewAccess(personal, 'inventory/personal')).toBe(true);
    expect(hasViewAccess(personal, 'inventory/internal')).toBe(false);
    expect(hasViewAccess(personal, 'inventory/subscriptions')).toBe(false);
    expect(hasViewAccess([], 'inventory/personal')).toBe(false);
    expect(hasViewAccess(['inventory.catalog.update'], 'inventory/personal')).toBe(false);
    const assets = ['inventory.assets.view'];
    expect(hasViewAccess(assets, 'inventory/personal')).toBe(true);
    expect(hasViewAccess(assets, 'inventory/internal')).toBe(true);
    expect(hasViewAccess(assets, 'inventory/subscriptions')).toBe(false);
    expect(hasViewAccess(['inventory.subscriptions.view'], 'inventory/internal')).toBe(false);
    expect(hasViewAccess(['inventory.assets.update'], 'inventory/personal')).toBe(false);
  });
});
