import type { View } from '../types';
import { buildViewDeepLink, parseViewHash } from './hashCanonicalization';

// Better Auth always returns to /. Keep only the in-app view and filter in this tab.
// Even an empty value marks an attempt, so a missing session cookie cannot cause a loop.
const pendingKey = 'praetor.ssoReturnHash';

export function readSsoEntry(validViews: readonly View[]) {
  let pending: string | null = null;
  try {
    pending = window.sessionStorage.getItem(pendingKey);
  } catch {
    // If storage is unavailable, starting an automatic attempt will fail closed.
  }
  const hash = window.location.hash || (window.location.pathname === '/' && pending) || '';
  const view = parseViewHash(hash);
  const destination = validViews.find((path) => path === view.path);
  const returnHash = destination
    ? buildViewDeepLink(destination, view.filterId)
    : view.path === 'settings'
      ? '#/settings'
      : '';
  return {
    view,
    returnHash,
    allowAutoSso: pending === null && view.path !== 'login',
  };
}

export function rememberSsoEntry(hash: string) {
  try {
    window.sessionStorage.setItem(pendingKey, hash);
    return true;
  } catch {
    return false;
  }
}

export function clearSsoEntry() {
  try {
    window.sessionStorage.removeItem(pendingKey);
  } catch {
    // Manual login still works without tab storage.
  }
}
