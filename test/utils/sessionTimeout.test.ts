import { expect, test } from 'bun:test';
import {
  getSessionTimeoutThresholds,
  normalizeSessionIdleTimeoutMinutes,
} from '../../utils/sessionTimeout';

test('applies the same inclusive inactivity bounds as the server', () => {
  expect(normalizeSessionIdleTimeoutMinutes(4)).toBe(30);
  expect(normalizeSessionIdleTimeoutMinutes(5)).toBe(5);
  expect(normalizeSessionIdleTimeoutMinutes(1440)).toBe(1440);
  expect(normalizeSessionIdleTimeoutMinutes(1441)).toBe(30);
});

test('warns and signs out according to the earlier server-reported session deadline', () => {
  const expiry = Date.now() + 2 * 60_000;
  const thresholds = getSessionTimeoutThresholds(30, expiry);
  expect(thresholds.absoluteSessionExpiresAtMs).toBe(expiry);
  expect(thresholds.logoutAfterMs).toBeLessThanOrEqual(2 * 60_000);
  expect(thresholds.warnAfterMs).toBeLessThan(thresholds.logoutAfterMs);
});
