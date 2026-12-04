import { lookup } from 'node:dns/promises';
import type { FastifyServerOptions } from 'fastify';

const ADDRESS_CACHE_MS = 5_000;

const lookupAddresses = async (hostname: string): Promise<string[]> =>
  (await lookup(hostname, { all: true })).map(({ address }) => address);

const normalizeAddress = (address: string): string => address.replace(/^::ffff:/i, '');

type TrustProxySettings = {
  trustProxy: NonNullable<FastifyServerOptions['trustProxy']>;
  refreshProxyAddresses?: () => Promise<void>;
};

export const createTrustProxySettings = (
  value: string | undefined,
  proxyHost: string | undefined,
  resolveAddresses = lookupAddresses,
): TrustProxySettings => {
  const configured = value?.trim() ?? '';
  const normalized = configured.toLowerCase();
  if (normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return { trustProxy: true };
  }
  if (!normalized || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return { trustProxy: false };
  }
  if (!/^\d+$/.test(normalized)) {
    return { trustProxy: configured };
  }

  // Compose's legacy single-hop value requires the known proxy service's address.
  const hostname = proxyHost?.trim();
  if (Number(normalized) !== 1 || !hostname) {
    return { trustProxy: false };
  }

  let trustedAddresses = new Set<string>();
  let expiresAt = 0;
  let pending: Promise<void> | undefined;

  return {
    trustProxy: (address, hop) =>
      hop === 0 &&
      typeof address === 'string' &&
      Date.now() < expiresAt &&
      trustedAddresses.has(normalizeAddress(address)),
    refreshProxyAddresses: async () => {
      if (Date.now() < expiresAt) return;
      pending ??= resolveAddresses(hostname)
        .then((addresses) => {
          trustedAddresses = new Set(addresses.map(normalizeAddress));
        })
        .catch(() => {
          trustedAddresses.clear();
        })
        .finally(() => {
          expiresAt = Date.now() + ADDRESS_CACHE_MS;
          pending = undefined;
        });
      await pending;
    },
  };
};
