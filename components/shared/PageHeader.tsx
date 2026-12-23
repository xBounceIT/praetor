import { type ReactNode, use } from 'react';
import { createPortal } from 'react-dom';

import { PageActionRow } from '@/components/shared/PageActionRow';
import { PageHeaderOutletContext } from '@/contexts/PageHeaderOutletContext';

interface PageHeaderProps {
  title: ReactNode;
  primaryAction?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, primaryAction, actions }: PageHeaderProps) {
  const outlet = use(PageHeaderOutletContext);
  const heading = (
    <div data-slot="page-header" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
      {!outlet && (
        <h1 className="min-w-0 flex-[1_1_12rem] text-xl font-semibold wrap-anywhere md:text-2xl">
          {title}
        </h1>
      )}
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );

  return (
    <>
      {outlet?.title && createPortal(title, outlet.title)}
      {!outlet && heading}
      {outlet?.details && actions && createPortal(heading, outlet.details)}
      {primaryAction && <PageActionRow action={primaryAction} />}
    </>
  );
}
