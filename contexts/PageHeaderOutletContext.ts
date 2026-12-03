import { createContext } from 'react';

// Undefined lets standalone views render their headers in place.
export const PageHeaderOutletContext = createContext<HTMLDivElement | null | undefined>(undefined);
