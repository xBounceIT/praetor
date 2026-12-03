import { describe, expect, test } from 'bun:test';
import { createTrustProxySettings } from '../../utils/trust-proxy.ts';

describe('trust proxy configuration', () => {
  test('preserves explicit IP allowlists and disabling proxy trust', () => {
    expect(createTrustProxySettings(' 127.0.0.1,10.0.0.0/24 ', 'frontend').trustProxy).toBe(
      '127.0.0.1,10.0.0.0/24',
    );
    expect(createTrustProxySettings('false', 'frontend').trustProxy).toBe(false);
    expect(createTrustProxySettings(' yes ', undefined).trustProxy).toBe(true);
  });

  test('requires a proxy service address for the legacy Compose value', async () => {
    expect(createTrustProxySettings('1', undefined).trustProxy).toBe(false);
    expect(createTrustProxySettings('2', 'frontend').trustProxy).toBe(false);

    const settings = createTrustProxySettings('1', 'frontend', async (hostname) => {
      expect(hostname).toBe('frontend');
      return ['10.0.0.8', 'fd00::8'];
    });
    const { trustProxy } = settings;
    expect(typeof trustProxy).toBe('function');
    if (typeof trustProxy !== 'function') throw new Error('Expected a proxy trust function');
    expect(trustProxy('10.0.0.8', 0)).toBe(false);
    await settings.refreshProxyAddresses?.();
    expect(trustProxy('10.0.0.8', 0)).toBe(true);
    expect(trustProxy('::ffff:10.0.0.8', 0)).toBe(true);
    expect(trustProxy('fd00::8', 0)).toBe(true);
    expect(trustProxy('10.0.0.9', 0)).toBe(false);
    expect(trustProxy('10.0.0.8', 1)).toBe(false);
  });

  test('uses the direct connection when the proxy hostname cannot be resolved', async () => {
    const settings = createTrustProxySettings('1', 'frontend', async () => {
      throw new Error('DNS unavailable');
    });
    await settings.refreshProxyAddresses?.();
    const { trustProxy } = settings;
    if (typeof trustProxy !== 'function') throw new Error('Expected a proxy trust function');
    expect(trustProxy('10.0.0.8', 0)).toBe(false);
  });
});
