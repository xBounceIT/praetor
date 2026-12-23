import { Copy, Pencil, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import DeleteConfirmModal from '@/components/shared/DeleteConfirmModal';
import HeaderAddButton from '@/components/shared/HeaderAddButton';
import Modal from '@/components/shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/shared/ModalLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import SelectControl from '@/components/shared/SelectControl';
import StandardTable from '@/components/shared/StandardTable';
import ValidatedNumberInput from '@/components/shared/ValidatedNumberInput';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useAction } from '@/contexts/actionContext';
import { productPackagesApi } from '@/services/api/productPackages';
import type { Product, ProductPackage } from '@/types';
import { copyName } from '@/utils/catalogCopy';
import { formatNumber, parseNumberInputValue } from '@/utils/numbers';
import { toastError } from '@/utils/toast';

type Props = { products: Product[]; actionOutlet: HTMLDivElement | null };
export function PackagesTab({ products, actionOutlet }: Props) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ProductPackage[]>([]);
  const [draft, setDraft] = useState<ProductPackage | null>(null);
  const [deleting, setDeleting] = useState<ProductPackage | null>(null);
  const [busy, setBusy] = useState(true);
  const [search, setSearch] = useState('');
  const canCreate = useAction('catalog.internal_listing.add_package');
  const canEdit = useAction('catalog.internal_listing.edit_package');
  const canDelete = useAction('catalog.internal_listing.remove_package');
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const available = (id: string) => byId.has(id) && !byId.get(id)?.isDisabled;
  const display = (id: string) => byId.get(id)?.name ?? id;
  const allowed =
    draft &&
    (draft.id ? canEdit : canCreate) &&
    draft.name.trim() &&
    draft.items.length > 0 &&
    draft.items.length <= 500 &&
    draft.items.every(
      ({ productId, quantity }) =>
        available(productId) &&
        quantity > 0 &&
        quantity < 1e8 &&
        Number(quantity.toFixed(2)) === quantity,
    );
  useEffect(() => {
    let current = true;
    productPackagesApi
      .list()
      .then((data) => {
        if (current) setRows(data);
      })
      .catch(() => {
        if (current) toastError(t('crm:packages.failed'));
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [t]);
  async function save() {
    if (!allowed || busy) return;
    setBusy(true);
    try {
      const saved = await productPackagesApi.save(draft);
      setRows((old) => [saved, ...old.filter((row) => row.id !== saved.id)]);
      setDraft(null);
    } catch (error) {
      toastError((error as Error).message || t('crm:packages.failed'));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      await productPackagesApi.delete(deleting.id);
      setRows((old) => old.filter((row) => row.id !== deleting.id));
      setDeleting(null);
    } catch {
      toastError(t('crm:packages.failed'));
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    if (!busy) setDraft(null);
  };
  const term = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(
    (row) =>
      !term ||
      row.name.toLocaleLowerCase().includes(term) ||
      row.items.some(({ productId }) =>
        [display(productId), byId.get(productId)?.productCode].some((value) =>
          value?.toLocaleLowerCase().includes(term),
        ),
      ),
  );
  return (
    <div className="space-y-4">
      <PageHeader title={t('crm:internalListing.title')} />
      {canCreate &&
        actionOutlet &&
        createPortal(
          <HeaderAddButton onClick={() => setDraft({ id: '', name: '', items: [] })}>
            {t('crm:packages.create')}
          </HeaderAddButton>,
          actionOutlet,
        )}
      <Input
        type="search"
        className="max-w-sm"
        aria-label={t('crm:packages.search')}
        placeholder={t('crm:packages.search')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <StandardTable<ProductPackage>
        title={t('crm:packages.title')}
        persistenceKey="catalog.packages"
        isLoading={busy && !draft && !deleting}
        data={filtered}
        defaultRowsPerPage={5}
        onRowClick={canEdit ? setDraft : undefined}
        columns={[
          {
            header: t('crm:packages.name'),
            accessorKey: 'name',
            cell: ({ row }) => <span className="whitespace-nowrap font-medium">{row.name}</span>,
          },
          {
            header: t('crm:packages.count'),
            id: 'count',
            accessorFn: (row) => row.items.length,
            align: 'right',
          },
          {
            header: t('crm:packages.products'),
            id: 'products',
            accessorFn: (row) =>
              row.items
                .map(
                  ({ productId, quantity }) => `${formatNumber(quantity)} × ${display(productId)}`,
                )
                .join(' · '),
            cell: ({ row }) => (
              <span className="whitespace-nowrap">
                {row.items.map(({ productId, quantity }) => (
                  <span key={productId} className="mr-3">
                    {formatNumber(quantity)} × {display(productId)}
                    {!available(productId) && (
                      <span className="text-destructive"> ({t('crm:packages.unavailable')})</span>
                    )}
                  </span>
                ))}
              </span>
            ),
          },
          {
            id: 'actions',
            align: 'right',
            header: t('common:labels.actions'),
            cell: ({ row }) => (
              <div className="flex justify-end gap-1">
                {canEdit && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('common:buttons.edit')}
                    onClick={(event) => {
                      event.stopPropagation();
                      setDraft(row);
                    }}
                  >
                    <Pencil />
                  </Button>
                )}
                {canCreate && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('crm:internalListing.clone')}
                    onClick={() =>
                      setDraft({
                        id: '',
                        name: copyName(row.name, rows, 150, t('common:buttons.copy')),
                        items: row.items.map(({ productId, quantity }) => ({
                          productId,
                          quantity,
                        })),
                      })
                    }
                  >
                    <Copy className="size-3.5" />
                  </Button>
                )}
                {canDelete && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('common:buttons.delete')}
                    onClick={(event) => {
                      event.stopPropagation();
                      setDeleting(row);
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {draft && (
        <Modal isOpen onClose={close}>
          <ModalContent size="xl">
            <ModalHeader>
              <ModalTitle>
                {draft.id ? t('crm:packages.edit') : t('crm:packages.create')}
              </ModalTitle>
              <ModalCloseButton onClick={close} disabled={busy} />
            </ModalHeader>
            <ModalBody className="space-y-5">
              <div className="space-y-2">
                <FieldLabel htmlFor="package-name">{t('crm:packages.name')}</FieldLabel>
                <Input
                  id="package-name"
                  maxLength={150}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  required
                />
              </div>
              <SelectControl
                isMulti
                searchable
                required
                label={t('crm:packages.products')}
                placeholder={t('crm:packages.choose')}
                options={products
                  .filter(
                    (product) =>
                      !product.isDisabled ||
                      draft.items.some((item) => item.productId === product.id),
                  )
                  .map((product) => ({
                    id: product.id,
                    name: product.name,
                    description: product.productCode,
                  }))}
                value={draft.items.map((item) => item.productId)}
                onChange={(ids) => {
                  if (Array.isArray(ids))
                    setDraft({
                      ...draft,
                      items: ids.map(
                        (productId) =>
                          draft.items.find((item) => item.productId === productId) ?? {
                            productId,
                            quantity: 1,
                          },
                      ),
                    });
                }}
              />
              {draft.items.length > 0 && (
                <div className="divide-y rounded-md border">
                  <div className="flex justify-between bg-muted/40 px-4 py-2 text-sm text-muted-foreground">
                    <span>{t('common:labels.product')}</span>
                    <span>{t('crm:packages.quantity')}</span>
                  </div>
                  {draft.items.map(({ productId, quantity }) => (
                    <div
                      className="flex items-center justify-between gap-4 px-4 py-2 text-sm"
                      key={productId}
                    >
                      <span className="truncate">
                        {display(productId)}
                        {!available(productId) && (
                          <span className="text-destructive">
                            {' '}
                            ({t('crm:packages.unavailable')})
                          </span>
                        )}
                      </span>
                      {!available(productId) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="ml-auto"
                          aria-label={t('common:buttons.delete') + ' ' + display(productId)}
                          onClick={() =>
                            setDraft({
                              ...draft,
                              items: draft.items.filter((item) => item.productId !== productId),
                            })
                          }
                        >
                          <X />
                        </Button>
                      )}
                      <ValidatedNumberInput
                        disabled={!available(productId)}
                        className="w-24 text-right"
                        aria-label={t('crm:packages.quantity') + ' ' + display(productId)}
                        value={quantity || ''}
                        onValueChange={(value) =>
                          setDraft({
                            ...draft,
                            items: draft.items.map((item) =>
                              item.productId === productId
                                ? { productId, quantity: parseNumberInputValue(value) }
                                : item,
                            ),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
              {draft.items.length > 0 && !allowed && draft.name.trim() && (
                <p className="text-sm text-destructive">{t('crm:packages.invalid')}</p>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="outline" onClick={close}>
                {t('common:buttons.cancel')}
              </Button>
              <Button disabled={!allowed || busy} onClick={save}>
                {t('common:buttons.save')}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      )}
      <DeleteConfirmModal
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title={t('crm:packages.delete')}
        description={t('crm:packages.confirm', { name: deleting?.name })}
      />
    </div>
  );
}
