import { buildViewDeepLink, parseViewHash } from './hashCanonicalization';

// Keep the selection on the individual history entry, out of the shared URL.
// pushState and replaceState do not fire hashchange.
export function syncProjectDetail(userId: string, projectId: string | null) {
  // A restored detail already owns its entry. Never push it back after
  // ProjectDetailRoute has replaced an unusable entry with the list.
  if (!projectId) return;
  const hash = buildViewDeepLink('projects/detail');
  if (window.location.hash !== hash) {
    window.history.pushState({ userId, projectId }, '', hash);
  }
}

export function readProjectId(userId: string): string | null {
  const state = window.history.state;
  return state?.userId === userId && typeof state.projectId === 'string' && state.projectId.trim()
    ? state.projectId
    : null;
}

// Jumping between two jobs skips the list and fires popstate without hashchange.
export function subscribeProjectDetail(userId: string, select: (id: string | null) => void) {
  const restore = () => {
    if (parseViewHash(window.location.hash).path === 'projects/detail') {
      select(readProjectId(userId));
    }
  };
  window.addEventListener('popstate', restore);
  return () => window.removeEventListener('popstate', restore);
}

export function replaceProjectDetail() {
  if (parseViewHash(window.location.hash).path === 'projects/detail') {
    window.history.replaceState(null, '', buildViewDeepLink('projects/manage'));
  }
}
