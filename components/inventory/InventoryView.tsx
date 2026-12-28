import {
  AlertTriangle,
  ArrowRightLeft,
  Receipt,
  Boxes,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CalendarSync,
  ChevronDown,
  Shapes,
  Building2,
  Clock3,
  Eye,
  History,
  PackageCheck,
  Pencil,
  Settings2,
  Tags,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePagePending } from '@/contexts/PagePendingContext';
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
import { RESALE_BILLING_FREQUENCIES } from '@/types';
import {
  dateOnlyStringToLocalDate,
  formatDateOnlyForLocale,
  getLocalDateString,
} from '@/utils/date';
import { assetMetrics, expiryBucket, subscriptionCosts, newItem } from '@/utils/inventory';
import { formatDecimal } from '@/utils/numbers';
import { hasPermission, hasViewAccess } from '@/utils/permissions';
import HeaderAddButton from '../shared/HeaderAddButton';
import { PageHeader } from '../shared/PageHeader';
import StandardTable, { type Column } from '../shared/StandardTable';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import ArchiveDialog from './ArchiveDialog';
import { CatalogDialog, FlagsDialog, HistoryDialog } from './InventoryDialogs';
import InventoryEditor from './InventoryEditor';
import OwnAssetsView from './OwnAssetsView';
import TextValue from './TextValue';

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
const costIcons = {
  one_time: Receipt,
  monthly: CalendarDays,
  quarterly: CalendarRange,
  annual: CalendarSync,
};

const activeSubscriptions = { status: ['active'] };

function dateFilter(values: (string | null)[], language: string) {
  const filterKeys = new Map<string, string>();
  const dates = new Set(values);
  // Older views stored formatted dates without their locale. Prefer the current
  // locale when two different dates share the same translated label.
  const locales = new Set([language, 'it', 'en']);
  for (const locale of Array.from(locales).reverse()) {
    const format = new Intl.DateTimeFormat(locale);
    for (const value of dates) {
      if (value) filterKeys.set(format.format(dateOnlyStringToLocalDate(value)), value);
    }
  }
  return { filterKeys, restoreFilterValue: (value: string) => filterKeys.get(value) ?? value };
}

function useInventoryDay() {
  const [today, setToday] = useState(() => getLocalDateString());
  useEffect(() => {
    let timer: number;
    const sync = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setToday(getLocalDateString(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(sync, midnight.getTime() - now.getTime());
    };
    sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return today;
}

export default function InventoryView(props: Props) {
  if (!hasViewAccess(props.permissions, props.view)) return null;
  if (
    props.view === 'inventory/personal' &&
    !hasPermission(props.permissions, 'inventory.assets.view')
  )
    return <OwnAssetsView />;
  return <InventoryRegister key={props.view} {...props} />;
}

function InventoryRegister({ view, permissions, currency }: Props) {
  const { t, i18n } = useTranslation('inventory');
  const mobile = useIsMobile();
  const personal = view === 'inventory/personal';
  const services = view === 'inventory/subscriptions';
  const scope = personal ? 'personal' : 'internal';
  const resource = services ? 'inventory.subscriptions' : 'inventory.assets';
  const canCreate = hasPermission(permissions, resource + '.create');
  const canUpdate = hasPermission(permissions, resource + '.update');
  const typeActions = {
    add: hasPermission(permissions, 'inventory.assets.add_type'),
    edit: hasPermission(permissions, 'inventory.assets.edit_type'),
    remove: hasPermission(permissions, 'inventory.assets.remove_type'),
  };
  const canManageTypes = Object.values(typeActions).some(Boolean);
  const canManage = hasPermission(permissions, 'inventory.catalog.update');
  const [directory, setDirectory] = useState(emptyDirectory);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const pagePending = usePagePending(loading);
  const today = useInventoryDay();
  const translatedFilter = (keys: readonly string[]) => ({
    filterKeys: new Map(keys.map((key) => [t(key), key])),
    restoreFilterValue: (value: string) =>
      keys.find((key) => t(key, { lng: 'it' }) === value || t(key, { lng: 'en' }) === value) ??
      value,
  });
  const expiryFilter = useMemo(
    () => dateFilter((services ? subscriptions : directory.assets).map(dueDate), i18n.language),
    [services, subscriptions, directory.assets, i18n.language],
  );
  const effectiveFilter = useMemo(
    () =>
      dateFilter(
        directory.assets.map((row) => row.effectiveOn),
        i18n.language,
      ),
    [directory.assets, i18n.language],
  );
  const [dialog, setDialog] = useState<Dialog>();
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
          const data = await inventoryApi.assets(scope, signal);
          if (!signal.aborted) setDirectory(data);
        }
        if (!signal.aborted) setFailed(false);
      } catch {
        if (!signal.aborted) {
          setFailed(true);
          // A post-save refresh may finish after the next subscription editor opens.
          if (!services) setDialog(undefined);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, services, scope]);

  const options = new Map(directory.catalog.map((o) => [o.id, o]));
  const people = new Map(
    directory.people.map((person) => {
      const flags = person.flagIds
        .flatMap((id) => options.get(id) ?? [])
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
      return [person.id, { ...person, flags }];
    }),
  );
  const assets = directory.assets.filter((row) => (row.placement === 'personal') === personal);
  const subscriptionRows = useMemo(
    () => subscriptions.slice(),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- TanStack caches localized, day-dependent values by data reference.
    [subscriptions, i18n.language, today],
  );
  const rows: Item[] = services ? subscriptionRows : assets;

  const money = (amount: number | null) =>
    amount === null ? '—' : formatDecimal(amount) + ' ' + currency;
  const date = (value: string) => formatDateOnlyForLocale(value, i18n.language);
  const typeName = (row: Item) =>
    'code' in row ? (options.get(row.type)?.name ?? '—') : t(row.type);
  const showFlags = (userId: string) => setDialog({ kind: 'flags', userId });
  const assignee = (row: Item) =>
    'userId' in row && row.userId ? people.get(row.userId) : undefined;
  const flagName = (flag: CatalogOption) =>
    flag.active ? flag.name : flag.name + ' · ' + t('inactiveOption');
  const alerts = (row: Item) => t(expiryBucket(dueDate(row), today));
  const edit = (item: Item) => setDialog({ kind: 'edit', item });
  const actions = (row: Item) => (
    <div className="flex items-center gap-1">
      {'code' in row && hasPermission(permissions, 'inventory.assets.history') && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={mobile ? t('history') : t('history') + ' ' + title(row)}
          title={t('history')}
          onClick={() => setDialog({ kind: 'history', asset: row })}
        >
          <History />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t(canUpdate ? 'edit' : 'details') + (mobile ? '' : ' ' + title(row))}
        title={t(canUpdate ? 'edit' : 'details')}
        onClick={() => edit(row)}
      >
        {canUpdate ? <Pencil /> : <Eye />}
      </Button>
    </div>
  );
  const textColumn = (
    id: string,
    label: string,
    accessorFn: (row: Item) => string | null,
    minWidth?: number,
  ): Column<Item> => ({
    id,
    header: t(label),
    accessorFn,
    minWidth,
    cell: ({ value }) => <TextValue value={value == null ? null : String(value)} />,
  });
  const status: Column<Item> = {
    id: 'status',
    ...translatedFilter(services ? ['active', 'inactive'] : ['internalUse', 'transferred']),
    header: t('status'),
    accessorFn: (row) =>
      'active' in row
        ? t(row.active ? 'active' : 'inactive')
        : t(row.placement === 'internal' ? 'internalUse' : 'transferred'),
    cell: ({ row, value }) => (
      <Badge
        data-standard-table-preserve-style=""
        variant={'active' in row && !row.active ? 'outline' : 'secondary'}
      >
        {value}
      </Badge>
    ),
  };
  const personalColumns: Column<Item>[] = [
    {
      id: 'target',
      ...translatedFilter(['available', 'restricted']),
      header: t('assignee'),
      accessorFn: (row) =>
        assignee(row)?.name ?? ('userId' in row && row.userId ? t('restricted') : t('available')),
      cell: ({ row, value }) => {
        const user = assignee(row);
        return user ? (
          <Button
            variant="link"
            data-standard-table-preserve-style=""
            className="block h-auto max-w-full truncate p-0 text-left"
            onClick={() => showFlags(user.id)}
          >
            {user.name}
          </Button>
        ) : (
          value
        );
      },
    },
    {
      id: 'flags',
      header: t('flagColumn'),
      accessorFn: (row) => assignee(row)?.flags.map(flagName).join(', ') ?? '',
      cell: ({ row, value }) => {
        const user = assignee(row);
        if (!user?.flags.length) return '—';
        const { flags } = user;
        return (
          <Button
            data-standard-table-preserve-style=""
            variant="ghost"
            className="h-auto max-w-full justify-start gap-1 p-0"
            onClick={() => showFlags(user.id)}
            aria-label={t('flags') + ' · ' + user.name + ' · ' + value}
          >
            {flags.slice(0, 2).map((flag) => (
              <Badge
                key={flag.id}
                variant={flag.active ? 'secondary' : 'outline'}
                className="min-w-0 shrink"
              >
                <span className="truncate">{flagName(flag)}</span>
              </Badge>
            ))}
            {flags.length > 2 && <Badge variant="outline">+{flags.length - 2}</Badge>}
          </Button>
        );
      },
    },
  ];
  const amount: Column<Item> = {
    accessorKey: 'amount',
    header: t('amount'),
    align: 'right',
    cell: ({ row }) => money(row.amount),
  };
  const columns: Column<Item>[] = [
    textColumn('item', services ? 'product' : 'code', title, services ? 186 : 150),
    ...(services
      ? [
          textColumn('supplier', 'supplier', (row) => row.supplier),
          amount,
          {
            ...textColumn('frequency', 'billingFrequency', (row) =>
              'billingFrequency' in row ? t(row.billingFrequency) : null,
            ),
            ...translatedFilter(RESALE_BILLING_FREQUENCIES),
          },
        ]
      : [
          textColumn('type', 'type', typeName),
          ...(personal
            ? personalColumns
            : [
                status,
                textColumn(
                  'destination',
                  'placement',
                  (row) => {
                    if (!('destination' in row)) return null;
                    return row.recipientId
                      ? (options.get(row.recipientId)?.name ?? row.destination)
                      : row.destination;
                  },
                  190,
                ),
              ]),
        ]),
    {
      id: 'expiry',
      ...expiryFilter,
      header: t(services ? 'expiresOn' : 'warranty'),
      accessorFn: dueDate,
      filterFormat: (value) => (value ? date(String(value)) : t('none')),
      cell: ({ value }) => (value ? date(String(value)) : '—'),
    },
    {
      id: 'alerts',
      ...translatedFilter(['expired', 'soon', 'later', 'none']),
      header: t('alerts'),
      accessorFn: alerts,
      cell: ({ row, value }) => {
        const bucket = expiryBucket(dueDate(row), today);
        if (bucket === 'expired')
          return (
            <Badge data-standard-table-preserve-style="" variant="destructive">
              {value}
            </Badge>
          );
        if (bucket === 'soon')
          return (
            <Badge
              data-standard-table-preserve-style=""
              variant="outline"
              className="border-amber-500/50 text-amber-800 dark:text-amber-300"
            >
              <Clock3 />
              {value}
            </Badge>
          );
        return (
          <span data-standard-table-preserve-style="" className="text-muted-foreground">
            {value}
          </span>
        );
      },
    },
    ...(services
      ? [status, { ...textColumn('type', 'type', typeName), ...translatedFilter(terms) }]
      : [
          amount,
          textColumn('model', 'model', (row) => ('model' in row ? row.model : null)),
          textColumn('brand', 'brand', (row) => ('brand' in row ? row.brand : null)),
          textColumn('serial', 'serial', (row) => ('serial' in row ? row.serial : null)),
          {
            id: 'effective',
            ...effectiveFilter,
            header: t('effectiveOn'),
            accessorFn: (row: Item) => ('effectiveOn' in row ? row.effectiveOn : null),
            cell: ({ value }) => date(String(value)),
            filterFormat: (value) => date(String(value)),
          } satisfies Column<Item>,
        ]),
    {
      id: 'actions',
      header: t('actions'),
      minWidth: mobile ? 64 : services ? 68 : 104,
      inlineActions: !mobile,
      sticky: 'right',
      disableFiltering: true,
      disableSorting: true,
      cell: ({ row }) => actions(row),
    },
  ];

  const counts = services ? null : assetMetrics(assets, personal, today);
  const metrics = !counts
    ? Object.entries(subscriptionCosts(subscriptions)).map(([key, value]) => ({
        key,
        value: money(value),
        icon: costIcons[key as keyof typeof costIcons],
      }))
    : [
        { key: 'assetsCount', value: assets.length, icon: Boxes },
        {
          key: personal ? 'availableCount' : 'transferredCount',
          value: counts.placementCount,
          icon: personal ? PackageCheck : ArrowRightLeft,
        },
        {
          key: 'upcomingWarranty',
          value: counts.soon,
          icon: CalendarClock,
        },
        {
          key: 'outdated',
          value: counts.expired,
          icon: AlertTriangle,
        },
      ];
  const showTools = !services && !failed && !loading;
  const canArchive =
    showTools && directory.fullVisibility && hasPermission(permissions, 'inventory.assets.history');
  const tableLabel = t(services ? 'services' : personal ? 'assignable' : 'stock');
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title={t(services ? 'subscriptions' : personal ? 'personal' : 'internal')}
        primaryAction={
          ((showTools && (personal || canManage || canManageTypes)) || canArchive || canCreate) && (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              {canArchive && <ArchiveAction canCreate={canCreate} />}
              {showTools && personal && (
                <Button
                  variant="outline"
                  size="sm"
                  title={t('flags')}
                  onClick={() => showFlags(directory.people[0]?.id ?? '')}
                >
                  <Tags />
                  <span className="max-[380px]:sr-only">{t('flags')}</span>
                </Button>
              )}
              {showTools && (canManage || canManageTypes) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" title={t('configuration')}>
                      <Settings2 />
                      <span className="max-sm:sr-only">{t('configuration')}</span>
                      <ChevronDown className="max-sm:hidden" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {canManageTypes && (
                      <DropdownMenuItem
                        onSelect={() => setDialog({ kind: 'catalog', option: 'type' })}
                      >
                        <Shapes />
                        {t(personal ? 'personalTypes' : 'internalTypes')}
                      </DropdownMenuItem>
                    )}
                    {canManage && (
                      <DropdownMenuItem
                        onSelect={() =>
                          setDialog({ kind: 'catalog', option: personal ? 'flag' : 'recipient' })
                        }
                      >
                        {personal ? <Tags /> : <Building2 />}
                        {t(personal ? 'manageFlags' : 'recipients')}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {canCreate && (
                <HeaderAddButton
                  disabled={loading || failed}
                  onClick={() => edit(newItem(view, directory))}
                >
                  {t(services ? 'newSubscription' : 'newAsset')}
                </HeaderAddButton>
              )}
            </div>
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
        (pagePending ?? <p>{t('common:states.loading')}</p>)
      ) : (
        <>
          <div
            role={services ? 'group' : undefined}
            aria-label={services ? t('costs') : undefined}
            className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 lg:grid-cols-4"
          >
            {metrics.map(({ key, value, icon: Icon }) => (
              <Card key={key} className="min-w-0 flex-row items-center gap-2 px-4 py-3">
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground sm:size-5"
                />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{t(key)}</p>
                  <p className="truncate text-base font-semibold tabular-nums sm:text-lg">
                    <TextValue value={String(value)} />
                  </p>
                </div>
              </Card>
            ))}
          </div>
          <StandardTable<Item>
            persistenceKey={view}
            title={tableLabel}
            data={rows}
            columns={columns}
            localFallbackFilterState={services ? activeSubscriptions : undefined}
            getRowId={(row) => row.id}
            emptyState={t('empty')}
          />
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
      {dialog?.kind === 'catalog' &&
        (dialog.option === 'type' ? canManageTypes : canManage) &&
        showTools && (
          <CatalogDialog
            typeActions={typeActions}
            key={scope}
            scope={scope}
            kind={dialog.option}
            directory={directory}
            refresh={refresh}
            close={close}
          />
        )}
      {dialog?.kind === 'flags' && (
        <FlagsDialog
          initialUserId={dialog.userId}
          canUpdate={canUpdate && hasPermission(permissions, 'inventory.assets.flags')}
          directory={directory}
          refresh={refresh}
          close={close}
        />
      )}
      {dialog?.kind === 'history' && <HistoryDialog asset={dialog.asset} close={close} />}
    </section>
  );
}

// Keep archive navigation local so opening it doesn't invalidate the register's AutoFit measurements.
function ArchiveAction({ canCreate }: { canCreate: boolean }) {
  const { t } = useTranslation('inventory');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <History />
        {t('archive')}
      </Button>
      {open && <ArchiveDialog close={() => setOpen(false)} canCreate={canCreate} />}
    </>
  );
}
