import { createContext, use, useLayoutEffect } from 'react';

// Undefined lets standalone views render their headers in place.
export const PageHeaderOutletContext = createContext<
  | {
      title: HTMLSpanElement | null;
      details: HTMLDivElement | null;
      setPageTab: (label: string | undefined) => void;
    }
  | undefined
>(undefined);

// Only page-level navigation contributes a tab. The view owns selection and permissions.
export function usePageTab(label: string | undefined) {
  const setPageTab = use(PageHeaderOutletContext)?.setPageTab;
  useLayoutEffect(() => {
    if (!setPageTab || !label) return;
    setPageTab(label);
    return () => setPageTab(undefined);
  }, [label, setPageTab]);
}
