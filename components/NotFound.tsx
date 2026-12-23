import { Compass, House } from 'lucide-react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';

import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyMedia } from '@/components/ui/empty';

export interface NotFoundProps {
  onReturn: () => void;
}

const NotFound: React.FC<NotFoundProps> = ({ onReturn }) => {
  const { t } = useTranslation('common');

  return (
    <>
      <PageHeader
        title={t('notFound.title')}
        primaryAction={
          <Button size="lg" onClick={onReturn}>
            <House aria-hidden="true" />
            {t('notFound.return')}
          </Button>
        }
      />
      <Empty className="min-h-[70vh] border-none animate-in fade-in zoom-in animation-duration-500">
        <div className="relative flex select-none items-center justify-center">
          <span className="text-[8rem] font-black leading-none tracking-tighter text-muted-foreground/20 sm:text-[10rem]">
            404
          </span>
          <EmptyMedia
            variant="icon"
            className="absolute size-16 rounded-2xl bg-primary/10 text-primary"
          >
            <Compass
              aria-hidden="true"
              className="size-8 animate-in fade-in zoom-in animation-duration-500"
            />
          </EmptyMedia>
        </div>
        <EmptyDescription>{t('notFound.message')}</EmptyDescription>
      </Empty>
    </>
  );
};

export default NotFound;
