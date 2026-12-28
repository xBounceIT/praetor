import { useTranslation } from 'react-i18next';

export default function ModulePendingScreen() {
  const { t } = useTranslation('common');

  return (
    <div className="flex h-[calc(100vh-180px)] min-h-[420px] items-center justify-center rounded-lg border border-border bg-card text-card-foreground shadow-sm">
      <div className="text-center">
        <i className="fa-solid fa-circle-notch fa-spin text-3xl text-primary mb-3" />
        <p className="text-sm font-medium text-muted-foreground">{t('common:states.loading')}</p>
      </div>
    </div>
  );
}
