import { describe, expect, test } from 'bun:test';
import { parseTrustProxyEnv } from '../../utils/trust-proxy.ts';

describe('trust proxy configuration', () => {
  test('uses the peer address unless proxy trust is configured', () => {
    for (const setting of [undefined, '', ' FALSE ']) {
      expect(parseTrustProxyEnv(setting)).toBe(false);
    }
  });

  test('accepts explicit ingress peer addresses and CIDRs', () => {
    expect(parseTrustProxyEnv(' 127.0.0.1, 10.0.0.0/24, FD00::8, fd00::/64 ')).toEqual([
      '127.0.0.1',
      '10.0.0.0/24',
      'fd00::8',
      'fd00::/64',
    ]);
  });

  test('rejects ambiguous, unrestricted, or malformed settings', () => {
    for (const setting of ['true', '1', 'frontend', '0.0.0.0/0', '::/0', '127.0.0.1/33']) {
      expect(() => parseTrustProxyEnv(setting)).toThrow('trusted proxy IPs/CIDRs');
    }
  });
});
