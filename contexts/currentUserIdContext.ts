import { createContext } from 'react';

export const CurrentUserIdContext = createContext<string | undefined>(undefined);

export const ViewRoleContext = createContext<string | undefined>(undefined);

// Colons cannot appear unescaped in either component. Ownerless keys predate
// authenticated storage and cannot safely be attributed to the next login.
export const viewStorageScope = (id?: string, role?: string) =>
  id ? ':' + encodeURIComponent(id) + ':' + encodeURIComponent(role ?? '') : '';
