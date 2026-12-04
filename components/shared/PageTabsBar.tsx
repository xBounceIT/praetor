import type { ReactNode, Ref } from 'react';
import { TabsList } from '@/components/ui/tabs';

interface PageTabsBarProps {
  children: ReactNode;
  action?: ReactNode;
  actionRef?: Ref<HTMLDivElement>;
}

export function PageTabsBar({ children, action, actionRef }: PageTabsBarProps) {
  return (
    <div
      data-slot="page-tabs-bar"
      className="flex min-w-0 items-center gap-2 border-b border-border pb-1"
    >
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain">
        <TabsList
          variant="line"
          className="min-w-max justify-start px-1 py-1.5 group-data-[orientation=horizontal]/tabs:h-auto max-sm:[&_svg]:hidden"
        >
          {children}
        </TabsList>
      </div>
      <div
        ref={actionRef}
        className="flex max-w-2/5 shrink-0 justify-end py-1 empty:hidden max-sm:[&>button]:px-3! sm:max-w-3/5"
      >
        {action}
      </div>
    </div>
  );
}
