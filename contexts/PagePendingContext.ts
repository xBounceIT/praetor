import { createContext, createElement, use, useEffect, useState } from 'react';
import ModulePendingScreen from '@/components/shared/ModulePendingScreen';

export const pendingScreen = createElement(ModulePendingScreen);
export const PagePendingContext = createContext<typeof pendingScreen | null>(pendingScreen);

// Pass the combined pending state of the page's initial requests. Once the
// view settles (including errors), retries and refreshes keep their own UI.
// A changed key (e.g. another month) is a local reload even if the first
// response hasn't arrived. Unmounting the route discards this state.
export function usePagePending(pending: boolean, requestKey: string | number = 0) {
  const screen = use(PagePendingContext);
  const [firstKey, setFirstKey] = useState(pending ? requestKey : null);
  const initial = pending && firstKey === requestKey;
  useEffect(() => {
    if (!initial) setFirstKey(null);
  }, [initial]);
  return initial ? screen : null;
}
