import { type ReactNode, use } from 'react';
import { createPortal } from 'react-dom';

import { PageActionRow } from '@/components/shared/PageActionRow';
import { PageHeaderOutletContext } from '@/contexts/PageHeaderOutletContext';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  primaryAction?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, primaryAction, actions }: PageHeaderProps) {
  const outlet = use(PageHeaderOutletContext);
  const heading = (
    <div data-slot="page-header" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
      {(!outlet || subtitle) && (
        <div className="min-w-0 flex-[1_1_12rem] wrap-anywhere">
          {!outlet && <h1 className="text-xl font-semibold md:text-2xl">{title}</h1>}
          {subtitle && (
            <div
              className={
                outlet
                  ? 'mt-0.5 text-sm text-sidebar-foreground/80'
                  : 'mt-0.5 text-sm text-muted-foreground'
              }
            >
              {subtitle}
            </div>
          )}
        </div>
      )}
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );

  return (
    <>
      {outlet?.title && createPortal(title, outlet.title)}
      {!outlet && heading}
      {outlet?.details && (subtitle || actions) && createPortal(heading, outlet.details)}
      {primaryAction && <PageActionRow action={primaryAction} />}
    </>
  );
}
