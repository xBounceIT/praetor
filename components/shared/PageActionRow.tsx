import type { ReactNode, Ref } from 'react';
import { cn } from '@/lib/utils';

interface PageActionRowProps {
  children?: ReactNode;
  action?: ReactNode;
  actionRef?: Ref<HTMLDivElement>;
}

export function PageActionRow({ children, action, actionRef }: PageActionRowProps) {
  return (
    <div
      data-slot="page-action-row"
      className="flex min-w-0 items-center gap-2 border-b border-border pb-1"
    >
      {children}
      <div
        ref={actionRef}
        className={cn(
          'ml-auto flex min-w-0 shrink-0 justify-end py-1 empty:hidden max-sm:[&_button]:px-3!',
          children ? 'max-w-2/5 sm:max-w-3/5' : 'max-w-full',
        )}
      >
        {action}
      </div>
    </div>
  );
}
