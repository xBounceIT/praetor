import { isIP } from 'node:net';

export const parseTrustProxyEnv = (value: string | undefined): false | string[] => {
  const setting = value?.trim().toLowerCase();
  if (!setting || setting === 'false') return false;

  const proxies = setting.split(',').map((proxy) => proxy.trim());
  for (const proxy of proxies) {
    const [address, prefix, extra] = proxy.split('/');
    const family = isIP(address);
    if (
      !family ||
      extra !== undefined ||
      (prefix !== undefined &&
        (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (family === 4 ? 32 : 128)))
    ) {
      throw new Error('Set TRUST_PROXY to false or a list of trusted proxy IPs/CIDRs');
    }
  }
  return proxies;
};
