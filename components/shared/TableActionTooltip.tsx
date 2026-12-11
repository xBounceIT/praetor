import type { ReactElement, ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

// StandardTable also uses the action and its label to build its row menus.
export const TableActionTooltip = ({
  label,
  children,
}: {
  label: ReactNode;
  children: () => ReactElement;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span className="inline-flex">{children()}</span>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);
