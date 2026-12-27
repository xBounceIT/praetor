import { ChevronDown, ChevronUp, PackagePlus, Plus, Printer, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/shared/ModalLayout';
import StandardTable, {
  type StandardTableProps,
  type Column,
} from '@/components/shared/StandardTable';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import { productPackagesApi } from '@/services/api/productPackages';
import { productsApi } from '@/services/api/products';
import type { Product, ProductPackage } from '@/types';
import { downloadCsv } from '@/utils/csv';
import { createLineItemIndexResolver } from '@/utils/lineItemIndex';
import { formatDecimal, formatNumber, roundCurrency } from '@/utils/numbers';
import {
  customerRows,
  expandPackage,
  type PackageLine,
  packageSummary,
  togglePackage,
} from '@/utils/productPackages';
import { toastError } from '@/utils/toast';

type Expanded = NonNullable<ReturnType<typeof expandPackage>>;
type AddLineMenuProps = {
  onAddItem: () => void;
  disabled: boolean;
  canViewInternalListing: boolean;
  onAddPackage: (lines: Expanded) => void;
  version?: PackageLine['pricingSemanticsVersion'];
};
export function AddLineMenu({
  onAddPackage,
  version,
  onAddItem,
  disabled,
  canViewInternalListing,
}: AddLineMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ entries: ProductPackage[]; products: Map<string, Product> }>();
  const canView = useAction('catalog.internal_listing.view_packages');
  const canReadCatalog = useAction('catalog.internal_listing.view');
  const canAddPackage = canViewInternalListing && canView && canReadCatalog && !disabled;
  useEffect(() => {
    if (!open || !canAddPackage) return;
    let active = true;
    Promise.all([productPackagesApi.list(), productsApi.list()])
      .then(([entries, products]) => {
        if (active)
          setData({
            entries,
            products: new Map(
              products
                .filter((product) => !product.isDisabled)
                .map((product) => [product.id, product]),
            ),
          });
      })
      .catch(() => {
        if (active) {
          toastError(t('crm:packages.failed'));
          setOpen(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, canAddPackage, t]);
  const close = () => setOpen(false);
  const query = search.trim().toLocaleLowerCase();
  const visible = data?.entries.filter(
    (entry) =>
      entry.name.toLocaleLowerCase().includes(query) ||
      entry.packageCode?.toLocaleLowerCase().includes(query),
  );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" disabled={disabled}>
            <Plus />
            {t('common:buttons.add')}
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canAddPackage && (
            <DropdownMenuItem
              onSelect={() => {
                setSearch('');
                setData(undefined);
                setOpen(true);
              }}
            >
              <PackagePlus />
              {t('crm:packages.add')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={disabled} onSelect={onAddItem}>
            <Plus />
            {t('sales:clientOffers.addItem')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {open && canAddPackage && (
        <Modal isOpen onClose={close}>
          <ModalContent size="xl">
            <ModalHeader>
              <ModalTitle>{t('crm:packages.add')}</ModalTitle>
              <ModalCloseButton onClick={close} />
            </ModalHeader>
            <ModalBody className="space-y-3">
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('crm:packages.search')}
                aria-label={t('crm:packages.search')}
              />
              {!data && <p>{t('crm:packages.loading')}</p>}
              {visible?.length === 0 && (
                <p className="text-sm text-muted-foreground">{t('crm:packages.empty')}</p>
              )}
              {data &&
                visible?.map((entry) => {
                  const available = entry.items.every((item) => data.products.has(item.productId));
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-4 rounded-md border p-4"
                    >
                      <div className="min-w-0 wrap-anywhere">
                        {entry.packageCode && (
                          <p className="text-sm text-muted-foreground">{entry.packageCode}</p>
                        )}
                        <p className="font-medium">{entry.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {entry.items
                            .map(
                              ({ productId }) =>
                                data.products.get(productId)?.name ?? t('crm:packages.unavailable'),
                            )
                            .join(' · ')}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        aria-label={[t('common:buttons.add'), entry.packageCode, entry.name]
                          .filter(Boolean)
                          .join(' ')}
                        disabled={!available}
                        onClick={() => {
                          const lines = expandPackage(entry, data.products, version);
                          if (lines) {
                            onAddPackage(lines);
                            close();
                          }
                        }}
                      >
                        {t('common:buttons.add')}
                      </Button>
                    </div>
                  );
                })}
            </ModalBody>
          </ModalContent>
        </Modal>
      )}
    </>
  );
}

function linePositionColumn<T extends PackageLine>(
  items: T[],
  visible: T[],
  readOnly: boolean,
  onChange: (items: T[]) => void,
  t: ReturnType<typeof useTranslation>['t'],
): Column<T> {
  const indexOf = createLineItemIndexResolver(items);
  const visibleIndex = visible === items ? indexOf : createLineItemIndexResolver(visible);
  return {
    id: 'position',
    header: '#',
    align: 'center',
    minWidth: 56,
    headerClassName: 'px-1!',
    className: 'px-1!',
    disableFiltering: true,
    accessorFn: (row) => indexOf(row) + 1,
    cell: ({ row, sort }) => {
      const locked = !!sort && (sort.id !== 'position' || sort.desc);
      const position = indexOf(row) + 1;
      const from = visibleIndex(row);
      const last = visible.length - 1;
      const move = (to: number) => {
        if (readOnly || locked || from < 0 || from === to || to < 0 || to > last) return;
        const reordered = [...visible];
        reordered.splice(from, 1);
        reordered.splice(to, 0, row);
        // Keep collapsed package members in their document slots.
        onChange(
          visible === items
            ? reordered
            : items.map((item) =>
                item.packageGroup?.collapsed ? item : reordered[visibleIndex(item)],
              ),
        );
      };
      const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        let target: number;
        switch (event.key) {
          case 'ArrowUp':
            target = from - 1;
            break;
          case 'ArrowDown':
            target = from + 1;
            break;
          case 'Home':
            target = 0;
            break;
          case 'End':
            target = last;
            break;
          default:
            return;
        }
        event.preventDefault();
        move(target);
      };
      const controls = (
        <div className="flex flex-col items-center tabular-nums">
          {!readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="max-h-4"
              aria-keyshortcuts="ArrowUp ArrowDown Home End"
              onKeyDown={handleKeyDown}
              disabled={locked || from === 0}
              aria-label={t('sales:clientQuotes.moveItemUp', {
                position,
                item: row.productName ?? '',
              })}
              onClick={() => move(from - 1)}
            >
              <ChevronUp aria-hidden="true" />
            </Button>
          )}
          <span className="flex h-[1em] items-center">{position}</span>
          {!readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="max-h-4"
              aria-keyshortcuts="ArrowUp ArrowDown Home End"
              onKeyDown={handleKeyDown}
              disabled={locked || from === last}
              aria-label={t('sales:clientQuotes.moveItemDown', {
                position,
                item: row.productName ?? '',
              })}
              onClick={() => move(from + 1)}
            >
              <ChevronDown aria-hidden="true" />
            </Button>
          )}
        </div>
      );
      return locked && !readOnly ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <div>{controls}</div>
          </TooltipTrigger>
          <TooltipContent>{t('sales:clientQuotes.restoreLineOrder')}</TooltipContent>
        </Tooltip>
      ) : (
        controls
      );
    },
  };
}

type SummaryProps<T extends PackageLine> = {
  items: T[];
  reorderable?: boolean;
  currency: string;
  readOnly: boolean;
  onChange: (items: T[]) => void;
  document: {
    id?: string;
    clientName?: string;
    discount?: number;
    discountType?: 'percentage' | 'currency';
    invoiceTotals?: { taxTotal: number; total: number };
  };
  invoiceTaxRate?: (item: T) => number;
};
export function PackageLines<T extends PackageLine>({
  items,
  currency,
  readOnly,
  onChange,
  document: header,
  invoiceTaxRate,
  reorderable = false,
  columns = [],
  ...table
}: SummaryProps<T> & StandardTableProps<T>) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState(false);
  const groups = packageSummary(items);
  const visibleItems = items.some((item) => item.packageGroup?.collapsed)
    ? items.filter((item) => !item.packageGroup?.collapsed)
    : items;
  const leading = reorderable
    ? [linePositionColumn(items, visibleItems, readOnly, onChange, t)]
    : [];
  const rowId = reorderable ? (item: T) => item.id : table.getRowId;
  if (!groups.size)
    return (
      <StandardTable<T>
        {...table}
        getRowId={rowId}
        columns={[...leading, ...columns]}
        data={items}
      />
    );
  const packageColumn: Column<T> = {
    id: 'package',
    header: t('crm:packages.single'),
    accessorFn: (item) => item.packageGroup?.name ?? '',
    cell: ({ row }) =>
      row.packageGroup ? (
        <span className="whitespace-nowrap text-xs font-medium">
          {groups.get(row.packageGroup.instanceId)?.index} · {row.packageGroup.name}
        </span>
      ) : null,
  };

  return (
    <div className="space-y-2">
      {[...groups.values()].map((group) => (
        <div
          key={group.instanceId}
          className="flex items-center gap-4 rounded-md border bg-muted/30 px-4 py-3 text-sm"
        >
          <span className="min-w-0 flex-1 truncate font-medium">
            {t('crm:packages.single')} {group.index} · {group.name}
          </span>
          <span className="text-muted-foreground">
            {t('crm:packages.products')} ({group.count})
          </span>
          <span className="min-w-28 text-right font-semibold tabular-nums">
            {formatDecimal(roundCurrency(group.amount))} {currency}
          </span>
          <label className="flex items-center gap-2 whitespace-nowrap">
            <Switch
              checked={group.collapsed}
              disabled={readOnly}
              aria-label={t('crm:packages.collapse') + ' ' + group.name + ' ' + group.index}
              onCheckedChange={(value) => onChange(togglePackage(items, group.instanceId, value))}
            />
            {t('crm:packages.collapse')}
          </label>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => setPreview(true)}>
        <FileText />
        {t('crm:packages.preview')}
      </Button>
      {visibleItems.length > 0 && (
        <StandardTable<T>
          {...table}
          getRowId={rowId}
          columns={[...leading, packageColumn, ...columns]}
          data={visibleItems}
          showExport={false}
        />
      )}
      {preview && (
        <CustomerPreview
          items={
            invoiceTaxRate
              ? items.map((item) => ({ ...item, taxRate: invoiceTaxRate(item) }))
              : items
          }
          currency={currency}
          header={header}
          close={() => setPreview(false)}
        />
      )}
    </div>
  );
}

// Print only the allowlisted summary. The surrounding editor contains confidential columns.
function CustomerPreview({
  items,
  currency,
  header,
  close,
}: {
  items: PackageLine[];
  currency: string;
  header: SummaryProps<PackageLine>['document'];
  close: () => void;
}) {
  const { t } = useTranslation();
  const canExport = useAction('access.tables.export');
  const content = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useEffect(
    () => () => {
      frameRef.current?.remove();
    },
    [],
  );
  const { rows, taxes, discountAmount, rounding, total } = customerRows(
    items,
    header.discount || 0,
    header.discountType,
    header.invoiceTotals,
  );
  const money = (amount: number) => formatDecimal(roundCurrency(amount)) + ' ' + currency;
  const label = (row: (typeof rows)[number]) =>
    (row.isPackage ? t('crm:packages.single') + ' · ' : '') + row.name;

  function csv() {
    downloadCsv(
      [
        [t('common:labels.product'), t('crm:packages.quantity'), t('crm:packages.amount')],
        ...rows.map((row) => [label(row), formatNumber(row.quantity ?? 0), money(row.amount)]),
        ...(discountAmount > 0 ? [[t('crm:packages.discount'), '', money(-discountAmount)]] : []),
        ...taxes.map(({ rate, base, tax }) => [
          t('crm:packages.tax') + ' ' + formatNumber(rate) + '%',
          money(base),
          money(tax),
        ]),
        ...(rounding !== 0 ? [[t('crm:packages.rounding'), '', money(rounding)]] : []),
        [t('crm:packages.total'), '', money(total)],
      ],
      'praetor-' + (header.id || 'draft') + '.csv',
    );
  }
  function print() {
    if (!content.current) return;
    frameRef.current?.remove();
    const frame = document.createElement('iframe');
    frameRef.current = frame;
    frame.hidden = true;
    document.body.append(frame);
    const target = frame.contentDocument;
    if (!target || !frame.contentWindow) {
      frame.remove();
      return;
    }
    const style = target.createElement('style');
    style.textContent =
      'body{font:12pt system-ui;color:#111;padding:1cm} table{width:100%;border-collapse:collapse;margin:2em 0} th,td{border-bottom:1px solid #ccc;padding:10px;text-align:right} th:first-child,td:first-child{text-align:left} tr{break-inside:avoid} p{text-align:right}';
    target.head.append(style);
    target.body.append(content.current.cloneNode(true));
    frame.contentWindow.onafterprint = () => frame.remove();
    frame.contentWindow.print();
  }
  return (
    <Modal isOpen onClose={close}>
      <ModalContent size="2xl">
        <ModalHeader>
          <ModalTitle>{t('crm:packages.preview')}</ModalTitle>
          <ModalCloseButton onClick={close} />
        </ModalHeader>
        <ModalBody>
          <div ref={content} className="space-y-5">
            <h2 className="text-lg font-semibold">
              {[header.clientName, header.id].filter(Boolean).join(' · ')}
            </h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('common:labels.product')}</TableHead>
                  <TableHead className="text-right">{t('crm:packages.quantity')}</TableHead>
                  <TableHead className="text-right">{t('crm:packages.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-normal">{label(row)}</TableCell>
                    <TableCell className="text-right">{formatNumber(row.quantity ?? 0)}</TableCell>
                    <TableCell className="text-right">{money(row.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {discountAmount > 0 && (
              <p className="text-right text-sm">
                {t('crm:packages.discount')} −{money(discountAmount)}
              </p>
            )}
            {taxes.map(({ rate, base, tax }) => (
              <p key={rate} className="text-right text-sm">
                {t('crm:packages.tax')} {formatNumber(rate)}% · {money(base)} · {money(tax)}
              </p>
            ))}
            {rounding !== 0 && (
              <p className="text-right text-sm">
                {t('crm:packages.rounding')} {money(rounding)}
              </p>
            )}
            <p className="text-right text-lg font-semibold">
              {t('crm:packages.total')} {money(total)}
            </p>
          </div>
        </ModalBody>
        {canExport && (
          <ModalFooter>
            <Button type="button" variant="outline" onClick={csv}>
              CSV
            </Button>
            <Button type="button" onClick={print}>
              <Printer />
              {t('crm:packages.print')}
            </Button>
          </ModalFooter>
        )}
      </ModalContent>
    </Modal>
  );
}
