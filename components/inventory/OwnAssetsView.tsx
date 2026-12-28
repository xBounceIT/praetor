import { Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePagePending } from '@/contexts/PagePendingContext';
import { inventoryApi, type OwnAsset, type OwnInventory } from '@/services/api/inventory';
import { formatDateOnlyForLocale } from '@/utils/date';
import { PageHeader } from '../shared/PageHeader';
import StandardTable, { type Column } from '../shared/StandardTable';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import TextValue from './TextValue';

export default function OwnAssetsView() {
  const { t, i18n } = useTranslation('inventory');
  const [inventory, setInventory] = useState<OwnInventory>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const pagePending = usePagePending(!inventory && !failed, revision);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const refresh = () => setRevision((r) => r + 1);
    setInventory(undefined);
    setFailed(false);
    void inventoryApi
      .ownAssets(signal)
      .then((data) => {
        if (!signal.aborted) setInventory(data);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
    };
  }, [revision]);

  const textColumn = (field: keyof OwnAsset, label: string = field): Column<OwnAsset> => ({
    accessorKey: field,
    header: t(label),
    cell: ({ value }) => <TextValue value={value == null ? null : String(value)} />,
  });
  const date = (value: unknown) =>
    value ? formatDateOnlyForLocale(String(value), i18n.language) : '—';
  const columns: Column<OwnAsset>[] = [
    textColumn('code'),
    textColumn('typeName', 'type'),
    textColumn('model'),
    textColumn('brand'),
    textColumn('serial'),
    {
      accessorKey: 'effectiveOn',
      header: t('assignedOn'),
      filterFormat: date,
      cell: ({ value }) => date(value),
    },
    {
      accessorKey: 'warrantyUntil',
      header: t('warranty'),
      filterFormat: date,
      cell: ({ value }) => date(value),
    },
  ];
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader title={t('ownAssets')} />
      {failed ? (
        <div role="alert">
          {t('loadError')}{' '}
          <Button variant="outline" onClick={() => setRevision((r) => r + 1)}>
            {t('retry')}
          </Button>
        </div>
      ) : !inventory ? (
        (pagePending ?? <p>{t('common:states.loading')}</p>)
      ) : (
        <>
          <Card className="min-w-0 gap-3 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Tags aria-hidden="true" className="size-4 text-muted-foreground" />
              {t('myFlags')}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {!inventory.flags.length && (
                <p className="text-sm text-muted-foreground">{t('noAssignedFlags')}</p>
              )}
              {inventory.flags.map((flag) => (
                <Badge
                  key={flag.id}
                  variant={flag.active ? 'secondary' : 'outline'}
                  className="max-w-full"
                >
                  <span className="whitespace-normal wrap-anywhere">
                    {flag.name}
                    {!flag.active && ' · ' + t('inactiveOption')}
                  </span>
                </Badge>
              ))}
            </div>
          </Card>
          {/* A saved filter on a shared device can refer to another person's equipment. */}
          <StandardTable<OwnAsset>
            suppressSavedView
            showConfigurationControls={false}
            persistenceKey="inventory/own"
            title={t('assignable')}
            data={inventory.assets}
            columns={columns}
            getRowId={(row) => row.id}
            emptyState={t('empty')}
          />
        </>
      )}
    </section>
  );
}
