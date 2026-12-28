import { type FC, type ReactNode, useInsertionEffect } from 'react';
import type { TablePageSize } from '../utils/tablePageSize';
import { CurrentUserIdContext, ViewRoleContext } from './currentUserIdContext';
import { type Density, DensityContext, useResolvedDensity } from './densityContext';
import { TablePageSizeContext } from './tablePageSizeContext';

// Carries the authenticated user's id so components deep in the tree (StandardTable, the project
// dashboard) can compute view ownership without prop-drilling a user object through every level.
// Defaults to `undefined` so reads outside a provider (e.g. in isolated tests) are null-safe.
export const CurrentUserIdProvider: FC<{
  role?: string;
  userId: string | undefined;
  defaultTableRowsPerPage?: TablePageSize | null;
  density?: Density;
  children: ReactNode;
}> = ({ userId, role, defaultTableRowsPerPage = null, density: preference = 'auto', children }) => {
  const density = useResolvedDensity(userId ? preference : 'standard');
  // Portaled menus and dialogs live outside the app root. Apply tokens before
  // descendant layout effects measure headers, even on the first authenticated render.
  useInsertionEffect(() => {
    if (density !== 'compact') return;
    document.body.dataset.density = density;
    return () => {
      delete document.body.dataset.density;
    };
  }, [density]);

  return (
    <CurrentUserIdContext.Provider key={JSON.stringify([userId, role])} value={userId}>
      <ViewRoleContext.Provider value={role}>
        <TablePageSizeContext.Provider value={defaultTableRowsPerPage}>
          <DensityContext.Provider value={density}>{children}</DensityContext.Provider>
        </TablePageSizeContext.Provider>
      </ViewRoleContext.Provider>
    </CurrentUserIdContext.Provider>
  );
};
