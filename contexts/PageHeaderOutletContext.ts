import { createContext } from 'react';

// Undefined lets standalone views render their headers in place.
export const PageHeaderOutletContext = createContext<
  | {
      title: HTMLSpanElement | null;
      details: HTMLDivElement | null;
    }
  | undefined
>(undefined);
