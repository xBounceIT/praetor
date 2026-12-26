import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAction } from '@/contexts/actionContext';
import {
  PACKAGE_CODE_MAX_LENGTH,
  PACKAGE_CODE_PATTERN,
  PACKAGE_MAX_PRODUCTS,
  PACKAGE_NOTES_MAX_LENGTH,
  packageNameSchema,
} from '@/server/utils/packageGroup';
import { productPackagesApi } from '@/services/api/productPackages';
import type { Product, ProductPackage } from '@/types';
import { createBrowserUuid } from '@/utils/browserUuid';
import { copyCatalogCode, copyName } from '@/utils/catalogCopy';
import { toastError } from '@/utils/toast';

function focusNewProduct(row: HTMLTableRowElement | null) {
  row?.querySelector<HTMLButtonElement>('[data-select-trigger]')?.focus();
}

type DraftItem = { rowId: string; productId: string };
type Draft = Omit<ProductPackage, 'items'> & { items: DraftItem[] };

type Props = { products: Product[]; actionOutlet: HTMLDivElement | null };
export function PackagesTab({ products, actionOutlet }: Props) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ProductPackage[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<ProductPackage | null>(null);
  const [busy, setBusy] = useState(true);
  const nextRow = useRef(0);
  const draftItem = ({ productId }: { productId: string }): DraftItem => ({
    rowId: String(nextRow.current++),
    productId,
  });
  const edit = (row: ProductPackage) => setDraft({ ...row, items: row.items.map(draftItem) });
  const addProduct = useRef<HTMLButtonElement>(null);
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
  const code = draft?.packageCode?.trim() ?? '';
  const codeRequired = !draft?.id || Boolean(rows.find((row) => row.id === draft.id)?.packageCode);
  const codeError =
    code && !PACKAGE_CODE_PATTERN.test(code)
      ? t('common:validation.productCodeInvalid')
      : code && rows.some((row) => row.id !== draft?.id && row.packageCode === code)
        ? t('common:validation.productCodeUnique')
        : null;
  // Native maxlength counts UTF-16 units, while the API counts Unicode code points.
  const lengthError = (text: string | null | undefined, max: number) =>
    text && text.length > max && (text.length > 2 * max || Array.from(text).length > max)
      ? t('common:validation.maxLength', { max })
      : null;
  const nameError = lengthError(draft?.name, packageNameSchema.maxLength);
  const notesError = lengthError(draft?.notes, PACKAGE_NOTES_MAX_LENGTH);
  const allowed =
    draft &&
    (draft.id ? canEdit : canCreate) &&
    draft.name.trim() &&
    (!codeRequired || code) &&
    !nameError &&
    !notesError &&
    !codeError &&
    draft.items.length > 0 &&
    draft.items.length <= PACKAGE_MAX_PRODUCTS &&
    selected?.size === draft.items.length &&
    draft.items.every(({ productId }) => available(productId));
  useEffect(() => {
    let current = true;
    productPackagesApi
      .list(true)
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
  // Each edit creates a new draft object. Keep the key on failure until the user
  // changes the draft or starts a new operation.
  const intent = useRef<{ source: ProductPackage; key: string; pending: boolean } | null>(null);
  function begin(source: ProductPackage) {
    if (intent.current?.pending) return;
    const key = intent.current?.source === source ? intent.current.key : createBrowserUuid();
    intent.current = { source, key, pending: true };
    return intent.current;
  }
  async function save() {
    if (!allowed || busy) return;
    const attempt = begin(draft);
    if (!attempt) return;
    setBusy(true);
    try {
      const saved = await productPackagesApi.save(
        {
          ...draft,
          items: draft.items.map(({ productId }) => ({ productId })),
        },
        attempt.key,
      );
      setRows((old) => [saved, ...old.filter((row) => row.id !== saved.id)]);
      setDraft(null);
    } catch (error) {
      toastError((error as Error).message || t('crm:packages.failed'));
    } finally {
      attempt.pending = false;
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleting || busy) return;
    const attempt = begin(deleting);
    if (!attempt) return;
    setBusy(true);
    try {
      await productPackagesApi.delete(deleting, attempt.key);
      setRows((old) => old.filter((row) => row.id !== deleting.id));
      setDeleting(null);
    } catch {
      toastError(t('crm:packages.failed'));
    } finally {
      attempt.pending = false;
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
        onRowClick={canEdit ? edit : undefined}
        columns={[
          {
            header: t('crm:packages.name'),
            accessorKey: 'name',
            cell: ({ row }) => <span className="whitespace-nowrap font-medium">{row.name}</span>,
          },
          {
            header: t('crm:packages.code'),
            accessorKey: 'packageCode',
            cell: ({ row }) => (
              <span className="whitespace-nowrap font-medium">{row.packageCode || '-'}</span>
            ),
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
                      edit(row);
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
                        name: copyName(
                          row.name,
                          rows,
                          packageNameSchema.maxLength,
                          t('common:buttons.copy'),
                        ),
                        packageCode: copyCatalogCode(
                          row.packageCode ?? '',
                          rows.map((entry) => entry.packageCode),
                        ),
                        notes: row.notes,
                        items: row.items.map(draftItem),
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
                      setDeleting({ ...row });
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
          <ModalContent size="2xl">
            <ModalHeader>
              <ModalTitle>
                {draft.id ? t('crm:packages.edit') : t('crm:packages.create')}
              </ModalTitle>
              <ModalCloseButton onClick={close} disabled={busy} />
            </ModalHeader>
            <ModalBody className="space-y-4">
              <div className="grid grid-cols-2 gap-5">
                <Field data-invalid={Boolean(nameError)}>
                  <FieldLabel htmlFor="package-name" required>
                    {t('crm:packages.name')}
                  </FieldLabel>
                  <Input
                    id="package-name"
                    disabled={busy}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? 'package-name-error' : undefined}
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    required
                  />
                  <FieldError id="package-name-error">{nameError}</FieldError>
                </Field>
                <Field data-invalid={Boolean(codeError)}>
                  <FieldLabel htmlFor="package-code" required={codeRequired}>
                    {t('crm:packages.code')}
                  </FieldLabel>
                  <Input
                    id="package-code"
                    disabled={busy}
                    maxLength={PACKAGE_CODE_MAX_LENGTH}
                    value={draft.packageCode ?? ''}
                    placeholder={t('common:form.placeholderCode')}
                    required={codeRequired}
                    aria-invalid={Boolean(codeError)}
                    aria-describedby="package-code-help"
                    onChange={(event) => setDraft({ ...draft, packageCode: event.target.value })}
                  />
                  {codeError ? (
                    <FieldError id="package-code-help">{codeError}</FieldError>
                  ) : (
                    <FieldDescription id="package-code-help">
                      {t('crm:internalListing.productCodeHint')}
                    </FieldDescription>
                  )}
                </Field>
              </div>
              <Field data-invalid={Boolean(notesError)}>
                <FieldLabel htmlFor="package-notes">{t('common:labels.notes')}</FieldLabel>
                <Textarea
                  id="package-notes"
                  disabled={busy}
                  rows={5}
                  className="field-sizing-fixed resize-none"
                  aria-describedby={
                    notesError ? 'package-notes-help package-notes-error' : 'package-notes-help'
                  }
                  aria-invalid={Boolean(notesError)}
                  value={draft.notes ?? ''}
                  onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                />
                <FieldError id="package-notes-error">{notesError}</FieldError>
                <FieldDescription id="package-notes-help">
                  {t('crm:packages.notesHelp')}
                </FieldDescription>
              </Field>
              <StandardTable<DraftItem>
                title={t('crm:packages.products')}
                persistenceKey="catalog.packages.items"
                data={draft.items}
                getRowId={(row) => row.rowId}
                getRowProps={(row) => (row.productId ? {} : { ref: focusNewProduct })}
                allowColumnHiding={false}
                showExport={false}
                defaultRowsPerPage={5}
                autoRevealNewRows
                shouldBypassFilters={(row) => !row.productId || !available(row.productId)}
                minBodyRows={0}
                popupZIndex={90}
                tableContainerClassName="max-h-[34vh] overflow-auto"
                headerAction={
                  <Button
                    ref={addProduct}
                    type="button"
                    size="sm"
                    disabled={
                      busy ||
                      selected?.has('') ||
                      draft.items.length >= PACKAGE_MAX_PRODUCTS ||
                      !options.length
                    }
                    onClick={() =>
                      setDraft({ ...draft, items: [...draft.items, draftItem({ productId: '' })] })
                    }
                  >
                    <Plus />
                    {t('crm:packages.addProduct')}
                  </Button>
                }
                columns={[
                  {
                    id: 'product',
                    header: t('common:labels.product'),
                    minWidth: 440,
                    accessorFn: ({ productId }) => display(productId),
                    cell: ({ row }) => {
                      const { productId } = row;
                      const index = draft.items.indexOf(row);
                      return (
                        <SelectControl
                          id={`package-product-${index}`}
                          label={`${t('common:labels.product')} ${index + 1}`}
                          labelClassName="sr-only"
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
                              // Radix normally restores the trigger. Fall back if a filter or sort hides it.
                              const trigger = document.getElementById(`package-product-${index}`);
                              requestAnimationFrame(() => {
                                if (trigger?.isConnected) return;
                                const add = addProduct.current;
                                if (add?.disabled) document.getElementById('package-name')?.focus();
                                else add?.focus();
                              });
                              setDraft({
                                ...draft,
                                items: draft.items.map((item) =>
                                  item === row ? { ...item, productId: value } : item,
                                ),
                              });
                            }
                          }}
                        />
                      );
                    },
                  },
                  {
                    id: 'productCode',
                    header: t('crm:internalListing.productCode'),
                    accessorFn: ({ productId }) => byId.get(productId)?.productCode ?? '',
                  },
                  {
                    id: 'actions',
                    header: t('common:labels.actions'),
                    align: 'right',
                    inlineActions: true,
                    sticky: 'right',
                    disableSorting: true,
                    disableFiltering: true,
                    cell: ({ row }) => (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={
                          t('common:buttons.delete') +
                          ' ' +
                          (row.productId ? display(row.productId) : t('common:labels.product'))
                        }
                        onClick={() => {
                          setDraft({ ...draft, items: draft.items.filter((item) => item !== row) });
                          requestAnimationFrame(() => addProduct.current?.focus());
                        }}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    ),
                  },
                ]}
              />
              {draft.items.some(({ productId }) => productId && !available(productId)) && (
                <p className="text-sm text-destructive">{t('crm:packages.invalid')}</p>
              )}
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
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={remove}
        title={t('crm:packages.delete')}
        description={t('crm:packages.confirm', { name: deleting?.name })}
      />
    </div>
  );
}
