import type React from 'react';
import type { TablePageSize } from '../utils/tablePageSize';
import { CurrentUserIdContext } from './currentUserIdContext';
import { TablePageSizeContext } from './tablePageSizeContext';

// Carries the authenticated user's id so components deep in the tree (StandardTable, the project
// dashboard) can compute view ownership without prop-drilling a user object through every level.
// Defaults to `undefined` so reads outside a provider (e.g. in isolated tests) are null-safe.
export const CurrentUserIdProvider: React.FC<{
  userId: string | undefined;
  defaultTableRowsPerPage?: TablePageSize | null;
  children: React.ReactNode;
}> = ({ userId, defaultTableRowsPerPage = null, children }) => (
  <CurrentUserIdContext.Provider value={userId}>
    <TablePageSizeContext.Provider value={defaultTableRowsPerPage}>
      {children}
    </TablePageSizeContext.Provider>
  </CurrentUserIdContext.Provider>
);
