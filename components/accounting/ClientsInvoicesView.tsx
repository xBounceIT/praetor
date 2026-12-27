import type React from 'react';
import { useCallback, useMemo, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { PackageLines } from '@/components/sales/PackageLines';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAction } from '@/contexts/actionContext';
import { packageRemovalPatch } from '@/utils/productPackages';
import { useDocumentCodePreview } from '../../hooks/useDocumentCodePreview';
import {
  computeInvoiceTotals,
  invoiceSummary,
  roundCurrency,
  sameInvoicePricing,
} from '../../server/utils/invoice-math';
import { customerActions, type CustomerIntent } from '../../services/api/customerIntent';
import type { Client, DurationUnit, Invoice, InvoiceItem, Product } from '../../types';
import { addDaysToDateOnly, formatDateOnlyForLocale, getLocalDateString } from '../../utils/date';
import {
  createLineItemIndexResolver,
  createTemporaryLineItemId,
  isTemporaryLineItem,
} from '../../utils/lineItemIndex';
import {
  calcProductSalePrice,
  durationValueToMonths,
  formatDecimal,
  getDurationInputValue,
  getEffectiveDurationMultiplier,
  isFiniteNumber,
  isPositiveFiniteNumber,
  normalizeDurationForSubmit,
  normalizeDurationUnit,
  parseDurationValueToMonths,
} from '../../utils/numbers';
import { buildProductQuickViewHref } from '../../utils/quickViewLinks';
import { getDocumentPricingSemanticsVersion } from '../../utils/supplierLineSync';
import { toastError } from '../../utils/toast';
import CostSummaryPanel from '../shared/CostSummaryPanel';
import DateField from '../shared/DateField';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import DurationUnitSelector from '../shared/DurationUnitSelector';
import HeaderAddButton from '../shared/HeaderAddButton';
import { LINE_ITEM_UNIT_COLUMN_MIN_WIDTH } from '../shared/lineItemColumnStyles';
import Modal from '../shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '../shared/ModalLayout';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import QuickViewLinkButton from '../shared/QuickViewLinkButton';
import SelectControl from '../shared/SelectControl';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge, { type StatusType } from '../shared/StatusBadge';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { mergeSavedLines } from './mergeSavedLines';
import { renderInvoiceActions } from './renderInvoiceActions';

export interface ClientsInvoicesViewProps {
  invoices: Invoice[];
  clients: Client[];
  products: Product[];
  onAddInvoice: (
    invoiceData: Partial<Invoice>,
    intent?: CustomerIntent,
  ) => void | Promise<Invoice | void>;
  onUpdateInvoice: (
    id: string,
    updates: Partial<Invoice>,
    intent?: CustomerIntent,
  ) => void | Promise<Invoice | void>;
  onDeleteInvoice: (id: string, intent?: CustomerIntent) => void | Promise<void>;
  currency: string;
  canViewInternalListing?: boolean;
}

// Italian standard VAT rate, used as the per-line default.
const DEFAULT_TAX_RATE = 22;
const EMPTY_INVOICE_ITEMS: InvoiceItem[] = [];
const CLIENT_INVOICE_ITEM_NUMBER_INPUT_CLASSNAME =
  'h-9 max-w-[5rem] flex-none text-right font-medium';

const getInvoiceItemTaxRate = (item: InvoiceItem) =>
  item.taxRate ?? (isTemporaryLineItem(item) ? DEFAULT_TAX_RATE : 0);

const prepareItem = (item: InvoiceItem) => ({
  ...item,
  unitOfMeasure: normalizeUnitOfMeasure(item.unitOfMeasure),
  quantity: roundCurrency(Number(item.quantity ?? 0)),
  unitPrice: Number(item.unitPrice ?? 0),
  discount: roundCurrency(Number(item.discount || 0)),
  taxRate: roundCurrency(getInvoiceItemTaxRate(item)),
  ...normalizeDurationForSubmit(item),
});

const normalizeUnitOfMeasure = (
  unitOfMeasure?: Product['costUnit'],
): InvoiceItem['unitOfMeasure'] => (unitOfMeasure === 'hours' ? 'hours' : 'unit');

const buildDefaultInvoice = (): Partial<Invoice> => {
  const issueDate = getLocalDateString();
  return {
    clientId: '',
    clientName: '',
    id: '',
    items: [],
    issueDate,
    dueDate: addDaysToDateOnly(issueDate, 30),
    status: 'draft',
    notes: '',
    amountPaid: 0,
    subtotal: 0,
    taxTotal: 0,
    total: 0,
  };
};

type ClientsInvoicesState = {
  saving?: Partial<Invoice>;
  isModalOpen: boolean;
  editingInvoice: Invoice | null;
  isDeleteConfirmOpen: boolean;
  invoiceToDelete: Invoice | null;
  productRowToDelete: number | null;
  errors: Record<string, string>;
  formData: Partial<Invoice>;
};

type StateUpdate<T> = T | ((prev: T) => T);

type ClientsInvoicesAction =
  | { type: 'openAdd'; formData: Partial<Invoice> }
  | { type: 'openEdit'; invoice: Invoice; formData: Partial<Invoice> }
  | { type: 'closeModal' }
  | { type: 'saving'; draft: Partial<Invoice> }
  | { type: 'saveFailed'; draft: Partial<Invoice> }
  | { type: 'saved'; draft: Partial<Invoice>; invoice: Invoice | void }
  | { type: 'requestDelete'; invoice: Invoice }
  | { type: 'closeDeleteConfirm'; deleted?: Invoice }
  | { type: 'setProductRowToDelete'; update: StateUpdate<number | null> }
  | { type: 'setFormData'; update: StateUpdate<Partial<Invoice>> }
  | { type: 'setErrors'; update: StateUpdate<Record<string, string>> };

const resolveStateUpdate = <T,>(current: T, update: StateUpdate<T>): T =>
  typeof update === 'function' ? (update as (prev: T) => T)(current) : update;

const clientsInvoicesReducer = (
  state: ClientsInvoicesState,
  action: ClientsInvoicesAction,
): ClientsInvoicesState => {
  switch (action.type) {
    case 'openAdd':
      return {
        ...state,
        isModalOpen: true,
        saving: undefined,
        editingInvoice: null,
        formData: action.formData,
        errors: {},
      };
    case 'openEdit':
      return {
        ...state,
        isModalOpen: true,
        saving: undefined,
        editingInvoice: action.invoice,
        formData: action.formData,
        errors: {},
      };
    case 'saving':
      return { ...state, saving: action.draft };
    case 'saveFailed':
      return state.saving === action.draft ? { ...state, saving: undefined } : state;
    case 'saved': {
      if (state.saving !== action.draft) return state;
      if (state.formData === action.draft)
        return { ...state, saving: undefined, isModalOpen: false, productRowToDelete: null };
      const saved = action.invoice;
      if (!saved) return { ...state, saving: undefined };
      return {
        ...state,
        saving: undefined,
        editingInvoice: saved,
        formData: {
          ...state.formData,
          id: state.formData.id === action.draft.id ? saved.id : state.formData.id,
          version: saved.version,
          items: mergeSavedLines(
            action.draft.items ?? [],
            state.formData.items ?? [],
            saved.items,
            (item, stored) => ({
              ...item,
              id: stored.id,
              pricingSemanticsVersion: stored.pricingSemanticsVersion,
              invoiceId: stored.invoiceId,
              taxRate: getInvoiceItemTaxRate(item),
            }),
          ),
        },
      };
    }
    case 'closeModal':
      return { ...state, saving: undefined, isModalOpen: false, productRowToDelete: null };
    case 'requestDelete':
      return { ...state, isDeleteConfirmOpen: true, invoiceToDelete: action.invoice };
    case 'closeDeleteConfirm':
      if (action.deleted && action.deleted !== state.invoiceToDelete) return state;
      return { ...state, isDeleteConfirmOpen: false, invoiceToDelete: null };
    case 'setProductRowToDelete':
      return {
        ...state,
        productRowToDelete: resolveStateUpdate(state.productRowToDelete, action.update),
      };
    case 'setFormData':
      return { ...state, formData: resolveStateUpdate(state.formData, action.update) };
    case 'setErrors':
      return { ...state, errors: resolveStateUpdate(state.errors, action.update) };
  }
};

const useClientsInvoicesController = ({
  invoices,
  clients,
  products,
  onAddInvoice,
  onUpdateInvoice,
  onDeleteInvoice,
  currency,
  canViewInternalListing = true,
}: ClientsInvoicesViewProps) => {
  const canPay = useAction('accounting.clients_invoices.payment');
  const canTransition = useAction('accounting.clients_invoices.transition');
  const { t } = useTranslation(['accounting', 'sales', 'common']);
  const [invoiceState, dispatchInvoiceState] = useReducer(
    clientsInvoicesReducer,
    undefined,
    () => ({
      isModalOpen: false,
      editingInvoice: null,
      isDeleteConfirmOpen: false,
      invoiceToDelete: null,
      productRowToDelete: null,
      errors: {},
      formData: buildDefaultInvoice(),
    }),
  );
  const {
    isModalOpen,
    editingInvoice,
    isDeleteConfirmOpen,
    invoiceToDelete,
    productRowToDelete,
    errors,
    formData,
  } = invoiceState;
  const { preview: clientInvoiceCodePreview } = useDocumentCodePreview('client_invoice', {
    date: formData.issueDate,
    enabled: isModalOpen && !editingInvoice,
  });
  const setFormData = useCallback((update: StateUpdate<Partial<Invoice>>) => {
    dispatchInvoiceState({ type: 'setFormData', update });
  }, []);
  const setErrors = useCallback((update: StateUpdate<Record<string, string>>) => {
    dispatchInvoiceState({ type: 'setErrors', update });
  }, []);
  const setProductRowToDelete = useCallback((update: StateUpdate<number | null>) => {
    dispatchInvoiceState({ type: 'setProductRowToDelete', update });
  }, []);
  const closeModal = useCallback(() => {
    dispatchInvoiceState({ type: 'closeModal' });
  }, []);
  const closeDeleteConfirm = useCallback(() => {
    dispatchInvoiceState({ type: 'closeDeleteConfirm' });
  }, []);

  const statusOptions = useMemo(
    () => [
      { id: 'draft', name: t('accounting:clientsInvoices.statusDraft') },
      { id: 'sent', name: t('accounting:clientsInvoices.statusSent') },
      { id: 'paid', name: t('accounting:clientsInvoices.statusPaid') },
      { id: 'overdue', name: t('accounting:clientsInvoices.statusOverdue') },
      { id: 'cancelled', name: t('accounting:clientsInvoices.statusCancelled') },
    ],
    [t],
  );

  const unitOptions = useMemo(
    () => [
      { id: 'unit', name: t('accounting:clientsInvoices.unit') },
      { id: 'hours', name: t('accounting:clientsInvoices.hours') },
    ],
    [t],
  );

  const activeClients = useMemo(() => clients.filter((client) => !client.isDisabled), [clients]);
  const activeProducts = useMemo(
    () => products.filter((product) => !product.isDisabled),
    [products],
  );
  // All product ids (incl. archived) so the quick-view shortcut on a line that
  // references a now-disabled product still deep-links to that record.
  const allProductIds = useMemo(() => new Set(products.map((p) => p.id)), [products]);

  const clearItemsError = useCallback(() => {
    if (errors.items) {
      setErrors((prev) => {
        const nextErrors = { ...prev };
        delete nextErrors.items;
        return nextErrors;
      });
    }
  }, [errors.items, setErrors]);

  const applyProductPricing = useCallback(
    (
      item: InvoiceItem,
      product: Product,
      options?: { preserveDescription?: boolean },
    ): InvoiceItem => {
      const mol = product.molPercentage ? Number(product.molPercentage) : 0;
      const cost = Number(product.costo);

      return {
        ...item,
        productId: product.id,
        description: options?.preserveDescription ? item.description : product.name,
        unitOfMeasure: normalizeUnitOfMeasure(product.costUnit),
        unitPrice: calcProductSalePrice(cost, mol),
      };
    },
    [],
  );

  const openAddModal = () => {
    const issueDate = getLocalDateString();
    dispatchInvoiceState({
      type: 'openAdd',
      formData: {
        clientId: '',
        clientName: '',
        id: '',
        items: [],
        issueDate,
        dueDate: addDaysToDateOnly(issueDate, 30),
        status: 'draft',
        notes: '',
        amountPaid: 0,
        subtotal: 0,
        taxTotal: 0,
        total: 0,
      },
    });
  };

  const openEditModal = useCallback((invoice: Invoice) => {
    dispatchInvoiceState({
      type: 'openEdit',
      invoice,
      formData: {
        ...invoice,
        items: invoice.items.map((item) => ({
          ...item,
          unitOfMeasure: normalizeUnitOfMeasure(item.unitOfMeasure),
        })),
      },
    });
  }, []);

  const handleClientChange = (clientId: string) => {
    const client = clients.find((item) => item.id === clientId);
    setFormData((prev) => ({
      ...prev,
      clientId,
      clientName: client?.name || '',
    }));

    if (errors.clientId) {
      setErrors((prev) => {
        const nextErrors = { ...prev };
        delete nextErrors.clientId;
        return nextErrors;
      });
    }
  };

  const addItemRow = () => {
    const newItem: Partial<InvoiceItem> = {
      id: createTemporaryLineItemId(),
      productId: undefined,
      description: '',
      unitOfMeasure: 'unit',
      durationUnit: 'months',
      // The server gives added rows the existing invoice's contract; mirror it so the draft
      // total does not change when a legacy invoice is saved.
      pricingSemanticsVersion: editingInvoice
        ? getDocumentPricingSemanticsVersion(formData.items)
        : undefined,
    };

    setFormData((prev) => ({
      ...prev,
      items: [...(prev.items || []), newItem as InvoiceItem],
    }));
    clearItemsError();
  };

  const removeItemRow = (index: number) => {
    const nextItems = [...(formData.items || [])];
    nextItems.splice(index, 1);
    setFormData((prev) => ({ ...prev, items: nextItems }));
  };

  const updateItemRow = (
    index: number,
    field: keyof InvoiceItem,
    value: string | number | undefined,
  ) => {
    setFormData((prev) => {
      const nextItems = [...(prev.items || [])];
      const currentItem = { ...nextItems[index], [field]: value } as InvoiceItem;
      let nextItem = currentItem;

      if (field === 'productId') {
        if (!value) {
          nextItem = {
            ...currentItem,
            productId: undefined,
          };
        } else {
          const product = products.find((item) => item.id === value);
          if (product) {
            nextItem = applyProductPricing(currentItem, product);
          }
        }
      }

      if (field === 'unitOfMeasure') {
        nextItem = {
          ...currentItem,
          unitOfMeasure: normalizeUnitOfMeasure(value as InvoiceItem['unitOfMeasure']),
        };
      }

      nextItems[index] = nextItem;
      return { ...prev, items: nextItems };
    });

    clearItemsError();
  };

  // Duration value entered in the item's chosen unit (issue #757). Stored canonically as whole
  // canonical months; pricing separately uses the numeric value shown in the selected unit.
  const handleDurationValueChange = (index: number, value: string) => {
    const unit = normalizeDurationUnit(formData.items?.[index]?.durationUnit);
    updateItemRow(
      index,
      'durationMonths',
      value === '' ? undefined : parseDurationValueToMonths(value, unit),
    );
  };

  // Switching months↔years keeps the displayed number and reinterprets it under the new unit
  // (e.g. "2" months → "2" years = 24 months), mirroring how the quantity unit selector behaves.
  const handleDurationUnitChange = (index: number, newUnit: DurationUnit) => {
    const item = formData.items?.[index];
    if (!item || normalizeDurationUnit(item.durationUnit) === newUnit) return;
    // 'N/A' marks the line as duration-less and applies neutral ×1 pricing. Months/years preserve
    // the displayed number under the new unit while updating its canonical stored months.
    const durationValue = getDurationInputValue(item);
    const durationMonths =
      newUnit === 'na' || durationValue === undefined
        ? undefined
        : durationValueToMonths(durationValue, newUnit);
    const nextItems = [...(formData.items || [])];
    nextItems[index] = {
      ...nextItems[index],
      durationUnit: newUnit,
      durationMonths,
    };
    setFormData((prev) => ({ ...prev, items: nextItems }));
  };

  const submit = useMemo(customerActions<Invoice>, []);
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (invoiceState.saving) return;

    const nextErrors: Record<string, string> = {};
    if (!formData.clientId) nextErrors.clientId = t('accounting:clientsInvoices.clientRequired');
    if (editingInvoice && !formData.id) {
      nextErrors.id = t('accounting:clientsInvoices.invoiceNumberRequired');
    }
    if (!formData.issueDate) {
      nextErrors.issueDate = t('accounting:clientsInvoices.issueDateRequired');
    }
    if (!formData.dueDate) nextErrors.dueDate = t('accounting:clientsInvoices.dueDateRequired');
    const items = formData.items || [];
    if (items.length === 0) {
      nextErrors.items = t('accounting:clientsInvoices.itemsRequired');
    } else if (items.some((item) => !item.description.trim())) {
      nextErrors.items = t('common:validation.required');
    } else if (items.some((item) => !isPositiveFiniteNumber(item.quantity))) {
      nextErrors.items = t('common:validation.positiveQuantityRequired');
    } else if (items.some((item) => !isFiniteNumber(item.unitPrice) || item.unitPrice < 0)) {
      nextErrors.items = t('common:validation.unitPriceRequired');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = {
      ...formData,
      ...(!canTransition || (!canPay && formData.status === 'paid') ? { status: undefined } : {}),
      id: formData.id?.trim() || undefined,
      items: roundedItems,
      amountPaid: canPay ? Number(formData.amountPaid || 0) : undefined,
      subtotal,
      taxTotal,
      total,
    };

    dispatchInvoiceState({ type: 'saving', draft: formData });
    try {
      const invoice = await submit(formData, 'save', editingInvoice?.version, (intent) => {
        if (editingInvoice) {
          return onUpdateInvoice(
            editingInvoice.id,
            {
              ...payload,
              ...packageRemovalPatch(editingInvoice.items, roundedItems),
            },
            intent,
          );
        }
        return onAddInvoice(payload, intent);
      });
      dispatchInvoiceState({ type: 'saved', draft: formData, invoice });
    } catch (error) {
      dispatchInvoiceState({ type: 'saveFailed', draft: formData });
      toastError((error as Error).message);
    }
  };

  const confirmDelete = useCallback((invoice: Invoice) => {
    dispatchInvoiceState({ type: 'requestDelete', invoice });
  }, []);

  const handleDelete = async () => {
    if (invoiceToDelete) {
      try {
        await submit(invoiceToDelete, 'delete', invoiceToDelete.version, (intent) =>
          onDeleteInvoice(invoiceToDelete.id, intent),
        );
        dispatchInvoiceState({ type: 'closeDeleteConfirm', deleted: invoiceToDelete });
      } catch (error) {
        toastError((error as Error).message);
      }
    }
  };

  const roundedItems = useMemo(() => (formData.items ?? []).map(prepareItem), [formData.items]);
  const {
    grossSubtotal,
    subtotal,
    taxTotal,
    total,
    hasHistoricalTotal,
    lineTotals,
    lineSum,
    lineDifference,
  } = useMemo(() => {
    const summary = invoiceSummary(roundedItems);
    const { subtotal, taxTotal, total } =
      editingInvoice && sameInvoicePricing(roundedItems, editingInvoice.items)
        ? editingInvoice
        : summary;
    // Compare VAT-inclusive amounts across all pages. This is display-only:
    // the document total already includes the difference.
    const lineTotals =
      roundedItems.length === 1
        ? [total]
        : roundedItems.map((item) => computeInvoiceTotals([item]).total);
    const cents = lineTotals.reduce((sum, amount) => sum + Math.round(amount * 100), 0);
    return {
      grossSubtotal: summary.grossSubtotal,
      subtotal,
      taxTotal,
      total,
      hasHistoricalTotal: total !== summary.total,
      lineTotals,
      lineSum: cents / 100,
      lineDifference: (Math.round(total * 100) - cents) / 100,
    };
  }, [roundedItems, editingInvoice]);
  const totalDiscount = roundCurrency(grossSubtotal - subtotal);

  const columns = useMemo(
    () => [
      {
        header: t('accounting:clientsInvoices.client'),
        id: 'clientName',
        accessorFn: (row: Invoice) => row.clientName,
        cell: ({ row }: { row: Invoice }) => (
          <span className="font-bold text-foreground">{row.clientName}</span>
        ),
      },
      {
        header: t('accounting:clientsInvoices.invoiceNumber'),
        id: 'id',
        filterParents: ['clientName'],
        accessorFn: (row: Invoice) => row.id,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        cell: ({ row }: { row: Invoice }) => (
          <span className="font-bold text-foreground">{row.id}</span>
        ),
      },
      {
        header: t('common:labels.date'),
        id: 'issueDate',
        accessorFn: (row: Invoice) => formatDateOnlyForLocale(row.issueDate),
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        cell: ({ row }: { row: Invoice }) => (
          <span className="text-sm text-muted-foreground">
            {formatDateOnlyForLocale(row.issueDate)}
          </span>
        ),
      },
      {
        header: t('accounting:clientsInvoices.dueDate'),
        id: 'dueDate',
        accessorFn: (row: Invoice) => formatDateOnlyForLocale(row.dueDate),
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        cell: ({ row }: { row: Invoice }) => (
          <span className="text-sm text-muted-foreground">
            {formatDateOnlyForLocale(row.dueDate)}
          </span>
        ),
      },
      {
        header: t('common:labels.amount'),
        id: 'invoiceTotal',
        accessorFn: (row: Invoice) => row.total,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        cell: ({ row }: { row: Invoice }) => (
          <span className="font-bold text-foreground">
            {formatDecimal(row.total ?? 0)} {currency}
          </span>
        ),
        filterFormat: (value: unknown) => formatDecimal(value as number),
      },
      {
        header: t('accounting:clientsInvoices.amountPaid'),
        id: 'amountPaid',
        accessorFn: (row: Invoice) => row.amountPaid,
        cell: ({ row }: { row: Invoice }) => (
          <span className="font-bold text-emerald-600">
            {formatDecimal(row.amountPaid ?? 0)} {currency}
          </span>
        ),
        filterFormat: (value: unknown) => formatDecimal(value as number),
      },
      {
        header: t('accounting:clientsInvoices.balance'),
        id: 'balance',
        accessorFn: (row: Invoice) => row.total - row.amountPaid,
        cell: ({ row }: { row: Invoice }) => {
          const balance = row.total - row.amountPaid;
          return (
            <span className={`font-bold ${balance > 0 ? 'text-red-500' : 'text-emerald-600'}`}>
              {formatDecimal(balance)} {currency}
            </span>
          );
        },
        filterFormat: (value: unknown) => formatDecimal(value as number),
      },
      {
        header: t('accounting:clientsInvoices.status'),
        id: 'invoiceStatus',
        accessorFn: (row: Invoice) =>
          statusOptions.find((opt) => opt.id === row.status)?.name || row.status,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[9rem]',
        cell: ({ row }: { row: Invoice }) => (
          <StatusBadge
            type={row.status as StatusType}
            label={statusOptions.find((option) => option.id === row.status)?.name || row.status}
          />
        ),
      },
      optionalTextColumn<Invoice>(t('common:labels.notes'), 'notes'),
      {
        header: t('accounting:clientsInvoices.actionsColumn'),
        id: 'actions',
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        disableSorting: true,
        disableFiltering: true,
        align: 'right' as const,
        cell: ({ row }: { row: Invoice }) =>
          renderInvoiceActions(
            t,
            () => openEditModal(row),
            () => confirmDelete(row),
          ),
      },
    ],
    [currency, statusOptions, t, confirmDelete, openEditModal],
  );

  return {
    activeClients,
    saving: Boolean(invoiceState.saving),
    activeProducts,
    addItemRow,
    allProductIds,
    canViewInternalListing,
    clientInvoiceCodePreview,
    closeDeleteConfirm,
    closeModal,
    columns,
    currency,
    editingInvoice,
    errors,
    formData,
    grossSubtotal,
    hasHistoricalTotal,
    lineTotals,
    lineSum,
    lineDifference,
    handleClientChange,
    handleDelete,
    handleDurationUnitChange,
    handleDurationValueChange,
    handleSubmit,
    invoices,
    invoiceToDelete,
    isDeleteConfirmOpen,
    isModalOpen,
    openAddModal,
    openEditModal,
    productRowToDelete,
    removeItemRow,
    setFormData,
    setProductRowToDelete,
    statusOptions,
    canTransition,
    canPay,
    t,
    taxTotal,
    total,
    totalDiscount,
    unitOptions,
    updateItemRow,
  };
};

type ClientsInvoicesController = ReturnType<typeof useClientsInvoicesController>;

const ClientsInvoicesView: React.FC<ClientsInvoicesViewProps> = (props) => {
  const controller = useClientsInvoicesController(props);
  return <ClientsInvoicesLayout controller={controller} />;
};

const ClientsInvoicesLayout: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <div className="space-y-8">
    <ClientsInvoiceModal controller={controller} />
    <ClientsInvoiceDeleteDialogs controller={controller} />
    <ClientsInvoicesHeader controller={controller} />
    <StandardTable<Invoice>
      title={controller.t('accounting:clientsInvoices.allInvoices')}
      viewKey="invoices.clients"
      data={controller.invoices}
      columns={controller.columns}
      defaultRowsPerPage={10}
      containerClassName="overflow-visible"
      onRowClick={(row: Invoice) => controller.openEditModal(row)}
    />
  </div>
);

const ClientsInvoicesHeader: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <PageHeader
    title={controller.t('accounting:clientsInvoices.title')}
    primaryAction={
      <HeaderAddButton onClick={controller.openAddModal}>
        {controller.t('accounting:clientsInvoices.addInvoice')}
      </HeaderAddButton>
    }
  />
);

const ClientsInvoiceModal: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <Modal isOpen={controller.isModalOpen} onClose={controller.closeModal}>
    <ModalContent size="full" className="max-h-[90vh]">
      <form onSubmit={controller.handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <ModalHeader>
          <ModalTitle className="gap-3">
            <span className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
              <i
                className={`fa-solid ${controller.editingInvoice ? 'fa-pen-to-square' : 'fa-plus'}`}
                aria-hidden="true"
              ></i>
            </span>
            {controller.editingInvoice
              ? controller.t('accounting:clientsInvoices.editInvoice')
              : controller.t('accounting:clientsInvoices.addInvoice')}
          </ModalTitle>
          <ModalCloseButton onClick={controller.closeModal} />
        </ModalHeader>
        <ModalBody className="flex-1 space-y-5">
          <InvoiceDetailsSection controller={controller} />
          <InvoiceItemsSection controller={controller} />
          <InvoiceNotesSummarySection controller={controller} />
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={controller.closeModal}>
            {controller.t('common:buttons.cancel')}
          </Button>
          <Button type="submit" disabled={controller.saving}>
            {controller.t('common:buttons.save')}
          </Button>
        </ModalFooter>
      </form>
    </ModalContent>
  </Modal>
);

const InvoiceDetailsSection: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <div className="space-y-2">
    <SectionTitle>{controller.t('accounting:clientsInvoices.invoiceDetails')}</SectionTitle>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Field data-invalid={Boolean(controller.errors.clientId)}>
        <SelectControl
          id="client-invoice-client"
          options={controller.activeClients.map((client) => ({ id: client.id, name: client.name }))}
          value={controller.formData.clientId || ''}
          onChange={(value) => controller.handleClientChange(value as string)}
          label={controller.t('accounting:clientsInvoices.client')}
          required
          placeholder={controller.t('accounting:clientsInvoices.allClients')}
          searchable={true}
          buttonClassName={controller.errors.clientId ? 'h-9 border-destructive' : 'h-9'}
        />
        <FieldError className="text-xs">{controller.errors.clientId}</FieldError>
      </Field>
      <InvoiceNumberField controller={controller} />
      <InvoiceDateField controller={controller} field="issueDate" />
      <InvoiceDateField controller={controller} field="dueDate" />
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Field>
        <SelectControl
          id="client-invoice-status"
          options={controller.statusOptions.filter(
            (option) =>
              option.id !== 'paid' || controller.canPay || controller.formData.status === 'paid',
          )}
          disabled={
            !controller.canTransition ||
            (!controller.canPay && controller.formData.status === 'paid')
          }
          value={controller.formData.status || 'draft'}
          onChange={(value) =>
            controller.setFormData((prev) => ({ ...prev, status: value as Invoice['status'] }))
          }
          label={controller.t('accounting:clientsInvoices.status')}
          searchable={false}
          buttonClassName="h-9"
        />
      </Field>
    </div>
  </div>
);

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
    <span className="size-1.5 rounded-full bg-primary"></span>
    {children}
  </h4>
);

const InvoiceNumberField: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <Field data-invalid={Boolean(controller.errors.id)}>
    <FieldLabel htmlFor="client-invoice-number" required={Boolean(controller.editingInvoice)}>
      {controller.t('accounting:clientsInvoices.invoiceNumber')}
    </FieldLabel>
    <Input
      id="client-invoice-number"
      type="text"
      value={controller.formData.id || ''}
      onChange={(event) => controller.setFormData((prev) => ({ ...prev, id: event.target.value }))}
      aria-invalid={Boolean(controller.errors.id)}
      className="font-medium"
      placeholder={
        controller.clientInvoiceCodePreview ??
        controller.t('accounting:clientsInvoices.autoCodePlaceholder', {
          defaultValue: 'Auto-generated',
        })
      }
    />
    <FieldError className="text-xs">{controller.errors.id}</FieldError>
    {!controller.editingInvoice && (
      <FieldDescription className="text-xs">
        {controller.clientInvoiceCodePreview
          ? controller.t('accounting:clientsInvoices.autoCodePreviewDescription', {
              preview: controller.clientInvoiceCodePreview,
              defaultValue: 'Leave blank to generate {{preview}} from the document code template.',
            })
          : controller.t('accounting:clientsInvoices.autoCodeDescription', {
              defaultValue: 'Leave blank to generate the next number automatically.',
            })}
      </FieldDescription>
    )}
  </Field>
);

const InvoiceDateField: React.FC<{
  controller: ClientsInvoicesController;
  field: 'issueDate' | 'dueDate';
}> = ({ controller, field }) => {
  const id = field === 'issueDate' ? 'client-invoice-issue-date' : 'client-invoice-due-date';
  const label =
    field === 'issueDate'
      ? controller.t('accounting:clientsInvoices.issueDate')
      : controller.t('accounting:clientsInvoices.dueDate');
  return (
    <Field data-invalid={Boolean(controller.errors[field])}>
      <FieldLabel htmlFor={id} required>
        {label}
      </FieldLabel>
      <DateField
        id={id}
        required
        value={controller.formData[field]}
        onChange={(value) => controller.setFormData((prev) => ({ ...prev, [field]: value }))}
        aria-invalid={Boolean(controller.errors[field])}
      />
      <FieldError className="text-xs">{controller.errors[field]}</FieldError>
    </Field>
  );
};

const InvoiceItemsSection: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => {
  const items = controller.formData.items || EMPTY_INVOICE_ITEMS;
  const getIndex = useMemo(
    () => createLineItemIndexResolver(controller.formData.items),
    [controller.formData.items],
  );
  const getLineTotal = (item: InvoiceItem) => controller.lineTotals[getIndex(item)];
  const columns: Column<InvoiceItem>[] = [
    {
      id: 'product',
      header: controller.t('common:labels.product'),
      minWidth: 244,
      accessorFn: (item) =>
        controller.activeProducts.find((product) => product.id === item.productId)?.name || '',
      cell: ({ row }) => (
        <div className="min-w-[220px]">
          <InvoiceItemProductField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'description',
      header: controller.t('common:labels.description'),
      minWidth: 244,
      accessorKey: 'description',
      cell: ({ row }) => {
        const index = getIndex(row);
        return (
          <Input
            id={`client-invoice-item-description-${index}`}
            type="text"
            required
            aria-label={controller.t('common:labels.description')}
            placeholder={controller.t('accounting:clientsInvoices.descriptionPlaceholder')}
            value={row.description}
            onChange={(event) => controller.updateItemRow(index, 'description', event.target.value)}
            className="min-w-[220px]"
          />
        );
      },
    },
    {
      id: 'quantity',
      header: controller.t('common:labels.quantity'),
      minWidth: 174,
      accessorKey: 'quantity',
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[150px]">
          <InvoiceItemQuantityField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'duration',
      header: controller.t('sales:clientQuotes.durationColumn', { defaultValue: 'Duration' }),
      minWidth: LINE_ITEM_UNIT_COLUMN_MIN_WIDTH,
      accessorFn: (item) => getEffectiveDurationMultiplier(item),
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[150px]">
          <InvoiceItemDurationField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'unitPrice',
      header: controller.t('common:labels.price'),
      accessorKey: 'unitPrice',
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <InvoiceItemPriceField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'discount',
      header: controller.t('common:labels.discount'),
      accessorFn: (item) => item.discount || 0,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[110px]">
          <InvoiceItemDiscountField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'taxRate',
      header: controller.t('accounting:clientsInvoices.taxRate', { defaultValue: 'IVA %' }),
      accessorFn: getInvoiceItemTaxRate,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[110px]">
          <InvoiceItemTaxField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'total',
      header: controller.t('common:labels.total'),
      accessorFn: getLineTotal,
      align: 'right',
      cell: ({ row }) => (
        <InvoiceItemTotalField controller={controller} amount={getLineTotal(row)} />
      ),
    },
    {
      id: 'actions',
      header: controller.t('common:labels.actions'),
      align: 'right',
      cell: ({ row }) => (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => controller.setProductRowToDelete(getIndex(row))}
          className="text-muted-foreground hover:text-destructive"
        >
          <i className="fa-solid fa-trash-can" aria-hidden="true"></i>
          <span className="sr-only">{controller.t('common:buttons.delete')}</span>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>{controller.t('accounting:clientsInvoices.items')}</SectionTitle>
        <Button type="button" size="sm" onClick={controller.addItemRow}>
          <i className="fa-solid fa-plus text-[10px]" aria-hidden="true"></i>
          {controller.t('accounting:clientsInvoices.addItem')}
        </Button>
      </div>
      <FieldError className="text-xs">{controller.errors.items}</FieldError>
      <PackageLines<InvoiceItem>
        items={items ?? []}
        document={{
          ...controller.formData,
          invoiceTotals: { taxTotal: controller.taxTotal, total: controller.total },
          id: controller.editingInvoice?.id || controller.formData.id,
        }}
        currency={controller.currency}
        invoiceTaxRate={getInvoiceItemTaxRate}
        readOnly={controller.formData.status !== 'draft'}
        onChange={(next) => controller.setFormData((prev) => ({ ...prev, items: next }))}
        title={controller.t('accounting:clientsInvoices.items')}
        persistenceKey="accounting.clientInvoices.items"
        allowColumnHiding={false}
        columns={columns}
        defaultRowsPerPage={5}
        autoRevealNewRows
        shouldBypassFilters={(item) =>
          isTemporaryLineItem(item) || !isPositiveFiniteNumber(item.quantity)
        }
        minBodyRows={0}
        tableContainerClassName="overflow-x-auto"
        emptyState={
          <div className="py-8 text-sm text-muted-foreground">
            {controller.t('accounting:clientsInvoices.noItems')}
          </div>
        }
      />
      {items.length > 1 && controller.lineDifference !== 0 && (
        <FieldDescription className="flex flex-wrap justify-end gap-x-4 tabular-nums">
          <span>
            <span>{controller.t('accounting:clientsInvoices.lineSum')}</span>{' '}
            {formatDecimal(controller.lineSum)} {controller.currency}
          </span>
          <span>
            <span>
              {controller.hasHistoricalTotal
                ? controller.t('accounting:clientsInvoices.historicalDifference')
                : controller.t('accounting:clientsInvoices.lineRounding')}
            </span>{' '}
            {controller.lineDifference > 0 ? '+' : ''}
            {formatDecimal(controller.lineDifference)} {controller.currency}
          </span>
        </FieldDescription>
      )}
    </div>
  );
};

const InvoiceItemProductField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => {
  const productHref = buildProductQuickViewHref(item.productId, controller.allProductIds);
  return (
    <div className="space-y-1 lg:col-span-3 min-w-0">
      <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
        {controller.t('common:labels.product')}
      </FieldLabel>
      <div className="relative flex items-center gap-1">
        <SelectControl
          options={[
            { id: '', name: controller.t('accounting:clientsInvoices.customItem') },
            ...controller.activeProducts.map((product) => ({ id: product.id, name: product.name })),
          ]}
          value={item.productId || ''}
          onChange={(value) =>
            controller.updateItemRow(index, 'productId', (value as string) || undefined)
          }
          placeholder={controller.t('accounting:clientsInvoices.selectProductPlaceholder')}
          searchable={true}
          className="min-w-0 flex-1"
          buttonClassName="h-9"
        />
        {controller.canViewInternalListing && (
          <QuickViewLinkButton
            href={productHref}
            label={controller.t('sales:clientQuotes.openProductInNewTab')}
            disabledLabel={controller.t('sales:clientQuotes.productShortcutUnavailable')}
          />
        )}
      </div>
    </div>
  );
};

const InvoiceItemQuantityField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => (
  <div className="space-y-1 lg:col-span-2">
    <FieldLabel
      className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden"
      required
    >
      {controller.t('common:labels.quantity')}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        min="0"
        step="0.01"
        required
        placeholder="0,00"
        value={item.quantity}
        onValueChange={(value) => {
          const parsed = parseFloat(value);
          controller.updateItemRow(
            index,
            'quantity',
            value === '' || Number.isNaN(parsed) ? undefined : parsed,
          );
        }}
        className={CLIENT_INVOICE_ITEM_NUMBER_INPUT_CLASSNAME}
      />
      <span className="shrink-0 text-xs font-medium text-muted-foreground">/</span>
      <span className="shrink-0 text-xs font-medium text-muted-foreground">
        {controller.unitOptions.find((unit) => unit.id === (item.unitOfMeasure || 'unit'))?.name ||
          controller.t('accounting:clientsInvoices.unit')}
      </span>
    </div>
  </div>
);

const InvoiceItemDurationField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => {
  const durationUnit = normalizeDurationUnit(item.durationUnit);
  const durationValue = getDurationInputValue(item);
  return (
    <div className="space-y-1 lg:col-span-2">
      <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
        {controller.t('sales:clientQuotes.durationColumn', { defaultValue: 'Duration' })}
      </FieldLabel>
      <div className="flex h-9 items-center justify-end gap-1">
        <ValidatedNumberInput
          min="1"
          step="1"
          placeholder="0"
          value={durationValue}
          onValueChange={(value) => controller.handleDurationValueChange(index, value)}
          disabled={durationUnit === 'na'}
          className={CLIENT_INVOICE_ITEM_NUMBER_INPUT_CLASSNAME}
        />
        <span className="shrink-0 text-xs font-medium text-muted-foreground">/</span>
        <DurationUnitSelector
          value={durationUnit}
          onChange={(value) => controller.handleDurationUnitChange(index, value)}
          count={durationValue ?? 0}
        />
      </div>
    </div>
  );
};

const InvoiceItemPriceField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => (
  <InvoiceItemNumberField
    label={controller.t('common:labels.price')}
    suffix={controller.currency}
    value={item.unitPrice}
    required
    className="lg:col-span-2"
    onValueChange={(value) => {
      const parsed = parseFloat(value);
      controller.updateItemRow(
        index,
        'unitPrice',
        value === '' || Number.isNaN(parsed) ? undefined : parsed,
      );
    }}
  />
);

const InvoiceItemDiscountField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => (
  <InvoiceItemNumberField
    label={controller.t('common:labels.discount')}
    suffix="%"
    value={item.discount}
    max="100"
    className="lg:col-span-1"
    onValueChange={(value) => {
      const parsed = parseFloat(value);
      controller.updateItemRow(
        index,
        'discount',
        value === '' || Number.isNaN(parsed) ? undefined : parsed,
      );
    }}
  />
);

const InvoiceItemTaxField: React.FC<{
  controller: ClientsInvoicesController;
  item: InvoiceItem;
  index: number;
}> = ({ controller, item, index }) => (
  <InvoiceItemNumberField
    label={controller.t('accounting:clientsInvoices.taxRate', { defaultValue: 'IVA %' })}
    suffix="%"
    value={item.taxRate}
    placeholder={`${DEFAULT_TAX_RATE},00`}
    max="100"
    className="lg:col-span-2"
    onValueChange={(value) => {
      const parsed = parseFloat(value);
      controller.updateItemRow(
        index,
        'taxRate',
        value === '' || Number.isNaN(parsed) ? undefined : parsed,
      );
    }}
  />
);

const InvoiceItemNumberField: React.FC<{
  label: string;
  suffix: string;
  value: number | string | undefined;
  onValueChange: (value: string) => void;
  className: string;
  required?: boolean;
  max?: string;
  placeholder?: string;
}> = ({ label, suffix, value, onValueChange, className, required, max, placeholder = '0,00' }) => (
  <div className={`space-y-1 ${className}`}>
    <FieldLabel
      className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden"
      required={required}
    >
      {label}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        min="0"
        max={max}
        step="0.01"
        required={required}
        placeholder={placeholder}
        value={value}
        formatDecimals={2}
        onValueChange={onValueChange}
        className="field-sizing-content h-9 w-auto min-w-[5rem] max-w-[24ch] flex-none text-right font-medium"
      />
      <span className="shrink-0 text-xs font-medium text-muted-foreground">{suffix}</span>
    </div>
  </div>
);

const InvoiceItemTotalField: React.FC<{
  controller: ClientsInvoicesController;
  amount: number;
}> = ({ controller, amount }) => (
  <div className="space-y-1 lg:col-span-2">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('common:labels.total')}
    </FieldLabel>
    <div className="flex min-h-[42px] items-center justify-end whitespace-nowrap px-3 py-2 text-sm font-semibold text-foreground">
      {formatDecimal(amount)} {controller.currency}
    </div>
  </div>
);

const InvoiceNotesSummarySection: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <div className="flex flex-col gap-4 border-t border-border pt-4 md:flex-row">
    <Field className="md:w-2/3">
      <SectionTitle>{controller.t('accounting:clientsInvoices.notes')}</SectionTitle>
      <FieldLabel htmlFor="client-invoice-notes" className="sr-only">
        {controller.t('accounting:clientsInvoices.notes')}
      </FieldLabel>
      <Textarea
        id="client-invoice-notes"
        rows={4}
        value={controller.formData.notes || ''}
        onChange={(event) =>
          controller.setFormData((prev) => ({ ...prev, notes: event.target.value }))
        }
        className="min-h-28 resize-none"
        placeholder={controller.t('accounting:clientsInvoices.notesPlaceholder')}
      />
    </Field>
    <div className="space-y-2 md:w-1/3">
      <SectionTitle>
        {controller.t('accounting:clientsInvoices.summary', { defaultValue: 'Summary' })}
      </SectionTitle>
      <CostSummaryPanel
        currency={controller.currency}
        subtotal={controller.grossSubtotal}
        total={controller.total}
        subtotalLabel={controller.t('accounting:clientsInvoices.subtotal')}
        totalLabel={controller.t('accounting:clientsInvoices.total')}
        discountRow={
          controller.totalDiscount > 0
            ? {
                label: controller.t('accounting:clientsInvoices.totalDiscount'),
                amount: controller.totalDiscount,
              }
            : undefined
        }
        taxRow={{
          label: controller.t('accounting:clientsInvoices.taxTotal'),
          amount: controller.taxTotal,
        }}
        amountPaid={
          controller.canPay
            ? {
                label: controller.t('accounting:clientsInvoices.amountPaid'),
                value: controller.formData.amountPaid || 0,
                onChange: (value) =>
                  controller.setFormData((prev) => ({
                    ...prev,
                    amountPaid: value === '' ? 0 : Number(value),
                  })),
              }
            : undefined
        }
        balanceDue={{
          label: controller.t('accounting:clientsInvoices.balanceDue'),
          amount: controller.total - Number(controller.formData.amountPaid || 0),
        }}
      />
    </div>
  </div>
);

const ClientsInvoiceDeleteDialogs: React.FC<{ controller: ClientsInvoicesController }> = ({
  controller,
}) => (
  <>
    <DeleteConfirmModal
      isOpen={controller.isDeleteConfirmOpen}
      onClose={controller.closeDeleteConfirm}
      onConfirm={controller.handleDelete}
      title={controller.t('accounting:clientsInvoices.deleteTitle')}
      description={controller.t('accounting:clientsInvoices.deleteMessage', {
        invoiceNumber: controller.invoiceToDelete?.id || '',
      })}
    />
    <DeleteConfirmModal
      isOpen={controller.productRowToDelete !== null}
      onClose={() => controller.setProductRowToDelete(null)}
      onConfirm={() => {
        if (controller.productRowToDelete !== null) {
          controller.removeItemRow(controller.productRowToDelete);
        }
        controller.setProductRowToDelete(null);
      }}
      title={controller.t('accounting:clientsInvoices.removeProductTitle')}
      description={controller.t('accounting:clientsInvoices.removeProductConfirm')}
      zIndex={70}
    />
  </>
);

export default ClientsInvoicesView;
