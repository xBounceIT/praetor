import { createContext, useSyncExternalStore } from 'react';
import type { Settings } from '../services/api/contracts';

export type Density = NonNullable<Settings['density']>;
type ResolvedDensity = Exclude<Density, 'auto'>;
export const DensityContext = createContext<ResolvedDensity>('standard');

export const STANDARD_WINDOW = { width: 1600, height: 1000 } as const;

// Use the logical browser window, including its frame. Unlike the content
// viewport it stays stable during desktop page zoom in Chromium, and neither
// the scrollbar nor changing the app's density can change its dimensions.
function windowDensity(): ResolvedDensity {
  const { outerWidth, outerHeight } = window;
  if (!(outerWidth > 0 && outerHeight > 0)) return 'standard';
  return outerWidth < STANDARD_WINDOW.width || outerHeight < STANDARD_WINDOW.height
    ? 'compact'
    : 'standard';
}

function subscribeToWindow(notify: () => void) {
  window.addEventListener('resize', notify);
  window.addEventListener('focus', notify);
  return () => {
    window.removeEventListener('resize', notify);
    window.removeEventListener('focus', notify);
  };
}

const noSubscription = () => () => {};

export function useResolvedDensity(preference: Density): ResolvedDensity {
  return useSyncExternalStore(
    preference === 'auto' ? subscribeToWindow : noSubscription,
    () => (preference === 'auto' ? windowDensity() : preference),
    () => (preference === 'auto' ? 'standard' : preference),
  );
}
