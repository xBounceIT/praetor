import { describe, expect, test } from 'bun:test';
import type { Subscription } from '../../services/api/inventory';
import { assetMetrics, expiryBucket, subscriptionCosts, newItem } from '../../utils/inventory';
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
  test('counts placements and warranties using the same calendar day for the whole register', () => {
    const dates = [null, '2026-12-13', '2026-12-14', '2027-01-13', '2027-01-14'];
    const personal = dates.map((warrantyUntil, index) => ({
      placement: 'personal' as const,
      userId: index < 3 ? 'u' : null,
      warrantyUntil,
    }));
    const internal = dates.map((warrantyUntil, index) => ({
      placement: index === 0 ? ('transferred' as const) : ('internal' as const),
      userId: null,
      warrantyUntil,
    }));
    expect(assetMetrics(personal, true, '2026-12-14')).toEqual({
      placementCount: 2,
      soon: 2,
      expired: 1,
    });
    expect(assetMetrics(internal, false, '2026-12-15')).toEqual({
      placementCount: 1,
      soon: 2,
      expired: 2,
    });
    expect(assetMetrics([], false)).toEqual({ placementCount: 0, soon: 0, expired: 0 });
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
