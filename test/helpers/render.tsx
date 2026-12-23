import type { RenderOptions, RenderResult } from '@testing-library/react';
import { render as rtlRender } from '@testing-library/react';
import type { ReactNode } from 'react';
import { TooltipProvider } from '../../components/ui/tooltip';
import { ActionContext } from '../../contexts/actionContext';
import type { ActionId } from '../../server/utils/actionCatalog';

export const render = (ui: ReactNode, options?: RenderOptions): RenderResult => {
  const result = rtlRender(<TooltipProvider>{ui}</TooltipProvider>, options);
  const rerender = (nextUi: ReactNode) =>
    result.rerender(<TooltipProvider>{nextUi}</TooltipProvider>);
  return { ...result, rerender };
};

export const renderWithActions =
  (...grants: ActionId[]): typeof render =>
  (ui, options) =>
    render(ui, {
      wrapper: ({ children }) => (
        <ActionContext.Provider value={grants}>{children}</ActionContext.Provider>
      ),
      ...options,
    });
