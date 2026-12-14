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
import { useIsMobile } from '@/hooks/use-mobile';
import {
  inventoryApi,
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
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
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
const costIcons = {
  one_time: Receipt,
  monthly: CalendarDays,
  quarterly: CalendarRange,
  annual: CalendarSync,
};

// Keep the complete value available to keyboard and touch users even when the column is narrow.
function TextValue({ value }: { value: string | null }) {
  if (!value) return '—';
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="block h-auto max-w-full truncate p-0 text-left text-[length:inherit] font-[inherit]"
          title={value}
        >
          {value}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-w-[calc(100vw-2rem)] text-sm wrap-anywhere" align="start">
        {value}
      </PopoverContent>
    </Popover>
  );
}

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
  const activeLabel = t('active');
  const initialFilterState = useMemo(
    () => (services ? { status: [activeLabel] } : undefined),
    [services, activeLabel],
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
  const people = new Map(
    directory.people.map((person) => {
      const flags = person.flagIds
        .flatMap((id) => options.get(id) ?? [])
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
      return [person.id, { ...person, flags }];
    }),
  );
  const assets = directory.assets.filter((row) => (row.placement === 'personal') === personal);
  const rows: Item[] = services ? subscriptions : assets;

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
  const alerts = (row: Item) => t(expiryBucket(dueDate(row)));
  const edit = (item: Item) => setDialog({ kind: 'edit', item });
  const actions = (row: Item) => (
    <div className="flex items-center gap-1">
      {'code' in row && (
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
      minWidth: 252,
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
          textColumn('frequency', 'billingFrequency', (row) =>
            'billingFrequency' in row ? t(row.billingFrequency) : null,
          ),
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
                  (row) => ('destination' in row ? row.destination : null),
                  190,
                ),
              ]),
        ]),
    {
      id: 'expiry',
      header: t(services ? 'expiresOn' : 'warranty'),
      accessorFn: dueDate,
      filterFormat: (value) => (value ? date(String(value)) : t('none')),
      cell: ({ value }) => (value ? date(String(value)) : '—'),
    },
    {
      id: 'alerts',
      header: t('alerts'),
      accessorFn: alerts,
      cell: ({ row, value }) => {
        const bucket = expiryBucket(dueDate(row));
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
      ? [status, textColumn('type', 'type', typeName)]
      : [
          amount,
          textColumn('model', 'model', (row) => ('model' in row ? row.model : null)),
          textColumn('brand', 'brand', (row) => ('brand' in row ? row.brand : null)),
          textColumn('serial', 'serial', (row) => ('serial' in row ? row.serial : null)),
          {
            id: 'effective',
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

  const metrics = services
    ? Object.entries(subscriptionCosts(subscriptions)).map(([key, value]) => ({
        key,
        value: money(value),
        icon: costIcons[key as keyof typeof costIcons],
      }))
    : [
        { key: 'assetsCount', value: assets.length, icon: Boxes },
        {
          key: personal ? 'availableCount' : 'transferredCount',
          value: assets.filter((a) => (personal ? !a.userId : a.placement === 'transferred'))
            .length,
          icon: personal ? PackageCheck : ArrowRightLeft,
        },
        {
          key: 'upcomingWarranty',
          value: assets.filter((a) => expiryBucket(a.warrantyUntil) === 'soon').length,
          icon: CalendarClock,
        },
        {
          key: 'outdated',
          value: assets.filter((a) => expiryBucket(a.warrantyUntil) === 'expired').length,
          icon: AlertTriangle,
        },
      ];
  const tools = [];
  if (!services && !failed && !loading) {
    if (personal)
      tools.push({
        label: t('flags'),
        icon: Tags,
        run: () => showFlags(directory.people[0]?.id ?? ''),
      });
    if (canManage)
      tools.push(
        {
          label: t('types'),
          icon: Settings2,
          run: () => setDialog({ kind: 'catalog', option: 'type' }),
        },
        {
          label: t(personal ? 'manageFlags' : 'recipients'),
          icon: Settings2,
          run: () => setDialog({ kind: 'catalog', option: personal ? 'flag' : 'recipient' }),
        },
      );
  }
  const tableLabel = t(services ? 'services' : personal ? 'assignable' : 'stock');
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title={t(services ? 'subscriptions' : personal ? 'personal' : 'internal')}
        primaryAction={
          (tools.length > 0 || canCreate) && (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              {mobile && tools.length > 1 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      {t('actions')}
                      <ChevronDown />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {tools.map(({ label, icon: Icon, run }) => (
                      <DropdownMenuItem key={label} onSelect={run}>
                        <Icon />
                        {label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                tools.map(({ label, icon: Icon, run }) => (
                  <Button key={label} variant="outline" size="sm" onClick={run}>
                    <Icon />
                    {label}
                  </Button>
                ))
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
        <p>{t('common:states.loading')}</p>
      ) : (
        <>
          <div className="space-y-2">
            {services && (
              <h2 className="text-sm font-medium text-muted-foreground">{t('costs')}</h2>
            )}
            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 lg:grid-cols-4">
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
          </div>
          <StandardTable<Item>
            persistenceKey={view}
            title={tableLabel}
            data={rows}
            columns={columns}
            initialFilterState={initialFilterState}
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
