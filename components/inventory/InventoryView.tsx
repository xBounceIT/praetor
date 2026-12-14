import { Clock3, Eye, History, Pencil, Settings2, Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  inventoryApi,
  terms,
  type Asset,
  type AssetDirectory,
  type CatalogOption,
  type InventoryPage,
  type Subscription,
} from '@/services/api/inventory';
import { formatDateOnlyForLocale } from '@/utils/date';
import { expiryBucket, subscriptionCosts, newItem } from '@/utils/inventory';
import { formatDecimal } from '@/utils/numbers';
import { hasPermission } from '@/utils/permissions';
import HeaderAddButton from '../shared/HeaderAddButton';
import { PageHeader } from '../shared/PageHeader';
import SelectControl from '../shared/SelectControl';
import StandardTable, { type Column } from '../shared/StandardTable';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { CatalogDialog, FlagsDialog, HistoryDialog } from './InventoryDialogs';
import InventoryEditor from './InventoryEditor';

type Props = { view: InventoryPage; permissions: string[]; currency: string };
type Item = Asset | Subscription;
const emptyDirectory: AssetDirectory = { assets: [], people: [], catalog: [] };
type Dialog =
  | { kind: 'edit'; item: Item }
  | { kind: 'history'; asset: Asset }
  | { kind: 'flags'; userId: string }
  | { kind: 'catalog'; option: CatalogOption['kind'] };
const dueDate = (row: Item) => ('code' in row ? row.warrantyUntil : row.expiresOn);
const title = (row: Item) => ('code' in row ? row.code : row.product);
const description = (row: Item) =>
  'code' in row ? [row.brand, row.model].filter(Boolean).join(' ') : row.supplier;

export default function InventoryView({ view, permissions, currency }: Props) {
  const { t, i18n } = useTranslation('inventory');
  const mobile = useIsMobile();
  const personal = view === 'inventory/personal';
  const services = view === 'inventory/subscriptions';
  const resource = services ? 'inventory.subscriptions' : 'inventory.assets';
  const canCreate = hasPermission(permissions, resource + '.create');
  const canUpdate = hasPermission(permissions, resource + '.update');
  const canManage = hasPermission(permissions, 'inventory.catalog.update');
  const [directory, setDirectory] = useState(emptyDirectory);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState(services ? 'activeOnly' : '');
  const [expiry, setExpiry] = useState('');
  const [dialog, setDialog] = useState<Dialog>();
  const [limit, setLimit] = useState(10);
  const close = () => setDialog(undefined);
  const refresh = () => setRevision((r) => r + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (services) {
          const rows = await inventoryApi.subscriptions(signal);
          if (!signal.aborted) setSubscriptions(rows);
        } else {
          const data = await inventoryApi.assets(signal);
          if (!signal.aborted) setDirectory(data);
        }
        if (!signal.aborted) setFailed(false);
      } catch {
        if (!signal.aborted) {
          setFailed(true);
          setDialog(undefined);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, services]);

  const options = new Map(directory.catalog.map((o) => [o.id, o]));
  const people = new Map(directory.people.map((p) => [p.id, p]));
  const types = directory.catalog.filter((c) => c.kind === 'type');
  const assets = directory.assets.filter((row) => (row.placement === 'personal') === personal);
  const all: Item[] = services ? subscriptions : assets;
  const match = query.trim().toLocaleLowerCase();
  const rows = all.filter((row) => {
    if (type && row.type !== type) return false;
    if (expiry && expiryBucket(dueDate(row)) !== expiry) return false;
    if ('code' in row) {
      if (
        personal &&
        status &&
        (status === 'available' ? row.userId !== null : row.userId !== status)
      )
        return false;
      if (!personal && status && row.placement !== status) return false;
    } else if (status && row.active !== (status === 'activeOnly')) return false;
    return [title(row), description(row), 'code' in row ? row.serial : null]
      .join(' ')
      .toLocaleLowerCase()
      .includes(match);
  });

  const money = (amount: number | null) =>
    amount === null ? '—' : formatDecimal(amount) + ' ' + currency;
  const date = (value: string) => formatDateOnlyForLocale(value, i18n.language);
  const typeName = (row: Item) =>
    'code' in row ? (options.get(row.type)?.name ?? '—') : t(row.type);
  const target = (row: Item) => {
    if (!('code' in row)) return t(row.active ? 'active' : 'inactive');
    if (row.placement === 'personal')
      return row.userId ? (people.get(row.userId)?.name ?? t('restricted')) : t('available');
    return [t(row.placement === 'internal' ? 'internalUse' : 'transferred'), row.destination]
      .filter(Boolean)
      .join(' · ');
  };
  const showFlags = (userId: string) => setDialog({ kind: 'flags', userId });
  const assignment = (row: Item) => {
    if (!('code' in row))
      return (
        <Badge data-standard-table-preserve-style="" variant={row.active ? 'secondary' : 'outline'}>
          {target(row)}
        </Badge>
      );
    const user = row.userId ? people.get(row.userId) : undefined;
    return user ? (
      <div data-standard-table-preserve-style="" className="flex flex-col items-start gap-1">
        <Button
          variant="link"
          className="h-auto max-w-full p-0 whitespace-normal break-words"
          onClick={() => showFlags(user.id)}
        >
          {user.name}
        </Button>
        <div className="flex flex-wrap gap-1">
          {user.flagIds.map((id) => {
            const flag = options.get(id);
            return (
              flag && (
                <Badge
                  variant="secondary"
                  className="max-w-full whitespace-normal wrap-anywhere"
                  key={id}
                >
                  {flag.name}
                  {!flag.active && ' · ' + t('inactiveOption')}
                </Badge>
              )
            );
          })}
        </div>
      </div>
    ) : (
      <span className="whitespace-normal wrap-anywhere">{target(row)}</span>
    );
  };
  const expiryLabel = (row: Item) => {
    const due = dueDate(row);
    if (!due) return <span className="text-muted-foreground">{t('none')}</span>;
    const bucket = expiryBucket(due);
    return (
      <div
        data-standard-table-preserve-style=""
        className="flex flex-wrap items-center gap-2 tabular-nums"
      >
        {date(due)}
        {bucket === 'expired' && <Badge variant="destructive">{t(bucket)}</Badge>}
        {bucket === 'soon' && (
          <Badge
            variant="outline"
            className="border-amber-500/50 text-amber-800 dark:text-amber-300"
          >
            <Clock3 />
            {t(bucket)}
          </Badge>
        )}
      </div>
    );
  };
  const edit = (item: Item) => setDialog({ kind: 'edit', item });
  const actions = (row: Item) => (
    <div className="flex items-center gap-1">
      {'code' in row && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('history') + ' ' + title(row)}
          title={t('history')}
          onClick={() => setDialog({ kind: 'history', asset: row })}
        >
          <History />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t(canUpdate ? 'edit' : 'details') + ' ' + title(row)}
        title={t(canUpdate ? 'edit' : 'details')}
        onClick={() => edit(row)}
      >
        {canUpdate ? <Pencil /> : <Eye />}
      </Button>
    </div>
  );
  const columns: Column<Item>[] = [
    {
      id: 'item',
      header: t(services ? 'product' : 'asset'),
      accessorFn: title,
      cell: ({ row }) => (
        <div data-standard-table-preserve-style="" className="whitespace-normal wrap-anywhere">
          <strong>{title(row)}</strong>
          <p className="text-xs text-muted-foreground">{description(row)}</p>
        </div>
      ),
    },
    { id: 'type', header: t('type'), accessorFn: typeName },
    {
      id: 'target',
      header: t(services ? 'status' : personal ? 'assignee' : 'placement'),
      accessorFn: target,
      cell: ({ row }) => assignment(row),
    },
    services
      ? {
          id: 'frequency',
          header: t('billingFrequency'),
          accessorFn: (row) => ('billingFrequency' in row ? t(row.billingFrequency) : ''),
        }
      : {
          id: 'effective',
          header: t('effectiveOn'),
          accessorFn: (row) => ('effectiveOn' in row ? row.effectiveOn : ''),
          cell: ({ value }) => date(String(value)),
        },
    {
      id: 'expiry',
      header: t(services ? 'expiresOn' : 'warranty'),
      accessorFn: dueDate,
      cell: ({ row }) => expiryLabel(row),
    },
    {
      accessorKey: 'amount',
      header: t('amount'),
      align: 'right',
      cell: ({ row }) => money(row.amount),
    },
    {
      id: 'actions',
      header: t('actions'),
      minWidth: services ? 68 : 104,
      inlineActions: true,
      sticky: 'right',
      disableFiltering: true,
      disableSorting: true,
      cell: ({ row }) => actions(row),
    },
  ];
  const choices = (keys: readonly string[]) => keys.map((id) => ({ id, name: t(id) }));
  const statusChoices = services
    ? choices(['activeOnly', 'inactiveOnly'])
    : personal
      ? [...choices(['available']), ...directory.people]
      : [
          { id: 'internal', name: t('internalUse') },
          { id: 'transferred', name: t('transferred') },
        ];
  const metrics = services
    ? Object.entries(subscriptionCosts(subscriptions)).map(([key, value]) => [key, money(value)])
    : [
        ['assetsCount', assets.length],
        [
          personal ? 'availableCount' : 'transferredCount',
          assets.filter((a) => (personal ? !a.userId : a.placement === 'transferred')).length,
        ],
        ['upcomingWarranty', assets.filter((a) => expiryBucket(a.warrantyUntil) === 'soon').length],
        ['outdated', assets.filter((a) => expiryBucket(a.warrantyUntil) === 'expired').length],
      ];
  const tableLabel = t(services ? 'services' : personal ? 'assignable' : 'stock');
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title={t(services ? 'subscriptions' : personal ? 'personal' : 'internal')}
        actions={
          !services &&
          !failed &&
          !loading && (
            <>
              {personal && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => showFlags(directory.people[0]?.id ?? '')}
                >
                  <Tags />
                  {t('flags')}
                </Button>
              )}
              {canManage && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDialog({ kind: 'catalog', option: 'type' })}
                  >
                    <Settings2 />
                    {t('types')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDialog({ kind: 'catalog', option: personal ? 'flag' : 'recipient' })
                    }
                  >
                    <Settings2 />
                    {t(personal ? 'manageFlags' : 'recipients')}
                  </Button>
                </>
              )}
            </>
          )
        }
        primaryAction={
          canCreate && (
            <HeaderAddButton
              disabled={loading || failed}
              onClick={() => edit(newItem(view, directory))}
            >
              {t(services ? 'newSubscription' : 'newAsset')}
            </HeaderAddButton>
          )
        }
      />
      {failed ? (
        <div role="alert">
          {t('loadError')}{' '}
          <Button variant="outline" onClick={refresh}>
            {t('retry')}
          </Button>
        </div>
      ) : loading ? (
        <p>{t('common:states.loading')}</p>
      ) : (
        <>
          <div className="space-y-2">
            {services && (
              <h2 className="text-sm font-medium text-muted-foreground">{t('costs')}</h2>
            )}
            <Card className="grid grid-cols-2 gap-3 px-4 py-3 md:grid-cols-4">
              {metrics.map(([key, value]) => (
                <div key={key}>
                  <p className="text-xs text-muted-foreground">{t(String(key))}</p>
                  <p className="text-lg font-semibold tabular-nums wrap-anywhere">{value}</p>
                </div>
              ))}
            </Card>
          </div>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-[minmax(15rem,2fr)_repeat(3,minmax(10rem,1fr))]">
            <Input
              className="col-span-2 xl:col-span-1"
              type="search"
              aria-label={t(services ? 'searchServices' : 'searchAssets')}
              placeholder={t(services ? 'searchServices' : 'searchAssets')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <SelectControl
              labelClassName="sr-only"
              label={t('type')}
              id="filter-type"
              value={type}
              options={[{ id: '', name: t('allTypes') }, ...(services ? choices(terms) : types)]}
              onChange={(v) => setType(String(v))}
            />
            <SelectControl
              labelClassName="sr-only"
              label={t(services ? 'status' : personal ? 'assignee' : 'placement')}
              id="filter-status"
              value={status}
              options={[
                { id: '', name: t(services ? 'all' : personal ? 'allPeople' : 'allPlacements') },
                ...statusChoices,
              ]}
              searchable={personal}
              onChange={(v) => setStatus(String(v))}
            />
            <SelectControl
              className="col-span-2 xl:col-span-1"
              labelClassName="sr-only"
              label={t('expiry')}
              id="filter-expiry"
              value={expiry}
              options={[
                { id: '', name: t('allDates') },
                ...choices(['expired', 'soon', 'later', 'none']),
              ]}
              onChange={(v) => setExpiry(String(v))}
            />
          </div>
          {!mobile ? (
            <StandardTable<Item>
              persistenceKey={view}
              title={tableLabel}
              data={rows}
              columns={columns}
              getRowId={(row) => row.id}
              emptyState={t('empty')}
            />
          ) : (
            <div className="space-y-3">
              {!rows.length && <p>{t('empty')}</p>}
              {rows.slice(0, limit).map((row) => (
                <Card key={row.id} className="gap-3 p-4 text-sm wrap-anywhere">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <strong className="text-base">{title(row)}</strong>
                      <p className="text-muted-foreground">
                        {[typeName(row), description(row)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {actions(row)}
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      {assignment(row)}
                      {'effectiveOn' in row && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {date(row.effectiveOn)}
                        </p>
                      )}
                    </div>
                    <strong className="shrink-0 text-right whitespace-nowrap tabular-nums">
                      {money(row.amount)}
                      {'billingFrequency' in row && (
                        <span className="block text-xs font-normal">{t(row.billingFrequency)}</span>
                      )}
                    </strong>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-2 text-xs">
                    <span className="text-muted-foreground">
                      {t(services ? 'expiresOn' : 'warranty')}
                    </span>
                    {expiryLabel(row)}
                  </div>
                </Card>
              ))}
              {rows.length > limit && (
                <Button variant="outline" onClick={() => setLimit((v) => v + 10)}>
                  {t('more')}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {dialog?.kind === 'edit' && (
        <InventoryEditor
          view={view}
          initial={dialog.item}
          directory={directory}
          currency={currency}
          readOnly={!!dialog.item.id && !canUpdate}
          close={close}
          refresh={refresh}
        />
      )}
      {dialog?.kind === 'catalog' && (
        <CatalogDialog kind={dialog.option} directory={directory} refresh={refresh} close={close} />
      )}
      {dialog?.kind === 'flags' && (
        <FlagsDialog
          initialUserId={dialog.userId}
          canUpdate={canUpdate}
          directory={directory}
          refresh={refresh}
          close={close}
        />
      )}
      {dialog?.kind === 'history' && <HistoryDialog asset={dialog.asset} close={close} />}
    </section>
  );
}
