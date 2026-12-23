import { createContext, use } from 'react';
import type { ActionId } from '../server/utils/actionCatalog';

export const ActionContext = createContext<readonly string[]>([]);
export const useAction = (action: ActionId) => use(ActionContext).includes(action);
