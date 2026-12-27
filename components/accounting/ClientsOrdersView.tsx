import type { TFunction } from 'i18next';
import type React from 'react';
import { useCallback, useMemo, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { PackageLines, AddLineMenu } from '@/components/sales/PackageLines';
import { LinkedRecordHeaderButton } from '@/components/shared/LinkedRecordHeaderButton';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import { packageRemovalPatch } from '@/utils/productPackages';
import { isTimeCostUnit } from '../../server/utils/cost-unit';
import { customerActions, type CustomerIntent } from '../../services/api/customerIntent';
import type {
  Client,
  ClientOffer,
  ClientsOrder,
  ClientsOrderItem,
  DurationUnit,
  OrderVersion,
  Product,
  SupplierSaleOrder,
  SupplierUnitType,
} from '../../types';
import {
  addDaysToDateOnly,
  formatDateOnlyForLocale,
  formatInsertDate,
  getLocalDateString,
} from '../../utils/date';
import {
  createLineItemIndexResolver,
  createTemporaryLineItemId,
  isTemporaryLineItem,
} from '../../utils/lineItemIndex';
import {
  calculatePricingTotals,
  durationValueToMonths,
  formatDecimal,
  formatDiscountValue,
  formatMolPercentage,
  getDurationInputValue,
  getItemPricingContext,
  isPositiveFiniteNumber,
  MAX_MOL_PERCENTAGE,
  MIN_MOL_PERCENTAGE,
  MOL_PERCENTAGE_DECIMALS,
  normalizeDurationForSubmit,
  normalizeDurationUnit,
  type PricingTotals,
  parseDurationValueToMonths,
  parseNumberInputValue,
  parseOptionalNumberInputValue,
} from '../../utils/numbers';
import { getPaymentTermsOptions } from '../../utils/options';
import {
  catalogProductPricing,
  makeUnitTypeUpdater,
  makeCostUpdater,
  makeMolUpdater,
  makeUnitPriceUpdater,
} from '../../utils/pricingHandlers';
import {
  buildProductQuickViewHref,
  buildSupplierOrderQuickViewHref,
} from '../../utils/quickViewLinks';
import { getDocumentPricingSemanticsVersion } from '../../utils/supplierLineSync';
import { toastError } from '../../utils/toast';
import ProductSelectOrFallback from '../sales/ProductSelectOrFallback';
import CostSummaryPanel from '../shared/CostSummaryPanel';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import DurationUnitSelector from '../shared/DurationUnitSelector';
import { CUSTOMER_UNIT_COLUMN } from '../shared/lineItemColumnStyles';
import Modal from '../shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '../shared/ModalLayout';
import { ModalReadOnlyStatusBanner } from '../shared/ModalReadOnlyStatusBanner';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import QuickViewLinkButton from '../shared/QuickViewLinkButton';
import SelectControl from '../shared/SelectControl';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge, { type StatusType } from '../shared/StatusBadge';
import SupplierQuoteCostHint from '../shared/SupplierQuoteCostHint';
import { TableActionTooltip } from '../shared/TableActionTooltip';
import { TABLE_ROW_ACTION_BUTTON_CLASSNAME } from '../shared/tableControlStyles';
import UnitTypeSelector from '../shared/UnitTypeSelector';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { mergeSavedLines } from './mergeSavedLines';
import OrderVersionsPanel from './OrderVersionsPanel';

export interface ClientsOrdersViewProps {
  orders: ClientsOrder[];
  offers?: ClientOffer[];
  clients: Client[];
  products: Product[];
  // Supplier orders behind supplier-quoted lines (only ids are read; see buildSupplierOrderQuickViewHref).
  supplierOrders?: SupplierSaleOrder[];
  onUpdateClientsOrder: (
    id: string,
    updates: Partial<ClientsOrder>,
    intent?: CustomerIntent,
  ) => Promise<ClientsOrder | void>;
  onDeleteClientsOrder: (id: string, intent?: CustomerIntent) => Promise<void>;
  onOrderRestored?: (order: ClientsOrder) => void;
  onViewOffer?: (offerId: string) => void;
  getCreateProjectFromOrderAction?: (order: ClientsOrder) => (() => void) | undefined;
  currency: string;
  canViewInternalListing?: boolean;
  canViewSupplierOrders?: boolean;
  offerFilterId?: string | null;
  orderFilterId?: string | null;
}

const DEFAULT_UNIT_TYPE: SupplierUnitType = 'hours';

const compactInputClass = 'h-9 max-w-[5rem] flex-none text-right font-medium';
const EMPTY_SUPPLIER_ORDERS: SupplierSaleOrder[] = [];

const getOrderStatusLabel = (status: ClientsOrder['status'], t: (key: string) => string) => {
  if (status === 'confirmed') return t('accounting:clientsOrders.statusConfirmed');
  if (status === 'denied') return t('accounting:clientsOrders.statusDenied');
  return t('accounting:clientsOrders.statusDraft');
};

const isDeniedRow = (status: ClientsOrder['status']) => status === 'denied';

type ClientsOrdersViewState = {
  saving?: Partial<ClientsOrder>;
  isModalOpen: boolean;
  editingOrder: ClientsOrder | null;
  isDeleteConfirmOpen: boolean;
  orderToDelete: ClientsOrder | null;
  productRowToDelete: number | null;
  errors: Record<string, string>;
  previewVersion: OrderVersion | null;
  formData: Partial<ClientsOrder>;
};

type ClientsOrdersViewAction =
  | { type: 'saving'; draft: Partial<ClientsOrder> }
  | { type: 'saveFailed'; draft: Partial<ClientsOrder> }
  | { type: 'saved'; draft: Partial<ClientsOrder>; order: ClientsOrder | void }
  | { type: 'deleted'; order: ClientsOrder }
  | {
      type: 'restored';
      draft: Partial<ClientsOrder>;
      order: ClientsOrder;
      form: Partial<ClientsOrder>;
    }
  | { type: 'setIsModalOpen'; value: React.SetStateAction<boolean> }
  | { type: 'setEditingOrder'; value: React.SetStateAction<ClientsOrder | null> }
  | { type: 'setIsDeleteConfirmOpen'; value: React.SetStateAction<boolean> }
  | { type: 'setOrderToDelete'; value: React.SetStateAction<ClientsOrder | null> }
  | { type: 'setProductRowToDelete'; value: React.SetStateAction<number | null> }
  | { type: 'setErrors'; value: React.SetStateAction<Record<string, string>> }
  | { type: 'setPreviewVersion'; value: React.SetStateAction<OrderVersion | null> }
  | { type: 'setFormData'; value: React.SetStateAction<Partial<ClientsOrder>> };

const resolveStateAction = <T,>(value: React.SetStateAction<T>, previous: T): T =>
  typeof value === 'function' ? (value as (previous: T) => T)(previous) : value;

const createClientsOrdersInitialState = (): ClientsOrdersViewState => ({
  isModalOpen: false,
  editingOrder: null,
  isDeleteConfirmOpen: false,
  orderToDelete: null,
  productRowToDelete: null,
  errors: {},
  previewVersion: null,
  formData: {
    description: '',
    clientId: '',
    clientName: '',
    items: [],
    paymentTerms: 'immediate',
    discount: 0,
    discountType: 'percentage',
    status: 'draft',
    notes: '',
  },
});

const clientsOrdersViewReducer = (
  state: ClientsOrdersViewState,
  action: ClientsOrdersViewAction,
): ClientsOrdersViewState => {
  switch (action.type) {
    case 'saving':
      return { ...state, saving: action.draft };
    case 'saveFailed':
      return state.saving === action.draft ? { ...state, saving: undefined } : state;
    case 'saved': {
      if (state.saving !== action.draft) return state;
      if (state.formData === action.draft)
        return {
          ...state,
          saving: undefined,
          isModalOpen: false,
          previewVersion: null,
          productRowToDelete: null,
        };
      const saved = action.order;
      if (!saved) return { ...state, saving: undefined };
      return {
        ...state,
        saving: undefined,
        editingOrder: saved,
        formData: {
          ...state.formData,
          items: mergeSavedLines(
            action.draft.items ?? [],
            state.formData.items ?? [],
            saved.items,
            (item, stored) => ({
              ...item,
              id: stored.id,
              pricingSemanticsVersion: stored.pricingSemanticsVersion,
              orderId: stored.orderId,
            }),
          ),
        },
      };
    }
    case 'deleted':
      if (state.orderToDelete !== action.order) return state;
      return { ...state, isDeleteConfirmOpen: false, orderToDelete: null };
    case 'restored':
      if (state.formData !== action.draft) return state;
      return {
        ...state,
        saving: undefined,
        editingOrder: action.order,
        formData: action.form,
        previewVersion: null,
        errors: {},
      };
    case 'setIsModalOpen':
      return {
        ...state,
        saving: undefined,
        isModalOpen: resolveStateAction(action.value, state.isModalOpen),
      };
    case 'setEditingOrder':
      return { ...state, editingOrder: resolveStateAction(action.value, state.editingOrder) };
    case 'setIsDeleteConfirmOpen':
      return {
        ...state,
        isDeleteConfirmOpen: resolveStateAction(action.value, state.isDeleteConfirmOpen),
      };
    case 'setOrderToDelete':
      return { ...state, orderToDelete: resolveStateAction(action.value, state.orderToDelete) };
    case 'setProductRowToDelete':
      return {
        ...state,
        productRowToDelete: resolveStateAction(action.value, state.productRowToDelete),
      };
    case 'setErrors':
      return { ...state, errors: resolveStateAction(action.value, state.errors) };
    case 'setPreviewVersion':
      return { ...state, previewVersion: resolveStateAction(action.value, state.previewVersion) };
    case 'setFormData':
      return { ...state, formData: resolveStateAction(action.value, state.formData) };
  }
};

interface PricingCellProps {
  value: number;
  isHistory: boolean;
  colorClass: string;
  bold?: boolean;
  prefix?: string;
  dashOnZero?: boolean;
  currency: string;
}

const PricingCell: React.FC<PricingCellProps> = ({
  value,
  isHistory,
  colorClass,
  bold = false,
  prefix = '',
  dashOnZero = false,
  currency,
}) => {
  if (dashOnZero && value <= 0) {
    return <span className="text-sm font-semibold text-muted-foreground">-</span>;
  }
  return (
    <span
      className={`text-sm ${bold ? 'font-bold' : 'font-semibold'} whitespace-nowrap ${isHistory ? 'text-muted-foreground' : colorClass}`}
    >
      {prefix}
      {formatDecimal(value)} {currency}
    </span>
  );
};

const computeDueDate = (
  createdAt: number | undefined,
  paymentTerms: string | undefined | null,
  t: TFunction,
): string => {
  if (!createdAt) return '-';
  if (paymentTerms === 'immediate') return t('crm:paymentTerms.immediate');
  const baseDate = getLocalDateString(new Date(createdAt));
  const days = Number.parseInt(paymentTerms ?? '', 10);
  if (!Number.isFinite(days) || days <= 0) return formatDateOnlyForLocale(baseDate);
  return formatDateOnlyForLocale(addDaysToDateOnly(baseDate, days));
};

const useClientsOrdersController = ({
  orders,
  offers = [],
  clients,
  products,
  supplierOrders = EMPTY_SUPPLIER_ORDERS,
  onUpdateClientsOrder,
  onDeleteClientsOrder,
  onOrderRestored,
  onViewOffer,
  getCreateProjectFromOrderAction,
  currency,
  canViewInternalListing = true,
  canViewSupplierOrders = true,
  offerFilterId,
  orderFilterId,
}: ClientsOrdersViewProps) => {
  const { t, i18n } = useTranslation(['accounting', 'crm', 'common', 'sales']);
  const [viewState, dispatchViewState] = useReducer(
    clientsOrdersViewReducer,
    undefined,
    createClientsOrdersInitialState,
  );
  const {
    isModalOpen,
    editingOrder,
    isDeleteConfirmOpen,
    orderToDelete,
    productRowToDelete,
    errors,
    previewVersion,
    formData,
  } = viewState;

  const setIsModalOpen = useCallback((value: React.SetStateAction<boolean>) => {
    dispatchViewState({ type: 'setIsModalOpen', value });
  }, []);
  const setEditingOrder = useCallback((value: React.SetStateAction<ClientsOrder | null>) => {
    dispatchViewState({ type: 'setEditingOrder', value });
  }, []);
  const setIsDeleteConfirmOpen = useCallback((value: React.SetStateAction<boolean>) => {
    dispatchViewState({ type: 'setIsDeleteConfirmOpen', value });
  }, []);
  const setOrderToDelete = useCallback((value: React.SetStateAction<ClientsOrder | null>) => {
    dispatchViewState({ type: 'setOrderToDelete', value });
  }, []);
  const setProductRowToDelete = useCallback((value: React.SetStateAction<number | null>) => {
    dispatchViewState({ type: 'setProductRowToDelete', value });
  }, []);
  const setErrors = useCallback((value: React.SetStateAction<Record<string, string>>) => {
    dispatchViewState({ type: 'setErrors', value });
  }, []);
  const setPreviewVersion = useCallback((value: React.SetStateAction<OrderVersion | null>) => {
    dispatchViewState({ type: 'setPreviewVersion', value });
  }, []);
  const setFormData = useCallback((value: React.SetStateAction<Partial<ClientsOrder>>) => {
    dispatchViewState({ type: 'setFormData', value });
  }, []);

  const orderToFormData = useCallback(
    (order: ClientsOrder): Partial<ClientsOrder> => ({
      description: order.description ?? '',
      linkedQuoteId: order.linkedQuoteId,
      linkedQuoteRevisionCode: order.linkedQuoteRevisionCode,
      linkedOfferId: order.linkedOfferId,
      linkedOfferRevisionCode: order.linkedOfferRevisionCode,
      clientId: order.clientId,
      clientName: order.clientName,
      items: order.items,
      paymentTerms: order.paymentTerms,
      discount: order.discount,
      discountType: order.discountType || 'percentage',
      status: order.status,
      notes: order.notes || '',
    }),
    [],
  );

  const openEditModal = useCallback(
    (order: ClientsOrder) => {
      setEditingOrder(order);
      setFormData(orderToFormData(order));
      setErrors({});
      setPreviewVersion(null);
      setIsModalOpen(true);
    },
    [orderToFormData, setEditingOrder, setErrors, setFormData, setIsModalOpen, setPreviewVersion],
  );

  const closeEditModal = useCallback(() => {
    setIsModalOpen(false);
    setPreviewVersion(null);
    setProductRowToDelete(null);
  }, [setIsModalOpen, setPreviewVersion, setProductRowToDelete]);

  // History is a read-only projection. Keep the underlying draft intact until a restore succeeds.
  const snapshot = previewVersion?.snapshot;
  const displayedForm = snapshot
    ? {
        ...snapshot.order,
        notes: snapshot.order.notes ?? '',
        linkedQuoteId: editingOrder?.linkedQuoteId,
        linkedQuoteRevisionCode: editingOrder?.linkedQuoteRevisionCode,
        linkedOfferId: editingOrder?.linkedOfferId,
        linkedOfferRevisionCode: editingOrder?.linkedOfferRevisionCode,
        items: snapshot.items,
      }
    : formData;

  const handleClearPreview = useCallback(() => setPreviewVersion(null), [setPreviewVersion]);

  const handleVersionRestored = useCallback(
    (updated: ClientsOrder) => {
      dispatchViewState({
        type: 'restored',
        draft: formData,
        order: updated,
        form: orderToFormData(updated),
      });
      onOrderRestored?.(updated);
    },
    [formData, onOrderRestored, orderToFormData],
  );

  const submit = useMemo(customerActions<ClientsOrder>, []);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || previewVersion || viewState.saving) return;

    const newErrors: Record<string, string> = {};

    if (!formData.clientId) {
      newErrors.clientId = t('sales:clientQuotes.errors.clientRequired');
    }

    if (!formData.items || formData.items.length === 0) {
      newErrors.items = t('sales:clientQuotes.errors.itemsRequired');
    } else if (formData.items.some((item) => !isPositiveFiniteNumber(item.quantity))) {
      newErrors.items = t('common:validation.positiveQuantityRequired');
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const itemsWithSnapshots = (formData.items || []).map((item) => {
      return {
        ...item,
        unitPrice: item.unitPrice,
        discount: item.discount === undefined ? undefined : Number(item.discount),
        ...normalizeDurationForSubmit(item),
        productCost: item.productCost === undefined ? undefined : Number(item.productCost),
        productMolPercentage:
          item.productMolPercentage === undefined || item.productMolPercentage === null
            ? null
            : Number(item.productMolPercentage),
      };
    });

    const { status: _status, ...fields } = formData;
    const payload = {
      ...fields,
      discount: formData.discount ? formData.discount : 0,
      ...packageRemovalPatch(editingOrder.items, itemsWithSnapshots),
      items: itemsWithSnapshots,
    };

    dispatchViewState({ type: 'saving', draft: formData });
    try {
      const order = await submit(formData, 'save', editingOrder.version, (intent) =>
        onUpdateClientsOrder(editingOrder.id, payload, intent),
      );
      dispatchViewState({ type: 'saved', draft: formData, order });
    } catch (err) {
      dispatchViewState({ type: 'saveFailed', draft: formData });
      toastError((err as Error).message || t('accounting:clientsOrders.failedToSave'));
    }
  };

  const confirmDelete = useCallback(
    (order: ClientsOrder) => {
      setOrderToDelete(order);
      setIsDeleteConfirmOpen(true);
    },
    [setIsDeleteConfirmOpen, setOrderToDelete],
  );

  const handleDelete = async () => {
    if (!orderToDelete) return;
    try {
      await submit(orderToDelete, 'delete', orderToDelete.version, (intent) =>
        onDeleteClientsOrder(orderToDelete.id, intent),
      );
      dispatchViewState({ type: 'deleted', order: orderToDelete });
    } catch (err) {
      toastError((err as Error).message || t('accounting:clientsOrders.failedToDelete'));
    }
  };

  const handleStatusUpdate = useCallback(
    async (row: ClientsOrder, updates: Partial<ClientsOrder>) => {
      try {
        await submit(row, String(updates.status), row.version, (intent) =>
          onUpdateClientsOrder(row.id, updates, intent),
        );
      } catch (err) {
        toastError((err as Error).message || t('accounting:clientsOrders.failedToUpdateStatus'));
      }
    },
    [onUpdateClientsOrder, submit, t],
  );

  const handleClientChange = (clientId: string) => {
    const client = clients.find((c) => c.id === clientId);
    setFormData((prev) => ({
      ...prev,
      clientId,
      clientName: client?.name || '',
    }));
    if (errors.clientId) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors.clientId;
        return newErrors;
      });
    }
  };

  const addProductRow = () => {
    const newItem: Partial<ClientsOrderItem> = {
      id: createTemporaryLineItemId(),
      productId: '',
      productName: '',
      quantity: Number.NaN,
      durationUnit: 'months',
      unitType: DEFAULT_UNIT_TYPE,
      unitPrice: Number.NaN,
      productMolPercentage: null,
      pricingSemanticsVersion: getDocumentPricingSemanticsVersion(formData.items),
    };
    setFormData((prev) => ({
      ...prev,
      items: [...(formData.items || []), newItem as ClientsOrderItem],
    }));
    if (errors.items) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors.items;
        return newErrors;
      });
    }
  };

  const removeProductRow = (index: number) => {
    const currentItems = formData.items || [];
    // Lines backed by an auto-created supplier order must not be removed here: replacing the
    // item list would orphan the linked procurement order, so the backend rejects it (409).
    if (currentItems[index]?.supplierSaleId) return;
    const newItems = [...currentItems];
    newItems.splice(index, 1);
    setFormData((prev) => ({ ...prev, items: newItems }));
  };

  const updateProductRow = (
    index: number,
    field: keyof ClientsOrderItem,
    value: string | number | undefined,
  ) => {
    const newItems = [...(formData.items || [])];
    newItems[index] = { ...newItems[index], [field]: value };

    if (field === 'productId') {
      const product = activeProducts.find((p) => p.id === value);
      if (product) {
        newItems[index].productName = product.name;
        Object.assign(newItems[index], catalogProductPricing(product, newItems[index]));
      }
    }

    setFormData((prev) => ({ ...prev, items: newItems }));
  };

  const handleUnitTypeChange = (index: number, newType: SupplierUnitType) => {
    if (!isReadOnly) setFormData(makeUnitTypeUpdater<Partial<ClientsOrder>>(index, newType));
  };

  // Duration value entered in the item's chosen unit (issue #757). Stored canonically as whole
  // canonical months; pricing separately uses the numeric value shown in the selected unit.
  const handleDurationValueChange = (index: number, value: string) => {
    if (isReadOnly) return;
    const unit = normalizeDurationUnit(formData.items?.[index]?.durationUnit);
    updateProductRow(
      index,
      'durationMonths',
      value === '' ? undefined : parseDurationValueToMonths(value, unit),
    );
  };

  // Switching months↔years keeps the displayed number and reinterprets it under the new unit
  // (e.g. "2" months → "2" years = 24 months), mirroring how the quantity unit selector behaves.
  const handleDurationUnitChange = (index: number, newUnit: DurationUnit) => {
    if (isReadOnly) return;
    const item = formData.items?.[index];
    if (!item || normalizeDurationUnit(item.durationUnit) === newUnit) return;
    // 'N/A' marks the line as duration-less and applies neutral ×1 pricing. Months/years preserve
    // the displayed number under the new unit while updating its canonical stored months.
    const durationValue = getDurationInputValue(item);
    const durationMonths =
      newUnit === 'na' || durationValue === undefined
        ? undefined
        : durationValueToMonths(durationValue, newUnit);
    const newItems = [...(formData.items || [])];
    newItems[index] = {
      ...newItems[index],
      durationUnit: newUnit,
      durationMonths,
    };
    setFormData((prev) => ({ ...prev, items: newItems }));
  };

  const activeClients = useMemo(() => clients.filter((c) => !c.isDisabled), [clients]);
  const activeProducts = useMemo(() => products.filter((p) => !p.isDisabled), [products]);
  // All product ids (incl. archived) so the quick-view shortcut on a line that
  // references a now-disabled product still deep-links to that record.
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const allSupplierOrderIds = useMemo(
    () => new Set(supplierOrders.map((o) => o.id)),
    [supplierOrders],
  );
  const activeProductIds = useMemo(
    () => new Set(activeProducts.map((p) => p.id)),
    [activeProducts],
  );
  // Built once per render and shared by every line row, instead of re-mapping per item.
  const productOptions = useMemo(
    () => activeProducts.map((p) => ({ id: p.id, name: p.name })),
    [activeProducts],
  );
  // A supplier-quote-sourced line can carry no catalog product (issue #783) or one that's been
  // archived; show its name read-only instead of an empty product dropdown (mirrors the
  // quote/offer/invoice editors).
  const isLinkedProductMissing = (item: ClientsOrderItem) =>
    Boolean(item.supplierQuoteItemId && (!item.productId || !activeProductIds.has(item.productId)));

  // A confirmed order keeps its identity fixed but remains commercially editable. Denied orders
  // and historical previews are fully read-only.
  const isHistoricalPreviewReadOnly = previewVersion !== null;
  const isDeniedReadOnly = editingOrder?.status === 'denied';
  const isConfirmedIdentityLocked = editingOrder?.status === 'confirmed';
  const isReadOnly = isHistoricalPreviewReadOnly || isDeniedReadOnly;
  const isVersionRestoreLocked = Boolean(editingOrder && editingOrder.status !== 'draft');

  const tableInitialFilterState = useMemo(() => {
    if (orderFilterId) {
      return { id: [orderFilterId] };
    }
    return undefined;
  }, [orderFilterId]);

  // Filter orders by offerFilterId if provided
  const filteredOrders = useMemo(() => {
    if (offerFilterId) {
      return orders.filter((o) => o.linkedOfferId === offerFilterId);
    }
    return orders;
  }, [orders, offerFilterId]);

  const orderPricingMap = useMemo(() => {
    const map = new Map<string, PricingTotals>();
    for (const order of filteredOrders) {
      map.set(order.id, calculatePricingTotals(order.items, order.discount, order.discountType));
    }
    return map;
  }, [filteredOrders]);

  const paymentTermsOptions = useMemo(() => getPaymentTermsOptions(t), [t]);

  // Table columns definition with TableFilter support
  const mayAccept = useAction('accounting.clients_orders.accept');
  const mayDeny = useAction('accounting.clients_orders.deny');
  const mayHistory = useAction('accounting.clients_orders.history');
  const mayRestore = useAction('accounting.clients_orders.restore');
  const columns = useMemo(
    () => [
      {
        header: t('accounting:clientsOrders.clientColumn'),
        accessorFn: (row: ClientsOrder) => row.clientName,
        cell: ({ row }: { row: ClientsOrder }) => (
          <div>
            <div
              className={`font-bold ${isDeniedRow(row.status) ? 'text-muted-foreground' : 'text-foreground'}`}
            >
              {row.clientName}
            </div>
          </div>
        ),
      },
      {
        header: t('accounting:clientsOrders.orderNumber', { defaultValue: 'Order Number' }),
        id: 'id',
        filterParents: [t('accounting:clientsOrders.clientColumn')],
        accessorFn: (row: ClientsOrder) => row.id,
        cell: ({ row }: { row: ClientsOrder }) => (
          <span className="font-bold text-foreground">{row.id}</span>
        ),
      },
      {
        header: t('accounting:clientsOrders.description', { defaultValue: 'Description' }),
        id: 'description',
        accessorFn: (row: ClientsOrder) => row.description ?? '',
        headerClassName: 'min-w-[12rem]',
        cell: ({ row }: { row: ClientsOrder }) => (
          <span className="text-sm text-foreground">{row.description?.trim() || '-'}</span>
        ),
      },
      {
        header: t('accounting:clientsOrders.linkedProjects'),
        id: 'linkedProjectCount',
        accessorFn: (row: ClientsOrder) => row.linkedProjectCount ?? 0,
        className: 'whitespace-nowrap tabular-nums',
      },
      {
        header: t('crm:clients.tableHeaders.insertDate'),
        id: 'createdAt',
        accessorFn: (row: ClientsOrder) => row.createdAt ?? 0,
        className: 'whitespace-nowrap',
        cell: ({ row }: { row: ClientsOrder }) => {
          if (!row.createdAt) return <span className="text-xs text-muted-foreground">-</span>;
          return (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {formatInsertDate(row.createdAt, i18n.language)}
            </span>
          );
        },
        filterFormat: (value: unknown) => {
          const timestamp = typeof value === 'number' ? value : Number(value);
          if (!Number.isFinite(timestamp) || timestamp <= 0) return '-';
          return formatInsertDate(timestamp, i18n.language);
        },
      },
      {
        header: t('sales:clientQuotes.globalDiscount'),
        id: 'globalDiscount',
        accessorFn: (row: ClientsOrder) =>
          formatDiscountValue(row.discount, row.discountType, currency),
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[9rem]',
        disableSorting: true,
        cell: ({ row }: { row: ClientsOrder }) => {
          const history = isDeniedRow(row.status);
          return (
            <span
              className={`text-sm font-semibold whitespace-nowrap ${history ? 'text-muted-foreground' : 'text-foreground'}`}
            >
              {formatDiscountValue(row.discount, row.discountType, currency)}
            </span>
          );
        },
      },
      {
        header: t('accounting:clientsOrders.subtotal', { defaultValue: 'Subtotal' }),
        id: 'subtotal',
        accessorFn: (row: ClientsOrder) => orderPricingMap.get(row.id)?.grossSubtotal ?? 0,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        disableFiltering: true,
        cell: ({ row, value }: { row: ClientsOrder; value: unknown }) => (
          <PricingCell
            value={Number(value)}
            isHistory={isDeniedRow(row.status)}
            colorClass="text-foreground"
            currency={currency}
          />
        ),
      },
      {
        header: t('common:labels.totalDiscount'),
        // Keep the historical id so saved table views retain their column order and width.
        id: 'discountAmount',
        accessorFn: (row: ClientsOrder) => orderPricingMap.get(row.id)?.totalDiscountAmount ?? 0,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        disableFiltering: true,
        cell: ({ row, value }: { row: ClientsOrder; value: unknown }) => (
          <PricingCell
            value={Number(value)}
            isHistory={isDeniedRow(row.status)}
            colorClass="text-amber-600"
            prefix="-"
            dashOnZero
            currency={currency}
          />
        ),
      },
      {
        header: t('accounting:clientsOrders.margin'),
        id: 'margin',
        accessorFn: (row: ClientsOrder) => orderPricingMap.get(row.id)?.margin ?? 0,
        className: 'whitespace-nowrap text-emerald-600',
        headerClassName: 'min-w-[8rem]',
        disableFiltering: true,
        cell: ({ row, value }: { row: ClientsOrder; value: unknown }) => (
          <PricingCell
            value={Number(value)}
            isHistory={isDeniedRow(row.status)}
            colorClass="text-emerald-600"
            bold
            currency={currency}
          />
        ),
      },
      {
        header: t('sales:clientQuotes.totalCost', { defaultValue: 'Total cost' }),
        id: 'totalCost',
        accessorFn: (row: ClientsOrder) => orderPricingMap.get(row.id)?.totalCost ?? 0,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        disableFiltering: true,
        cell: ({ row, value }: { row: ClientsOrder; value: unknown }) => (
          <PricingCell
            value={Number(value)}
            isHistory={isDeniedRow(row.status)}
            colorClass="text-foreground"
            currency={currency}
          />
        ),
      },
      {
        header: t('accounting:clientsOrders.totalColumn'),
        accessorFn: (row: ClientsOrder) => orderPricingMap.get(row.id)?.total ?? 0,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[8rem]',
        disableFiltering: true,
        cell: ({ row, value }: { row: ClientsOrder; value: unknown }) => (
          <PricingCell
            value={Number(value)}
            isHistory={isDeniedRow(row.status)}
            colorClass="text-foreground"
            bold
            currency={currency}
          />
        ),
        filterFormat: (val: unknown) => formatDecimal(val as number),
      },
      {
        header: t('accounting:clientsOrders.paymentTermsColumn'),
        accessorFn: (row: ClientsOrder) =>
          row.paymentTerms === 'immediate' ? t('crm:paymentTerms.immediate') : row.paymentTerms,
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[10rem]',
        cell: ({ row }: { row: ClientsOrder }) => (
          <span
            className={`text-sm font-semibold ${isDeniedRow(row.status) ? 'text-muted-foreground' : 'text-foreground'}`}
          >
            {row.paymentTerms === 'immediate' ? t('crm:paymentTerms.immediate') : row.paymentTerms}
          </span>
        ),
      },
      {
        header: t('accounting:clientsOrders.statusColumn'),
        accessorFn: (row: ClientsOrder) => getOrderStatusLabel(row.status, t),
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[9rem]',
        cell: ({ row }: { row: ClientsOrder }) => (
          <div className={isDeniedRow(row.status) ? 'opacity-60' : ''}>
            <StatusBadge
              type={row.status as StatusType}
              label={getOrderStatusLabel(row.status, t)}
            />
          </div>
        ),
      },
      optionalTextColumn<ClientsOrder>(t('common:labels.notes'), 'notes'),
      {
        header: t('accounting:clientsOrders.actionsColumn'),
        id: 'actions',
        className: 'whitespace-nowrap',
        headerClassName: 'min-w-[9rem]',
        disableSorting: true,
        disableFiltering: true,
        align: 'right' as const,
        cell: ({ row }: { row: ClientsOrder }) => (
          <div className="flex justify-end gap-2">
            {onViewOffer && row.linkedOfferId && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onViewOffer(row.linkedOfferId as string);
                      }}
                      aria-label={t('sales:clientOffers.viewOffer', { defaultValue: 'View offer' })}
                      className={TABLE_ROW_ACTION_BUTTON_CLASSNAME}
                    >
                      <i className="fa-solid fa-link"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {t('sales:clientOffers.viewOffer', { defaultValue: 'View offer' })}
                </TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditModal(row);
                    }}
                    aria-label={
                      row.status === 'denied'
                        ? t('accounting:clientsOrders.viewOrder')
                        : t('accounting:clientsOrders.editOrder')
                    }
                    className={TABLE_ROW_ACTION_BUTTON_CLASSNAME}
                  >
                    <i
                      className={`fa-solid ${row.status === 'denied' ? 'fa-eye' : 'fa-pen-to-square'}`}
                    ></i>
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {row.status === 'denied'
                  ? t('accounting:clientsOrders.viewOrder')
                  : t('accounting:clientsOrders.editOrder')}
              </TooltipContent>
            </Tooltip>
            {row.status === 'draft' && (
              <>
                {mayAccept && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleStatusUpdate(row, { status: 'confirmed' });
                          }}
                          aria-label={t('accounting:clientsOrders.markAsConfirmed')}
                          className="p-2 text-emerald-700 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                        >
                          <i className="fa-solid fa-check"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{t('accounting:clientsOrders.markAsConfirmed')}</TooltipContent>
                  </Tooltip>
                )}
                {mayDeny && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleStatusUpdate(row, { status: 'denied' });
                          }}
                          aria-label={t('accounting:clientsOrders.markAsDenied')}
                          className="p-2 text-red-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{t('accounting:clientsOrders.markAsDenied')}</TooltipContent>
                  </Tooltip>
                )}
                <TableActionTooltip label={t('accounting:clientsOrders.deleteOrder')}>
                  {() => (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        confirmDelete(row);
                      }}
                      aria-label={t('accounting:clientsOrders.deleteOrder')}
                      className="p-2 text-red-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  )}
                </TableActionTooltip>
              </>
            )}
          </div>
        ),
      },
    ],
    [
      mayAccept,
      mayDeny,
      currency,
      handleStatusUpdate,
      onViewOffer,
      t,
      confirmDelete,
      openEditModal,
      orderPricingMap,
      i18n.language,
    ],
  );

  const createProjectFromCurrentOrder =
    editingOrder?.status === 'confirmed' && !previewVersion
      ? getCreateProjectFromOrderAction?.(editingOrder)
      : undefined;

  return {
    activeClients,
    saving: Boolean(viewState.saving),
    addProductRow,
    productsById,
    allSupplierOrderIds,
    canViewInternalListing,
    canViewSupplierOrders,
    closeEditModal,
    columns,
    mayHistory,
    mayRestore,
    currency,
    editingOrder,
    errors: previewVersion ? {} : errors,
    filteredOrders,
    formData: displayedForm,
    handleClearPreview,
    handleClientChange,
    handleDelete,
    handleDurationUnitChange,
    handleDurationValueChange,
    handleSubmit,
    handleUnitTypeChange,
    handleVersionPreview: setPreviewVersion,
    handleVersionRestored,
    i18n,
    isDeleteConfirmOpen,
    isConfirmedIdentityLocked,
    isLinkedProductMissing,
    isModalOpen,
    isReadOnly,
    isVersionRestoreLocked,
    onViewOffer,
    createProjectFromCurrentOrder,
    offers,
    openEditModal,
    orderToDelete,
    paymentTermsOptions,
    previewVersion,
    productOptions,
    productRowToDelete,
    removeProductRow,
    setFormData,
    setIsDeleteConfirmOpen,
    setProductRowToDelete,
    t,
    tableInitialFilterState,
    updateProductRow,
  };
};

type ClientsOrdersController = ReturnType<typeof useClientsOrdersController>;

const ClientsOrdersView: React.FC<ClientsOrdersViewProps> = (props) => {
  const controller = useClientsOrdersController(props);
  return <ClientsOrdersLayout controller={controller} />;
};

const ClientsOrdersLayout: React.FC<{ controller: ClientsOrdersController }> = ({ controller }) => (
  <div className="space-y-8">
    <ClientsOrderModal controller={controller} />
    <ClientsOrdersDeleteDialogs controller={controller} />
    <ClientsOrdersHeader controller={controller} />
    <StandardTable<ClientsOrder>
      title={controller.t('accounting:clientsOrders.title')}
      data={controller.filteredOrders}
      columns={controller.columns}
      defaultRowsPerPage={10}
      initialFilterState={controller.tableInitialFilterState}
      containerClassName="overflow-visible"
      rowClassName={(row: ClientsOrder) =>
        isDeniedRow(row.status) ? 'bg-muted text-muted-foreground' : 'hover:bg-muted/50'
      }
      onRowClick={(row: ClientsOrder) => controller.openEditModal(row)}
    />
  </div>
);

const ClientsOrdersHeader: React.FC<{ controller: ClientsOrdersController }> = ({ controller }) => (
  <PageHeader title={controller.t('accounting:clientsOrders.title')} />
);

const ClientsOrderModal: React.FC<{ controller: ClientsOrdersController }> = ({ controller }) => (
  <Modal isOpen={controller.isModalOpen} onClose={controller.closeEditModal}>
    <ModalContent size="full" className="max-h-[90vh]">
      <form onSubmit={controller.handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <ModalHeader>
          <div className="flex w-full items-start justify-between gap-4">
            <ModalTitle className="min-w-0 flex-1 flex-wrap items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <i
                  className={`fa-solid ${controller.isReadOnly ? 'fa-eye' : 'fa-pen-to-square'}`}
                  aria-hidden="true"
                ></i>
              </span>
              {controller.isReadOnly
                ? controller.t('common:buttons.view')
                : controller.t('accounting:clientsOrders.editOrder')}
              {controller.editingOrder?.status === 'confirmed' ? (
                <ModalReadOnlyStatusBanner>
                  {controller.t('accounting:clientsOrders.confirmedIdentityLockedStatus')}
                </ModalReadOnlyStatusBanner>
              ) : null}
              {controller.editingOrder?.status === 'denied' ? (
                <ModalReadOnlyStatusBanner>
                  {controller.t('accounting:clientsOrders.readOnlyStatus', {
                    status: getOrderStatusLabel(controller.editingOrder.status, controller.t),
                  })}
                </ModalReadOnlyStatusBanner>
              ) : null}
            </ModalTitle>
            <div className="flex shrink-0 items-center gap-2">
              {controller.formData.linkedOfferId && controller.onViewOffer ? (
                <LinkedRecordHeaderButton
                  label={controller.t('sales:clientOffers.viewLinkedOffer', {
                    defaultValue: 'View linked offer',
                  })}
                  onClick={() => {
                    const offerId = controller.formData.linkedOfferId;
                    if (offerId && controller.onViewOffer) {
                      controller.onViewOffer(offerId);
                    }
                  }}
                />
              ) : null}
              <ModalCloseButton onClick={controller.closeEditModal} />
            </div>
          </div>
        </ModalHeader>
        <ModalBody className="flex-1 space-y-5">
          {controller.mayHistory && controller.editingOrder?.id ? (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(28rem,40rem)]">
              <div className="min-w-0 space-y-5">
                <OrderDetailsSection controller={controller} />
              </div>
              <OrderVersionsPanel
                className="min-w-0 lg:justify-self-stretch"
                orderId={controller.editingOrder.id}
                version={controller.editingOrder.version}
                selectedVersionId={controller.previewVersion?.id ?? null}
                onPreview={controller.handleVersionPreview}
                onClearPreview={controller.handleClearPreview}
                onRestored={controller.handleVersionRestored}
                disabled={!controller.mayRestore || controller.isVersionRestoreLocked}
              />
            </div>
          ) : (
            <OrderDetailsSection controller={controller} />
          )}
          <OrderItemsSection controller={controller} />
          <OrderNotesSummarySection controller={controller} />
        </ModalBody>
        <ModalFooter>
          {controller.createProjectFromCurrentOrder && (
            <Button
              type="button"
              variant="outline"
              onClick={controller.createProjectFromCurrentOrder}
            >
              {controller.t('projects:projects.createFromOrder')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={controller.closeEditModal}>
            {controller.t('common:buttons.cancel')}
          </Button>
          {!controller.previewVersion && (
            <Button type="submit" disabled={controller.isReadOnly || controller.saving}>
              {controller.t('accounting:clientsOrders.updateOrder')}
            </Button>
          )}
        </ModalFooter>
      </form>
    </ModalContent>
  </Modal>
);

const OrderSectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
    <span className="size-1.5 rounded-full bg-primary"></span>
    {children}
  </h4>
);

const OrderDetailsSection: React.FC<{ controller: ClientsOrdersController }> = ({ controller }) => (
  <div className="space-y-2">
    <OrderSectionTitle>{controller.t('accounting:clientsOrders.orderDetails')}</OrderSectionTitle>
    <div className="grid grid-cols-2 gap-3">
      <Field data-invalid={Boolean(controller.errors.clientId)}>
        <SelectControl
          id="client-order-client"
          options={controller.activeClients.map((client) => ({ id: client.id, name: client.name }))}
          value={controller.formData.clientId || ''}
          onChange={(value) => controller.handleClientChange(value as string)}
          label={controller.t('accounting:clientsOrders.client')}
          required
          placeholder={controller.t('sales:clientQuotes.selectAClient')}
          searchable={true}
          disabled={controller.isReadOnly || controller.isConfirmedIdentityLocked}
          buttonClassName={controller.errors.clientId ? 'h-9 border-destructive' : 'h-9'}
        />
        <FieldError className="text-xs">{controller.errors.clientId}</FieldError>
      </Field>
      <Field>
        <FieldLabel>
          {controller.t('accounting:clientsOrders.orderNumber', {
            defaultValue: 'Order Number',
          })}
        </FieldLabel>
        <div
          className={`flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium ${
            controller.isReadOnly || controller.isConfirmedIdentityLocked
              ? 'bg-muted text-muted-foreground'
              : 'bg-muted/30 text-foreground'
          }`}
        >
          {controller.editingOrder?.id || '-'}
        </div>
      </Field>
      <Field>
        <SelectControl
          id="client-order-payment-terms"
          options={controller.paymentTermsOptions}
          value={controller.formData.paymentTerms || 'immediate'}
          onChange={(value) =>
            controller.setFormData((prev) => ({
              ...prev,
              paymentTerms: value as ClientsOrder['paymentTerms'],
            }))
          }
          label={controller.t('accounting:clientsOrders.paymentTerms')}
          searchable={false}
          disabled={controller.isReadOnly}
          buttonClassName="h-9"
        />
      </Field>
      <Field>
        <FieldLabel>
          {controller.t('accounting:clientsOrders.paymentDueDate', {
            defaultValue: 'Payment due date',
          })}
        </FieldLabel>
        <div className="flex h-9 items-center rounded-md border border-border bg-muted/30 px-3 text-sm font-medium text-foreground">
          {computeDueDate(
            controller.editingOrder?.createdAt,
            controller.formData.paymentTerms,
            controller.t,
          )}
        </div>
      </Field>
    </div>
    <Field className="w-full">
      <FieldLabel htmlFor="client-order-description">
        {controller.t('accounting:clientsOrders.description', {
          defaultValue: 'Description',
        })}
      </FieldLabel>
      <Input
        id="client-order-description"
        type="text"
        value={controller.formData.description ?? ''}
        onChange={(event) =>
          controller.setFormData((previous) => ({
            ...previous,
            description: event.target.value,
          }))
        }
        disabled={controller.isReadOnly}
      />
    </Field>
  </div>
);

const getClientsOrderItemPricing = (item: ClientsOrderItem) => getItemPricingContext(item);

const getClientsOrderItemRevenue = (item: ClientsOrderItem) =>
  getClientsOrderItemPricing(item).netRevenue;

const getClientsOrderItemMargin = (item: ClientsOrderItem) =>
  getClientsOrderItemPricing(item).lineMargin;
const OrderItemsSection: React.FC<{ controller: ClientsOrdersController }> = ({ controller }) => {
  const items = controller.formData.items;
  const getIndex = useMemo(() => createLineItemIndexResolver(items), [items]);

  const columns: Column<ClientsOrderItem>[] = [
    {
      id: 'supplierOrder',
      header: controller.t('accounting:clientsOrders.supplierOrderColumn', {
        defaultValue: 'Supplier Order',
      }),
      minWidth: 244,
      accessorFn: (item) =>
        item.supplierSaleId
          ? `${item.supplierSaleSupplierName ?? ''} ${item.supplierSaleId}`.trim()
          : '',
      cell: ({ row }) => (
        <div className="min-w-[220px]">
          <OrderItemSupplierField controller={controller} item={row} />
        </div>
      ),
    },
    {
      id: 'product',
      header: controller.t('sales:clientQuotes.productsServices'),
      minWidth: 244,
      accessorFn: (item) =>
        (item.packageGroup && item.productName) ||
        (item.productId && controller.productsById.get(item.productId)?.name) ||
        item.productName ||
        '',
      cell: ({ row }) => (
        <div className="min-w-[220px]">
          <OrderItemProductField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'quantity',
      header: controller.t('sales:clientQuotes.qty'),
      ...CUSTOMER_UNIT_COLUMN,
      accessorKey: 'quantity',
      align: 'right',
      cell: ({ row }) => (
        <div className="w-max ml-auto">
          <OrderItemQuantityField
            controller={controller}
            item={row}
            index={getIndex(row)}
            isSupply={
              (row.productId && controller.productsById.get(row.productId)?.type) === 'supply' &&
              !isTimeCostUnit(row.productCostUnit)
            }
          />
        </div>
      ),
    },
    {
      id: 'duration',
      header: controller.t('sales:clientQuotes.durationColumn', { defaultValue: 'Duration' }),
      ...CUSTOMER_UNIT_COLUMN,
      accessorFn: (item) => getClientsOrderItemPricing(item).durationMultiplier,
      align: 'right',
      cell: ({ row }) => (
        <div className="w-max ml-auto">
          <OrderItemDurationField
            controller={controller}
            index={getIndex(row)}
            durationUnit={normalizeDurationUnit(row.durationUnit)}
            durationValue={getDurationInputValue(row)}
          />
        </div>
      ),
    },
    {
      id: 'cost',
      header: controller.t('crm:internalListing.cost'),
      accessorFn: (item) => getClientsOrderItemPricing(item).unitCost,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <OrderItemCostField
            controller={controller}
            item={row}
            index={getIndex(row)}
            unitCost={
              row.supplierQuoteItemId
                ? (row.supplierQuoteUnitPrice ?? undefined)
                : row.productCost === undefined
                  ? undefined
                  : getClientsOrderItemPricing(row).unitCost
            }
          />
        </div>
      ),
    },
    {
      id: 'unitPrice',
      header: controller.t('crm:internalListing.salePrice'),
      accessorKey: 'unitPrice',
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <OrderItemSalePriceField
            controller={controller}
            index={getIndex(row)}
            unitPrice={Number.isFinite(Number(row.unitPrice)) ? Number(row.unitPrice) : undefined}
          />
        </div>
      ),
    },
    {
      id: 'mol',
      header: controller.t('sales:clientQuotes.molLabel', { defaultValue: 'MOL' }),
      accessorFn: (item) => getClientsOrderItemPricing(item).molPercentage,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[100px]">
          <OrderItemMolField
            controller={controller}
            index={getIndex(row)}
            molPercentage={row.productMolPercentage ?? undefined}
          />
        </div>
      ),
    },
    {
      id: 'totalCost',
      header: controller.t('sales:clientQuotes.totalCost', { defaultValue: 'Total cost' }),
      accessorFn: (item) => getClientsOrderItemPricing(item).lineCost,
      align: 'right',
      cell: ({ row }) => (
        <OrderItemAmountField
          label={controller.t('sales:clientQuotes.totalCost', { defaultValue: 'Total cost' })}
          value={getClientsOrderItemPricing(row).lineCost}
          currency={controller.currency}
          className="min-w-[110px]"
        />
      ),
    },
    {
      id: 'discount',
      header: controller.t('common:labels.discount'),
      accessorFn: (item) => item.discount ?? 0,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[110px]">
          <OrderItemDiscountField controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'margin',
      header: controller.t('sales:clientQuotes.marginLabel'),
      accessorFn: getClientsOrderItemMargin,
      align: 'right',
      className: 'text-emerald-600',
      cell: ({ row }) => (
        <OrderItemAmountField
          label={controller.t('sales:clientQuotes.marginLabel')}
          value={getClientsOrderItemMargin(row)}
          currency={controller.currency}
          className="min-w-[110px]"
          valueClassName="text-emerald-600"
        />
      ),
    },
    {
      id: 'revenue',
      header: controller.t('sales:clientQuotes.revenue'),
      accessorFn: getClientsOrderItemRevenue,
      align: 'right',
      cell: ({ row }) => (
        <OrderItemAmountField
          label={controller.t('sales:clientQuotes.revenue')}
          value={getClientsOrderItemRevenue(row)}
          currency={controller.currency}
          className="min-w-[120px]"
        />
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
          disabled={controller.isReadOnly || Boolean(row.supplierSaleId)}
          title={
            row.supplierSaleId
              ? controller.t('accounting:clientsOrders.supplierOrderLineLocked', {
                  defaultValue:
                    'This line is linked to a supplier order and cannot be removed here.',
                })
              : undefined
          }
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
        <OrderSectionTitle>{controller.t('sales:clientQuotes.productsServices')}</OrderSectionTitle>
        <AddLineMenu
          canViewInternalListing={controller.canViewInternalListing}
          disabled={controller.isReadOnly}
          onAddItem={controller.addProductRow}
          version={getDocumentPricingSemanticsVersion(items)}
          onAddPackage={(lines) =>
            controller.setFormData((prev) => ({
              ...prev,
              items: [
                ...(prev.items ?? []),
                ...lines.map((line) => ({ ...line, orderId: prev.id ?? '' })),
              ],
            }))
          }
        />
      </div>
      <FieldError className="text-xs">{controller.errors.items}</FieldError>
      <PackageLines<ClientsOrderItem>
        reorderable
        items={items ?? []}
        document={{
          ...controller.formData,
          id: controller.editingOrder?.id || controller.formData.id,
        }}
        currency={controller.currency}
        readOnly={controller.isReadOnly}
        onChange={(next) => controller.setFormData((prev) => ({ ...prev, items: next }))}
        title={controller.t('sales:clientQuotes.productsServices')}
        persistenceKey="accounting.clientOrders.items"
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
            {controller.t('sales:clientQuotes.noProductsAdded')}
          </div>
        }
      />
    </div>
  );
};
const OrderItemSupplierField: React.FC<{
  controller: ClientsOrdersController;
  item: ClientsOrderItem;
}> = ({ controller, item }) => {
  const supplierOrderHref = buildSupplierOrderQuickViewHref(
    item.supplierSaleId,
    controller.allSupplierOrderIds,
  );

  return (
    <div className="relative min-w-0 space-y-1 lg:col-span-2 lg:space-y-0">
      <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
        {controller.t('accounting:clientsOrders.supplierOrderColumn', {
          defaultValue: 'Supplier Order',
        })}
      </FieldLabel>
      <div className="flex h-9 items-center rounded-md border border-border bg-background px-3">
        {item.supplierSaleId ? (
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
            {item.supplierSaleSupplierName ?? '-'} · {item.supplierSaleId}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {controller.t('accounting:clientsOrders.noSupplierOrder', {
              defaultValue: 'No supplier order',
            })}
          </span>
        )}
        {controller.canViewSupplierOrders && (
          <QuickViewLinkButton
            href={supplierOrderHref}
            label={controller.t('accounting:clientsOrders.openSupplierOrderInNewTab', {
              defaultValue: 'Open supplier order in a new tab',
            })}
            disabledLabel={controller.t(
              'accounting:clientsOrders.supplierOrderShortcutUnavailable',
              { defaultValue: 'No linked supplier order to open' },
            )}
          />
        )}
      </div>
    </div>
  );
};

const OrderItemProductField: React.FC<{
  controller: ClientsOrdersController;
  item: ClientsOrderItem;
  index: number;
}> = ({ controller, item, index }) => {
  const productHref = buildProductQuickViewHref(item.productId, controller.productsById);

  return (
    <div className="min-w-0 space-y-1 lg:col-span-2 lg:space-y-0">
      <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
        {controller.t('sales:clientQuotes.productsServices')}
      </FieldLabel>
      <div className="relative flex items-center gap-1">
        <ProductSelectOrFallback
          currency={controller.currency}
          catalog={controller.canViewInternalListing ? controller.productsById : undefined}
          item={item}
          index={index}
          options={controller.productOptions}
          isProductMissing={controller.isLinkedProductMissing(item)}
          isReadOnly={controller.isReadOnly}
          ariaLabel={controller.t('sales:clientQuotes.selectProduct')}
          placeholder={controller.t('sales:clientQuotes.selectProduct')}
          onProductChange={(idx, productId) =>
            controller.updateProductRow(idx, 'productId', productId)
          }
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

const OrderItemQuantityField: React.FC<{
  controller: ClientsOrdersController;
  item: ClientsOrderItem;
  index: number;
  isSupply: boolean;
}> = ({ controller, item, index, isSupply }) => (
  <div className="space-y-1 lg:col-span-2 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('sales:clientQuotes.qty')}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        step="0.01"
        min="0"
        required
        placeholder="0,00"
        aria-label={controller.t('sales:clientQuotes.qty')}
        value={item.quantity}
        onValueChange={(value) => {
          const parsed = parseFloat(value);
          controller.updateProductRow(
            index,
            'quantity',
            value === '' || Number.isNaN(parsed) ? Number.NaN : parsed,
          );
        }}
        disabled={controller.isReadOnly || Boolean(item.supplierQuoteItemId)}
        className="field-sizing-content w-auto min-w-[5ch] flex-none text-right"
      />
      <span className="shrink-0 text-xs font-medium text-muted-foreground">/</span>
      <UnitTypeSelector
        value={(item.unitType || DEFAULT_UNIT_TYPE) as SupplierUnitType}
        onChange={(value) => controller.handleUnitTypeChange(index, value)}
        isSupply={isSupply}
        quantity={Number(item.quantity) || 0}
        disabled={controller.isReadOnly || Boolean(item.supplierQuoteItemId)}
        i18nPrefix="sales:clientQuotes"
      />
    </div>
  </div>
);

const OrderItemDurationField: React.FC<{
  controller: ClientsOrdersController;
  index: number;
  durationUnit: DurationUnit;
  durationValue?: number;
}> = ({ controller, index, durationUnit, durationValue }) => (
  <div className="space-y-1 lg:col-span-2 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('sales:clientQuotes.durationColumn', { defaultValue: 'Duration' })}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        step="1"
        min="1"
        placeholder="0"
        aria-label={controller.t('sales:clientQuotes.durationColumn', {
          defaultValue: 'Duration',
        })}
        value={durationValue}
        onValueChange={(value) => controller.handleDurationValueChange(index, value)}
        disabled={controller.isReadOnly || durationUnit === 'na'}
        className="field-sizing-content h-9 w-auto min-w-[5ch] flex-none text-right font-medium"
      />
      <span className="shrink-0 text-[9px] font-medium text-muted-foreground">/</span>
      <DurationUnitSelector
        value={durationUnit}
        onChange={(value) => controller.handleDurationUnitChange(index, value)}
        count={durationValue ?? 0}
        disabled={controller.isReadOnly}
      />
    </div>
  </div>
);

const OrderItemCostField: React.FC<{
  controller: ClientsOrdersController;
  item: ClientsOrderItem;
  index: number;
  unitCost?: number;
}> = ({ controller, item, index, unitCost }) => (
  <div className="space-y-1 lg:col-span-1 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('crm:internalListing.cost')}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        value={unitCost}
        placeholder="0,00"
        aria-label={controller.t('crm:internalListing.cost')}
        formatDecimals={2}
        onValueChange={(value) => {
          if (!controller.isReadOnly) {
            controller.setFormData(makeCostUpdater<Partial<ClientsOrder>>(index, value));
          }
        }}
        disabled={controller.isReadOnly}
        className={compactInputClass}
      />
      <span className="shrink-0 text-[9px] font-medium text-muted-foreground">
        {controller.currency}
      </span>
      {item.supplierQuoteItemId && (
        <SupplierQuoteCostHint descriptionKey="clientsOrders.supplierQuoteCostTooltip" />
      )}
    </div>
  </div>
);

const OrderItemMolField: React.FC<{
  controller: ClientsOrdersController;
  index: number;
  molPercentage?: number;
}> = ({ controller, index, molPercentage }) => (
  <div className="space-y-1 lg:col-span-1 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('sales:clientQuotes.molLabel', { defaultValue: 'MOL' })}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        value={molPercentage}
        placeholder="0,00"
        min={MIN_MOL_PERCENTAGE}
        max={MAX_MOL_PERCENTAGE}
        allowNegative
        aria-label={controller.t('sales:clientQuotes.molLabel', { defaultValue: 'MOL' })}
        formatDecimals={MOL_PERCENTAGE_DECIMALS}
        onValueChange={(value) => {
          if (!controller.isReadOnly) {
            controller.setFormData(makeMolUpdater<Partial<ClientsOrder>>(index, value));
          }
        }}
        disabled={controller.isReadOnly}
        className={compactInputClass}
      />
      <span className="shrink-0 text-[9px] font-medium text-muted-foreground">%</span>
    </div>
  </div>
);

const OrderItemSalePriceField: React.FC<{
  controller: ClientsOrdersController;
  index: number;
  unitPrice?: number;
}> = ({ controller, index, unitPrice }) => (
  <div className="space-y-1 lg:col-span-1 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('crm:internalListing.salePrice')}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        value={unitPrice}
        placeholder="0,00"
        min={0}
        aria-label={controller.t('crm:internalListing.salePrice')}
        formatDecimals={2}
        onValueChange={(value) => {
          if (!controller.isReadOnly) {
            controller.setFormData(makeUnitPriceUpdater<Partial<ClientsOrder>>(index, value));
          }
        }}
        disabled={controller.isReadOnly}
        className="field-sizing-content h-9 w-auto min-w-[5rem] max-w-[24ch] flex-none text-right font-medium"
      />
      <span className="shrink-0 text-[9px] font-medium text-muted-foreground">
        {controller.currency}
      </span>
    </div>
  </div>
);

const OrderItemDiscountField: React.FC<{
  controller: ClientsOrdersController;
  item: ClientsOrderItem;
  index: number;
}> = ({ controller, item, index }) => (
  <div className="space-y-1 lg:col-span-1 lg:space-y-0">
    <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
      {controller.t('common:labels.discount')}
    </FieldLabel>
    <div className="flex h-9 items-center justify-end gap-1">
      <ValidatedNumberInput
        value={item.discount}
        placeholder="0,00"
        min={0}
        max={100}
        step="0.01"
        formatDecimals={2}
        aria-label={controller.t('common:labels.discount')}
        onValueChange={(value) =>
          controller.updateProductRow(index, 'discount', parseOptionalNumberInputValue(value))
        }
        disabled={controller.isReadOnly}
        className={compactInputClass}
      />
      <span className="shrink-0 text-[9px] font-medium text-muted-foreground">%</span>
    </div>
  </div>
);

const OrderItemAmountField: React.FC<{
  label: string;
  value: number;
  currency: string;
  className: string;
  valueClassName?: string;
}> = ({ label, value, currency, className, valueClassName = 'text-foreground' }) => {
  const valueLabel = (
    <span className={`text-xs font-bold ${valueClassName}`}>
      {formatDecimal(value)} {currency}
    </span>
  );

  return (
    <div className={`space-y-1 ${className} lg:space-y-0`}>
      <FieldLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
        {label}
      </FieldLabel>
      <div className="flex h-9 items-center justify-end whitespace-nowrap px-3 text-sm font-bold text-foreground">
        {valueLabel}
      </div>
    </div>
  );
};

const OrderNotesSummarySection: React.FC<{ controller: ClientsOrdersController }> = ({
  controller,
}) => {
  const {
    grossSubtotal,
    totalDiscountAmount,
    totalDiscountPercentage,
    total,
    margin,
    marginPercentage,
  } = calculatePricingTotals(
    controller.formData.items || [],
    controller.formData.discount || 0,
    controller.formData.discountType || 'percentage',
  );

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4 md:flex-row">
      <Field className="md:w-2/3">
        <OrderSectionTitle>{controller.t('accounting:clientsOrders.notes')}</OrderSectionTitle>
        <FieldLabel htmlFor="client-order-notes" className="sr-only">
          {controller.t('accounting:clientsOrders.notes')}
        </FieldLabel>
        <Textarea
          id="client-order-notes"
          rows={4}
          value={controller.formData.notes}
          onChange={(event) =>
            controller.setFormData((prev) => ({ ...prev, notes: event.target.value }))
          }
          placeholder={controller.t('sales:clientQuotes.additionalNotesPlaceholder')}
          disabled={controller.isReadOnly}
          className="min-h-28 resize-none"
        />
      </Field>
      <div className="space-y-2 md:w-1/3">
        <OrderSectionTitle>
          {controller.t('accounting:clientsOrders.summary', { defaultValue: 'Summary' })}
        </OrderSectionTitle>
        <CostSummaryPanel
          currency={controller.currency}
          subtotal={grossSubtotal}
          total={total}
          subtotalLabel={controller.t('sales:clientQuotes.subtotal', {
            defaultValue: 'Subtotal',
          })}
          totalLabel={controller.t('sales:clientQuotes.totalLabel')}
          globalDiscount={{
            label: controller.t('sales:clientQuotes.globalDiscount', {
              defaultValue: 'Global Discount',
            }),
            value: controller.formData.discount || 0,
            type: controller.formData.discountType || 'percentage',
            onChange: (value) => {
              controller.setFormData((prev) => ({
                ...prev,
                discount: parseNumberInputValue(value),
              }));
            },
            onTypeChange: (type) =>
              controller.setFormData((prev) => ({ ...prev, discountType: type })),
            disabled: controller.isReadOnly,
          }}
          discountRow={
            totalDiscountAmount > 0
              ? {
                  label: controller.t('common:labels.totalDiscount'),
                  amount: totalDiscountAmount,
                  percentage: totalDiscountPercentage,
                }
              : undefined
          }
          margin={{
            label: `${controller.t('sales:clientQuotes.marginLabel')} (${formatMolPercentage(marginPercentage)})`,
            amount: margin,
          }}
        />
      </div>
    </div>
  );
};

const ClientsOrdersDeleteDialogs: React.FC<{ controller: ClientsOrdersController }> = ({
  controller,
}) => (
  <>
    <DeleteConfirmModal
      isOpen={controller.isDeleteConfirmOpen}
      onClose={() => controller.setIsDeleteConfirmOpen(false)}
      onConfirm={controller.handleDelete}
      title={controller.t('accounting:clientsOrders.deleteOrderTitle')}
      description={controller.t('accounting:clientsOrders.deleteOrderConfirm', {
        clientName: controller.orderToDelete?.clientName,
      })}
    />
    <DeleteConfirmModal
      isOpen={controller.productRowToDelete !== null}
      onClose={() => controller.setProductRowToDelete(null)}
      onConfirm={() => {
        if (controller.productRowToDelete !== null) {
          controller.removeProductRow(controller.productRowToDelete);
        }
        controller.setProductRowToDelete(null);
      }}
      title={controller.t('accounting:clientsOrders.removeProductTitle')}
      description={controller.t('accounting:clientsOrders.removeProductConfirm')}
      zIndex={70}
    />
  </>
);

export default ClientsOrdersView;
