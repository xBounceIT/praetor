import type { ReactNode, Ref } from 'react';
import { PageActionRow } from '@/components/shared/PageActionRow';
import { TabsList } from '@/components/ui/tabs';

interface PageTabsBarProps {
  children: ReactNode;
  action?: ReactNode;
  actionRef?: Ref<HTMLDivElement>;
}

export function PageTabsBar({ children, action, actionRef }: PageTabsBarProps) {
  return (
    <PageActionRow action={action} actionRef={actionRef}>
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain">
        <TabsList
          variant="line"
          className="min-w-max justify-start px-1 py-1.5 group-data-[orientation=horizontal]/tabs:h-auto max-sm:[&_svg]:hidden"
        >
          {children}
        </TabsList>
      </div>
    </PageActionRow>
  );
}
