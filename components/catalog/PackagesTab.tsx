import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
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
import { optionalTextColumn } from '@/components/shared/optionalTextColumn';
import { PageHeader } from '@/components/shared/PageHeader';
import SelectControl from '@/components/shared/SelectControl';
import StandardTable from '@/components/shared/StandardTable';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  RequiredMark,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAction } from '@/contexts/actionContext';
import { PACKAGE_MAX_PRODUCTS, PACKAGE_NOTES_MAX_LENGTH } from '@/server/utils/packageGroup';
import { productPackagesApi } from '@/services/api/productPackages';
import type { Product, ProductPackage } from '@/types';
import { copyName } from '@/utils/catalogCopy';
import { toastError } from '@/utils/toast';

type Props = { products: Product[]; actionOutlet: HTMLDivElement | null };
export function PackagesTab({ products, actionOutlet }: Props) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ProductPackage[]>([]);
  const [draft, setDraft] = useState<ProductPackage | null>(null);
  const [deleting, setDeleting] = useState<ProductPackage | null>(null);
  const [busy, setBusy] = useState(true);
  const canCreate = useAction('catalog.internal_listing.add_package');
  const canEdit = useAction('catalog.internal_listing.edit_package');
  const canDelete = useAction('catalog.internal_listing.remove_package');
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const available = (id: string) => byId.has(id) && !byId.get(id)?.isDisabled;
  const display = (id: string) => byId.get(id)?.name ?? id;
  const selected = useMemo(
    () => draft?.items && new Set(draft.items.map(({ productId }) => productId)),
    [draft?.items],
  );
  const options = useMemo(
    () =>
      !selected
        ? []
        : products
            .filter((product) => !product.isDisabled && !selected.has(product.id))
            .map(({ id, name, productCode }) => ({ id, name, description: productCode })),
    [products, selected],
  );
  const allowed =
    draft &&
    (draft.id ? canEdit : canCreate) &&
    draft.name.trim() &&
    draft.items.length > 0 &&
    draft.items.length <= PACKAGE_MAX_PRODUCTS &&
    selected?.size === draft.items.length &&
    draft.items.every(({ productId }) => available(productId));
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
      <StandardTable<ProductPackage>
        title={t('crm:packages.title')}
        persistenceKey="catalog.packages"
        isLoading={busy && !draft && !deleting}
        data={rows}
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
            accessorFn: (row) => row.items.map(({ productId }) => display(productId)).join(' · '),
            cell: ({ row }) => (
              <span className="whitespace-nowrap">
                {row.items.map(({ productId }) => (
                  <span key={productId} className="mr-3">
                    {display(productId)}
                    {!available(productId) && (
                      <span className="text-destructive"> ({t('crm:packages.unavailable')})</span>
                    )}
                  </span>
                ))}
              </span>
            ),
          },
          optionalTextColumn<ProductPackage>(t('common:labels.notes'), 'notes'),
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
                        notes: row.notes,
                        items: row.items.map(({ productId }) => ({ productId })),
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
              <Field>
                <FieldLabel htmlFor="package-name" required>
                  {t('crm:packages.name')}
                </FieldLabel>
                <Input
                  id="package-name"
                  disabled={busy}
                  maxLength={150}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="package-notes">{t('common:labels.notes')}</FieldLabel>
                <Textarea
                  id="package-notes"
                  disabled={busy}
                  className="max-h-40"
                  aria-describedby="package-notes-help"
                  maxLength={PACKAGE_NOTES_MAX_LENGTH}
                  value={draft.notes ?? ''}
                  onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                />
                <FieldDescription id="package-notes-help">
                  {t('crm:packages.notesHelp')}
                </FieldDescription>
              </Field>
              <FieldSet className="min-w-0 gap-2" disabled={busy}>
                <FieldLegend variant="label" className="mb-2">
                  {t('crm:packages.products')} <RequiredMark />
                </FieldLegend>
                {draft.items.map(({ productId }, index) => (
                  <div key={productId} className="flex items-center gap-2">
                    <SelectControl
                      id={`package-product-${index}`}
                      label={`${t('common:labels.product')} ${index + 1}`}
                      labelClassName="sr-only"
                      className="flex-1"
                      searchable
                      disabled={busy}
                      placeholder={t('crm:packages.choose')}
                      options={options}
                      value={productId}
                      displayValue={
                        productId &&
                        (available(productId)
                          ? display(productId)
                          : `${display(productId)} (${t('crm:packages.unavailable')})`)
                      }
                      onChange={(value) => {
                        if (typeof value === 'string' && !selected?.has(value)) {
                          setDraft({
                            ...draft,
                            items: draft.items.map((item, i) =>
                              i === index ? { productId: value } : item,
                            ),
                          });
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        t('common:buttons.delete') +
                        ' ' +
                        (productId ? display(productId) : t('common:labels.product'))
                      }
                      onClick={() =>
                        setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) })
                      }
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  className="border-dashed"
                  disabled={
                    selected?.has('') ||
                    draft.items.length >= PACKAGE_MAX_PRODUCTS ||
                    !options.length
                  }
                  onClick={() => setDraft({ ...draft, items: [...draft.items, { productId: '' }] })}
                >
                  <Plus />
                  {t('crm:packages.addProduct')}
                </Button>
                {draft.items.some(({ productId }) => productId && !available(productId)) && (
                  <p className="text-sm text-destructive">{t('crm:packages.invalid')}</p>
                )}
              </FieldSet>
            </ModalBody>
            <ModalFooter>
              <Button variant="outline" onClick={close} disabled={busy}>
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
