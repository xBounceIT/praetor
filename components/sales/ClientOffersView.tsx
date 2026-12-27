import { RotateCcw } from 'lucide-react';
import type React from 'react';
import { useCallback, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PackageLines, AddLineMenu } from '@/components/sales/PackageLines';
import { LinkedRecordHeaderButton } from '@/components/shared/LinkedRecordHeaderButton';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import { packageRemovalPatch } from '@/utils/productPackages';
import { useDocumentCodePreview } from '../../hooks/useDocumentCodePreview';
import { useLatestRef } from '../../hooks/useLatestRef';
import { useVersionHistoryDialogOpen } from '../../hooks/useVersionHistoryDialogOpen';
import { isTimeCostUnit } from '../../server/utils/cost-unit';
import { customerActions, type CustomerIntent } from '../../services/api/customerIntent';
import { normalizeClientOfferItem } from '../../services/api/normalizers';
import type {
  Client,
  ClientOffer,
  ClientOfferItem,
  DiscountType,
  DurationUnit,
  OfferVersion,
  Product,
  Quote,
  SupplierQuote,
  SupplierUnitType,
} from '../../types';
import {
  addMonthsToDateOnly,
  formatDateOnlyForLocale,
  getLocalDateString,
  isDateOnlyBeforeToday,
  normalizeDateOnlyString,
} from '../../utils/date';
import { formatDocumentCode } from '../../utils/document-code';
import { getLinkedFieldStatus } from '../../utils/fieldStatus';
import { getHistoryPreviewIds } from '../../utils/historyPreview';
import {
  createLineItemIndexResolver,
  createTemporaryLineItemId,
  isTemporaryLineItem,
} from '../../utils/lineItemIndex';
import {
  calculatePricingTotals,
  durationValueToMonths,
  EMPTY_PRICING_TOTALS,
  formatDecimal,
  formatMolPercentage,
  formatNumber,
  getDurationInputValue,
  getEffectiveUnitCost,
  getItemPricingContext,
  isPositiveFiniteNumber,
  MAX_MOL_PERCENTAGE,
  MIN_MOL_PERCENTAGE,
  MOL_PERCENTAGE_DECIMALS,
  normalizeDurationForSubmit,
  normalizeDurationUnit,
  type PricingTotals,
  parseDurationValueToMonths,
} from '../../utils/numbers';
import { getPaymentTermsOptions } from '../../utils/options';
import {
  catalogProductPricing,
  makeUnitTypeUpdater,
  makeCostUpdater,
  makeMolUpdater,
  makeRevenueUpdater,
  makeUnitPriceUpdater,
  parsePricingFactor,
} from '../../utils/pricingHandlers';
import {
  buildProductQuickViewHref,
  buildSupplierQuoteQuickViewHref,
  resolveLinkedSupplierQuoteId,
} from '../../utils/quickViewLinks';
import { effectiveQuoteStatus } from '../../utils/quoteStatus';
import {
  buildSupplierQuoteItemIndex,
  getDocumentPricingSemanticsVersion,
  isSupplierLineLocked,
  isSupplierLineStale,
  pickedSupplierLineFields,
  refreshedSupplierLineFields,
} from '../../utils/supplierLineSync';
import { toastError } from '../../utils/toast';
import CostSummaryPanel from '../shared/CostSummaryPanel';
import DateField from '../shared/DateField';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import DurationUnitSelector from '../shared/DurationUnitSelector';
import FieldTooltip from '../shared/FieldTooltip';
import HeaderAddButton from '../shared/HeaderAddButton';
import {
  LINE_ITEM_NOTE_CELL_CLASSNAME,
  LINE_ITEM_NOTE_COLUMN_MIN_WIDTH,
  CUSTOMER_UNIT_COLUMN,
  SUPPLIER_QUOTE_COLUMN,
} from '../shared/lineItemColumnStyles';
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
import { ModalRestoreToDraftButton } from '../shared/ModalRestoreToDraftButton';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import SelectControl from '../shared/SelectControl';
import StaleSupplierDataButton from '../shared/StaleSupplierDataButton';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge, { type StatusType } from '../shared/StatusBadge';
import SupplierQuoteCostHint from '../shared/SupplierQuoteCostHint';
import UnitTypeSelector from '../shared/UnitTypeSelector';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { VersionHistoryDialog } from '../shared/VersionHistoryDialog';
import { OfferRevisionsPanel } from './OfferRevisionsPanel';
import OfferVersionsPanel from './OfferVersionsPanel';
import ProductSelectOrFallback from './ProductSelectOrFallback';
import { renderProductLineActions } from './renderProductLineActions';

export interface ClientOffersViewProps {
  offers: ClientOffer[];
  quotes?: Quote[];
  clients: Client[];
  products: Product[];
  supplierQuotes: SupplierQuote[];
  offerIdsWithOrders: ReadonlySet<string>;
  onAddOffer?: (offerData: Partial<ClientOffer>) => void | Promise<void>;
  onUpdateOffer: (
    id: string,
    updates: Partial<ClientOffer>,
    intent?: CustomerIntent,
  ) => void | Promise<ClientOffer | void>;
  onRevertOfferToDraft?: (
    id: string,
    reason?: string,
    intent?: CustomerIntent,
  ) => void | Promise<ClientOffer | void>;
  onDeleteOffer: (id: string, intent?: CustomerIntent) => void | Promise<void>;
  onOfferRestored?: (offer: ClientOffer) => void;
  onCreateClientsOrder?: (offer: ClientOffer, intent?: CustomerIntent) => void | Promise<void>;
  onViewOrder?: (orderId: string) => void;
  onViewQuote?: (quoteId: string) => void;
  canRevertTerminalStatus?: boolean;
  canEditRevisionTitles?: boolean;
  currency: string;
  canViewSupplierQuotes?: boolean;
  canViewInternalListing?: boolean;
  quoteFilterId?: string | null;
  offerFilterId?: string | null;
}

const offerToFormData = (offer: ClientOffer): Partial<ClientOffer> => ({
  ...offer,
  expirationDate: offer.expirationDate ? normalizeDateOnlyString(offer.expirationDate) : '',
});

const getDefaultFormData = (): Partial<ClientOffer> => ({
  id: '',
  description: '',
  linkedQuoteId: '',
  clientId: '',
  clientName: '',
  items: [],
  paymentTerms: 'immediate',
  discount: 0,
  discountType: 'percentage',
  status: 'draft',
  expirationDate: addMonthsToDateOnly(getLocalDateString(), 1),
  notes: '',
});

const formatPercentageLabelValue = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return formatNumber(rounded, { maximumFractionDigits: 2 });
};

const getDiscountPercentageValue = (
  discount: number,
  discountType: DiscountType,
  subtotal: number,
  discountAmount: number,
): number => {
  if (discountType === 'percentage') {
    return Number.isFinite(discount) ? discount : 0;
  }

  if (!Number.isFinite(subtotal) || subtotal <= 0 || !Number.isFinite(discountAmount)) {
    return 0;
  }

  return (discountAmount / subtotal) * 100;
};

const getDiscountPercentageLabelValue = (
  discount: number,
  discountType: DiscountType,
  subtotal: number,
  discountAmount: number,
): string =>
  `${formatPercentageLabelValue(
    getDiscountPercentageValue(discount, discountType, subtotal, discountAmount),
  )}%`;

interface ClientOffersViewState {
  editingOffer: ClientOffer | null;
  offerToDelete: ClientOffer | null;
  offerToRevert: ClientOffer | null;
  revertReason: string;
  isModalOpen: boolean;
  isDeleteConfirmOpen: boolean;
  isRevertConfirmOpen: boolean;
  isSubmitting: boolean;
  isDeleting: boolean;
  isReverting: boolean;
}

const INITIAL_CLIENT_OFFERS_VIEW_STATE: ClientOffersViewState = {
  editingOffer: null,
  offerToDelete: null,
  offerToRevert: null,
  revertReason: '',
  isModalOpen: false,
  isDeleteConfirmOpen: false,
  isRevertConfirmOpen: false,
  isSubmitting: false,
  isDeleting: false,
  isReverting: false,
};

type ClientOffersViewAction =
  | { type: 'openEditModal'; offer: ClientOffer }
  | { type: 'openAddModal' }
  | { type: 'setEditingOffer'; offer: ClientOffer | null }
  | { type: 'closeModal' }
  | { type: 'openRevertConfirm'; offer: ClientOffer }
  | { type: 'closeRevertConfirm' }
  | { type: 'revertSuccess' }
  | { type: 'setRevertReason'; value: string }
  | { type: 'setIsReverting'; value: boolean }
  | { type: 'promptDelete'; offer: ClientOffer }
  | { type: 'closeDeleteConfirm' }
  | { type: 'deleteSuccess' }
  | { type: 'setIsDeleting'; value: boolean }
  | { type: 'setIsSubmitting'; value: boolean };

const clientOffersViewReducer = (
  state: ClientOffersViewState,
  action: ClientOffersViewAction,
): ClientOffersViewState => {
  switch (action.type) {
    case 'openEditModal':
      return { ...state, editingOffer: action.offer, isModalOpen: true };
    case 'openAddModal':
      return { ...state, editingOffer: null, isModalOpen: true };
    case 'setEditingOffer':
      return { ...state, editingOffer: action.offer };
    case 'closeModal':
      return { ...state, isModalOpen: false, isSubmitting: false };
    case 'openRevertConfirm':
      return {
        ...state,
        offerToRevert: action.offer,
        revertReason: '',
        isRevertConfirmOpen: true,
      };
    case 'closeRevertConfirm':
      return {
        ...state,
        isRevertConfirmOpen: false,
        offerToRevert: null,
        revertReason: '',
      };
    case 'revertSuccess':
      return {
        ...state,
        isRevertConfirmOpen: false,
        offerToRevert: null,
        revertReason: '',
      };
    case 'setRevertReason':
      return { ...state, revertReason: action.value };
    case 'setIsReverting':
      return { ...state, isReverting: action.value };
    case 'promptDelete':
      return { ...state, offerToDelete: action.offer, isDeleteConfirmOpen: true };
    case 'closeDeleteConfirm':
      return { ...state, isDeleteConfirmOpen: false };
    case 'deleteSuccess':
      return { ...state, isDeleteConfirmOpen: false, offerToDelete: null };
    case 'setIsDeleting':
      return { ...state, isDeleting: action.value };
    case 'setIsSubmitting':
      return { ...state, isSubmitting: action.value };
    default:
      return state;
  }
};

// One label shape for a supplier-quote line item, shared by the picker options and the
// display-value lookup so the two can never drift.
const supplierQuoteItemLabel = (quote: SupplierQuote, item: SupplierQuote['items'][number]) =>
  `[${formatDocumentCode(quote.id, quote.revisionCode)}] ${quote.supplierName} · ${item.productName} (${formatDecimal(item.unitPrice)})`;

const useClientOffersController = ({
  offers,
  quotes = [],
  clients,
  products,
  supplierQuotes,
  offerIdsWithOrders,
  onAddOffer,
  onUpdateOffer,
  onRevertOfferToDraft,
  onDeleteOffer,
  onOfferRestored,
  onCreateClientsOrder,
  onViewOrder,
  onViewQuote,
  canRevertTerminalStatus = false,
  canEditRevisionTitles = false,
  currency,
  canViewSupplierQuotes = true,
  canViewInternalListing = true,
  quoteFilterId,
  offerFilterId,
}: ClientOffersViewProps) => {
  const submitOrder = useMemo(customerActions, []);
  const { t, i18n } = useTranslation(['sales', 'crm', 'common', 'form']);
  const paymentTermsOptions = useMemo(() => getPaymentTermsOptions(t), [t]);
  const STATUS_OPTIONS = useMemo(
    () => [
      { id: 'draft', name: t('sales:clientOffers.statusDraft', { defaultValue: 'Draft' }) },
      { id: 'sent', name: t('sales:clientOffers.statusSent', { defaultValue: 'Sent' }) },
      {
        id: 'accepted',
        name: t('sales:clientOffers.statusAccepted', { defaultValue: 'Accepted' }),
      },
      { id: 'denied', name: t('sales:clientOffers.statusDenied', { defaultValue: 'Denied' }) },
    ],
    [t],
  );
  const activeClients = useMemo(() => clients.filter((client) => !client.isDisabled), [clients]);
  const clientOptions = useMemo(
    () => activeClients.map((client) => ({ id: client.id, name: client.name })),
    [activeClients],
  );
  const activeProducts = useMemo(
    () => products.filter((product) => !product.isDisabled),
    [products],
  );
  const productOptions = useMemo(
    () => activeProducts.map((product) => ({ id: product.id, name: product.name })),
    [activeProducts],
  );
  const today = getLocalDateString();

  // Lines source from DRAFT supplier quotes (#779 derived model): a supplier quote starts as
  // draft and progresses only with the client document that uses it. Order-locked quotes are
  // final procurement — sourcing them would mint a line whose sync the server refuses. The date
  // check is a stale-cache belt — expired never reads as draft.
  const sourceableSupplierQuotes = useMemo(
    () =>
      supplierQuotes.filter(
        (q) =>
          q.status === 'draft' &&
          !q.linkedOrderId &&
          !isDateOnlyBeforeToday(q.expirationDate, today),
      ),
    [supplierQuotes, today],
  );

  const supplierQuoteItemOptions = useMemo(() => {
    const options: Array<{ id: string; name: string }> = [];
    for (const quote of sourceableSupplierQuotes) {
      for (const item of quote.items) {
        options.push({ id: item.id, name: supplierQuoteItemLabel(quote, item) });
      }
    }
    return options;
  }, [sourceableSupplierQuotes]);

  const supplierQuoteSelectOptions = useMemo(
    () => [
      { id: 'none' as const, name: t('sales:clientQuotes.noSupplierQuote') },
      ...supplierQuoteItemOptions.map((o) => ({ id: o.id, name: o.name })),
    ],
    [supplierQuoteItemOptions, t],
  );

  // item-id → its CURRENT supplier quote + item, across ALL supplier quotes (not just the
  // selectable ones), for the bidirectional-sync affordances (#779): lock detection
  // (order-locked/frozen sourced fields) and stale-data detection (the per-line
  // "data drifted — sync?" refresh button). Quick-view ids and display labels derive from it,
  // so an existing line referencing a no-longer-selectable but extant quote still resolves.
  const supplierQuoteItemIndex = useMemo(
    () => buildSupplierQuoteItemIndex(supplierQuotes),
    [supplierQuotes],
  );

  const getSupplierQuoteItemDisplayValue = (itemId?: string | null) => {
    const ref = itemId ? supplierQuoteItemIndex.get(itemId) : undefined;
    return ref
      ? supplierQuoteItemLabel(ref.quote, ref.item)
      : t('sales:clientQuotes.noSupplierQuote');
  };

  // Pulls the linked supplier item's current quantity/cost back into the line. The customer sale
  // price stays unchanged and MOL is derived again from that price and the refreshed cost (#779).
  const refreshLineFromSupplier = (index: number, source: SupplierQuote['items'][number]) => {
    if (isReadOnly) return;
    setFormData((prev) => {
      const items = [...(prev.items || [])];
      const cur = items[index];
      if (!cur) return prev;
      items[index] = { ...cur, ...refreshedSupplierLineFields(cur, source) };
      return { ...prev, items };
    });
  };

  const activeProductIds = useMemo(
    () => new Set(activeProducts.map((p) => p.id)),
    [activeProducts],
  );

  const isLinkedProductMissing = (item: ClientOfferItem) =>
    Boolean(item.supplierQuoteItemId && (!item.productId || !activeProductIds.has(item.productId)));

  // Deep-link target id sets, built from ALL records (not just the active/accepted
  // options) so a quick-view shortcut on a line that references a now-archived
  // supplier quote / product still lands on the referenced record instead of the
  // full listing.
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const allSupplierQuoteIds = useMemo(
    () => new Set(supplierQuotes.map((q) => q.id)),
    [supplierQuotes],
  );
  // O(1) item-id → parent-quote-id projection for the shared quick-view helpers.
  const quoteIdBySupplierQuoteItemId = useMemo(
    () => new Map(Array.from(supplierQuoteItemIndex, ([id, ref]) => [id, ref.quote.id] as const)),
    [supplierQuoteItemIndex],
  );

  const updateProductSelection = (index: number, productId: string) => {
    // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- Product selection handler calls a domain helper, not a functional state updater.
    updateItem(index, 'productId', productId);
  };

  const handleUnitTypeChange = (index: number, newType: SupplierUnitType) => {
    if (!isReadOnly) setFormData(makeUnitTypeUpdater<Partial<ClientOffer>>(index, newType));
  };

  const [state, dispatch] = useReducer(clientOffersViewReducer, INITIAL_CLIENT_OFFERS_VIEW_STATE);
  const {
    editingOffer,
    offerToDelete,
    offerToRevert,
    revertReason,
    isModalOpen,
    isDeleteConfirmOpen,
    isRevertConfirmOpen,
    isSubmitting,
    isDeleting,
    isReverting,
  } = state;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const session = useRef(0);
  const [draft, setFormData] = useState<Partial<ClientOffer>>(() => getDefaultFormData());
  const [submitEdit] = useState(customerActions<ClientOffer>);
  const saveEdit = (owner: object, id: string, updates: Partial<ClientOffer>) =>
    submitEdit(owner, JSON.stringify(['update', id, updates]), undefined, (intent) =>
      onUpdateOffer(id, updates, intent),
    );
  const latest = useLatestRef(draft);
  const [previewVersion, setPreviewVersion] = useState<OfferVersion | null>(null);
  const formData = useMemo(
    () =>
      previewVersion
        ? offerToFormData({
            ...previewVersion.snapshot.offer,
            id: editingOffer?.id ?? previewVersion.snapshot.offer.id,
            items: previewVersion.snapshot.items.map(normalizeClientOfferItem),
          })
        : draft,
    [draft, editingOffer, previewVersion],
  );
  const isSourcedCreate = !editingOffer && Boolean(formData.linkedQuoteId);
  const { preview: clientOfferCodePreview } = useDocumentCodePreview('client_offer', {
    enabled: isModalOpen && !editingOffer && !isSourcedCreate,
  });
  const [productRowToDelete, setProductRowToDelete] = useState<number | null>(null);

  const closeModal = useCallback(() => {
    session.current++;
    dispatch({ type: 'closeModal' });
    setProductRowToDelete(null);
  }, []);

  // Derived #779 status: the server-computed effectiveStatus is OR-combined with the local date
  // derivation, so a row that crosses its expiration while the list sits unrefreshed (midnight
  // rollover) still locks, and a server-flagged row stays locked under clock skew. Terminal
  // accepted/denied never expire — the shared model returns them unchanged for any date.
  const isOfferExpired = useCallback(
    (offer: ClientOffer) =>
      offer.effectiveStatus === 'expired' ||
      effectiveQuoteStatus(offer.status, isDateOnlyBeforeToday(offer.expirationDate, today)) ===
        'expired',
    [today],
  );

  // Single derived-status policy for the Status column: the badge, the filter options, and
  // sorting all use this value, so an expired offer surfaces as a filterable "Expired" entry
  // instead of hiding under its stored Draft/Sent (#779).
  const effectiveRowStatus = useCallback(
    (offer: ClientOffer) => (isOfferExpired(offer) ? 'expired' : offer.status),
    [isOfferExpired],
  );

  const isEditingExpired = Boolean(editingOffer && isOfferExpired(editingOffer));
  // Expired offers are read-only EXCEPT their expiration date — extending it is the only exit
  // from `expired` (issue #779) — so an expired DRAFT offer locks too.
  const baseReadOnly = Boolean(
    editingOffer && (editingOffer.status !== 'draft' || isEditingExpired),
  );
  const isReadOnly = baseReadOnly || previewVersion !== null;
  const isClientLocked = Boolean(editingOffer?.linkedQuoteId);
  // Expired offers only (quote-style): the expiration DateField stays enabled while the rest of
  // the form is read-only, because extending the date is the one exit from `expired` (#779).
  // Valid sent offers stay fully read-only in the form — exposing the date there invited no-op
  // submits that wrote needless version snapshots and audit rows.
  const expirationEditableWhileReadOnly = isEditingExpired && previewVersion === null;

  const readOnlyReason = isEditingExpired
    ? t('sales:clientOffers.readOnlyExpired', {
        defaultValue:
          'Read-only: the offer has expired — extend the expiration date to revalidate it',
      })
    : t('sales:clientOffers.readOnlyStatus', {
        defaultValue: 'Read-only due to non-draft status',
      });
  const clientLockedReason = t('sales:clientOffers.clientLockedByQuote', {
    defaultValue: 'Locked due to linked quote',
  });
  const supplierLockedReason = t('sales:fieldInfo.fieldLockedBySupplierQuote', {
    defaultValue: 'Locked due to linked supplier quote',
  });
  const statusEditable = t('sales:fieldInfo.statusEditable', { defaultValue: 'Editable' });
  const statusLabel = t('sales:fieldInfo.statusLabel', { defaultValue: 'Status:' });

  const clientStatus = isReadOnly
    ? readOnlyReason
    : isClientLocked
      ? clientLockedReason
      : statusEditable;
  const readOnlyStatus = isReadOnly ? readOnlyReason : statusEditable;

  const tableInitialFilterState = useMemo(() => {
    const filters: Record<string, string[]> = {};
    if (offerFilterId) {
      const offer = offers.find((candidate) => candidate.id === offerFilterId);
      filters.id = [formatDocumentCode(offerFilterId, offer?.revisionCode)];
    }
    if (quoteFilterId) {
      filters.linkedQuoteId = [quoteFilterId];
    }
    return Object.keys(filters).length > 0 ? filters : undefined;
  }, [offerFilterId, offers, quoteFilterId]);

  const openEditModal = useCallback((offer: ClientOffer) => {
    dispatch({ type: 'openEditModal', offer });
    setFormData(offerToFormData(offer));
    setErrors({});
    setPreviewVersion(null);
  }, []);

  const handleVersionPreview = setPreviewVersion;
  const handleClearPreview = useCallback(() => setPreviewVersion(null), []);

  const handleVersionRestored = useCallback(
    (updated: ClientOffer) => {
      session.current++;
      dispatch({ type: 'setIsSubmitting', value: false });
      dispatch({ type: 'setEditingOffer', offer: updated });
      setFormData(offerToFormData(updated));
      setErrors({});
      setPreviewVersion(null);
      onOfferRestored?.(updated);
    },
    [onOfferRestored],
  );

  const getStatusLabel = useCallback(
    (status: string) => {
      if (status === 'expired') {
        return t('sales:clientOffers.statusExpired', { defaultValue: 'Expired' });
      }
      const option = STATUS_OPTIONS.find((o) => o.id === status);
      return option ? option.name : status;
    },
    [STATUS_OPTIONS, t],
  );

  const getPaymentTermsLabel = useCallback(
    (paymentTerms: string | null | undefined) => {
      const option = paymentTermsOptions.find((entry) => entry.id === paymentTerms);
      return option ? option.name : paymentTerms || '-';
    },
    [paymentTermsOptions],
  );

  const applyOfferDraftLocally = useCallback((offer: ClientOffer) => {
    const next = { ...offer, status: 'draft' as const };
    dispatch({ type: 'setEditingOffer', offer: next });
    setFormData(offerToFormData(next));
  }, []);

  const handleStatusUpdate = async (offer: ClientOffer, updates: Partial<ClientOffer>) => {
    const started = session.current;
    const { id, updatedAt } = offer;
    try {
      const updated = await saveEdit(offer, id, { ...updates, updatedAt });
      if (
        isModalOpen &&
        started === session.current &&
        editingOffer?.id === id &&
        updates.status === 'draft'
      ) {
        applyOfferDraftLocally(updated || editingOffer);
      }
    } catch (err) {
      toastError((err as Error).message || t('sales:clientOffers.failedToUpdateStatus'));
    }
  };

  const openRevertConfirm = (offer: ClientOffer) => {
    dispatch({ type: 'openRevertConfirm', offer });
  };

  const closeRevertConfirm = () => {
    if (isReverting) return;
    dispatch({ type: 'closeRevertConfirm' });
  };

  const handleRevertToDraft = async () => {
    if (!offerToRevert || !onRevertOfferToDraft || isReverting) return;
    const started = session.current;
    dispatch({ type: 'setIsReverting', value: true });
    try {
      const reason = revertReason.trim();
      const updated = await submitEdit(
        offerToRevert,
        JSON.stringify(['revert', reason]),
        String(offerToRevert.updatedAt),
        (intent) => onRevertOfferToDraft(offerToRevert.id, reason || undefined, intent),
      );
      if (isModalOpen && started === session.current && editingOffer?.id === offerToRevert.id) {
        applyOfferDraftLocally(updated || offerToRevert);
      }
      dispatch({ type: 'revertSuccess' });
    } catch (err) {
      toastError((err as Error).message || t('sales:clientOffers.failedToUpdateStatus'));
    } finally {
      dispatch({ type: 'setIsReverting', value: false });
    }
  };

  // Compute each row's pricing once per offers change, so the column accessors and cells below
  // read from this map instead of recomputing calculatePricingTotals (an O(line-items) pass)
  // twice per column for every visible row.
  const offerPricingMap = useMemo(() => {
    const map = new Map<string, PricingTotals>();
    for (const offer of offers) {
      map.set(offer.id, calculatePricingTotals(offer.items, offer.discount, offer.discountType));
    }
    return map;
  }, [offers]);

  const mayAccept = useAction('sales.client_offers.accept');
  const mayDeny = useAction('sales.client_offers.deny');
  const mayHistory = useAction('sales.client_offers.history');
  const mayRestore = useAction('sales.client_offers.restore');
  const mayTransition = useAction('sales.client_offers.transition');
  const columns: Column<ClientOffer>[] = [
    {
      header: t('sales:clientOffers.clientColumn', { defaultValue: 'Client' }),
      accessorKey: 'clientName',
      cell: ({ row }) => {
        return <div className="font-bold text-zinc-800">{row.clientName}</div>;
      },
    },
    {
      header: t('sales:clientOffers.offerColumn', { defaultValue: 'Offer' }),
      id: 'id',
      filterParents: ['clientName'],
      accessorFn: (row) => formatDocumentCode(row.id, row.revisionCode),
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      cell: ({ row }) => (
        <span className="font-bold text-zinc-700">
          {formatDocumentCode(row.id, row.revisionCode)}
        </span>
      ),
    },
    {
      header: t('sales:clientOffers.description', { defaultValue: 'Description' }),
      accessorKey: 'description',
      headerClassName: 'min-w-[12rem]',
      cell: ({ row }) => (
        <span className="text-sm text-foreground">{row.description?.trim() || '-'}</span>
      ),
    },
    {
      header: t('sales:clientOffers.deliveryDateColumn', { defaultValue: 'Delivery date' }),
      id: 'deliveryDate',
      accessorFn: (row) => row.deliveryDate ?? '',
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      cell: ({ row }) => {
        if (!row.deliveryDate) return <span className="text-xs text-zinc-400">-</span>;
        return (
          <span className="text-xs text-slate-500 whitespace-nowrap">
            {formatDateOnlyForLocale(row.deliveryDate, i18n.language)}
          </span>
        );
      },
      filterFormat: (value) => {
        if (typeof value !== 'string' || !value) return '-';
        return formatDateOnlyForLocale(value, i18n.language);
      },
    },
    {
      header: t('sales:clientOffers.subtotal', { defaultValue: 'Subtotal' }),
      id: 'subtotal',
      accessorFn: (row) => offerPricingMap.get(row.id)?.grossSubtotal ?? 0,
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { grossSubtotal } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return (
          <span className="text-sm font-semibold text-zinc-700 whitespace-nowrap">
            {formatDecimal(grossSubtotal)} {currency}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.discountPercentColumn', { defaultValue: 'Discount %' }),
      id: 'globalDiscount',
      accessorFn: (row) => {
        const { subtotal, discountAmount } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return getDiscountPercentageValue(row.discount, row.discountType, subtotal, discountAmount);
      },
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { subtotal, discountAmount } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return (
          <span className="text-sm font-semibold text-zinc-600 whitespace-nowrap">
            {getDiscountPercentageLabelValue(
              row.discount,
              row.discountType,
              subtotal,
              discountAmount,
            )}
          </span>
        );
      },
    },
    {
      header: t('common:labels.totalDiscount'),
      // Keep the historical id so saved table views retain their column order and width.
      id: 'discountAmount',
      accessorFn: (row) => offerPricingMap.get(row.id)?.totalDiscountAmount ?? 0,
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { totalDiscountAmount } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        if (totalDiscountAmount <= 0) {
          return <span className="text-sm font-semibold text-zinc-400">-</span>;
        }
        return (
          <span className="text-sm font-semibold text-amber-600 whitespace-nowrap">
            -{formatDecimal(totalDiscountAmount)} {currency}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.discountedTotalColumn', { defaultValue: 'Discounted total' }),
      id: 'total',
      accessorFn: (row) => offerPricingMap.get(row.id)?.total ?? 0,
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[8rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { total } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return (
          <span className="text-sm font-bold text-zinc-700 whitespace-nowrap">
            {formatDecimal(total)} {currency}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.margin', { defaultValue: 'Margin' }),
      id: 'margin',
      accessorFn: (row) => offerPricingMap.get(row.id)?.margin ?? 0,
      className: 'whitespace-nowrap text-emerald-600',
      headerClassName: 'min-w-[8rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { margin } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return (
          <span className="text-sm font-bold text-emerald-600 whitespace-nowrap">
            {formatDecimal(margin)} {currency}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.molColumn', { defaultValue: 'MOL' }),
      id: 'mol',
      accessorFn: (row) => offerPricingMap.get(row.id)?.marginPercentage ?? 0,
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[6rem]',
      disableFiltering: true,
      cell: ({ row }) => {
        const { marginPercentage } = offerPricingMap.get(row.id) ?? EMPTY_PRICING_TOTALS;
        return (
          <span className="text-sm font-semibold text-emerald-700 whitespace-nowrap">
            {formatMolPercentage(marginPercentage)}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.paymentTermsColumn', { defaultValue: 'Payment terms' }),
      id: 'paymentTerms',
      accessorFn: (row) => getPaymentTermsLabel(row.paymentTerms),
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[11rem]',
      cell: ({ row }) => {
        return (
          <span className="text-sm font-medium text-zinc-700 whitespace-nowrap">
            {getPaymentTermsLabel(row.paymentTerms)}
          </span>
        );
      },
    },
    {
      header: t('sales:clientOffers.statusColumn', { defaultValue: 'Status' }),
      accessorKey: 'status',
      // Filter/sort on the DERIVED status (#779): expired offers get their own filter option.
      accessorFn: effectiveRowStatus,
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[9rem]',
      cell: ({ row }) => {
        const badgeStatus = effectiveRowStatus(row) as StatusType;
        return <StatusBadge type={badgeStatus} label={getStatusLabel(badgeStatus)} />;
      },
      filterFormat: (value) => getStatusLabel(String(value ?? '')),
    },
    {
      header: 'linkedQuoteId',
      accessorKey: 'linkedQuoteId',
      filterParents: ['clientName'],
      hidden: true,
    },
    optionalTextColumn<ClientOffer>(t('common:labels.notes'), 'notes'),
    {
      header: t('sales:clientOffers.expirationDate'),
      accessorKey: 'expirationDate',
      defaultHidden: true,
      disableFiltering: true,
      className: 'whitespace-nowrap',
      filterFormat: (value) => formatDateOnlyForLocale(String(value), i18n.language),
      cell: ({ row }) =>
        row.expirationDate ? formatDateOnlyForLocale(row.expirationDate, i18n.language) : '—',
    },
    {
      header: t('sales:clientOffers.actionsColumn', { defaultValue: 'Actions' }),
      id: 'actions',
      align: 'right',
      className: 'whitespace-nowrap',
      headerClassName: 'min-w-[9rem]',
      disableSorting: true,
      disableFiltering: true,
      cell: ({ row }) => {
        const { linkedOrderId } = row;
        const hasOrder = row.hasLinkedOrder ?? offerIdsWithOrders.has(row.id);
        // Scaduto freezes status transitions — the only exit is extending the expiration date
        // from the edit modal (issue #779); the server enforces the same rule with a 409.
        const expired = isOfferExpired(row);
        const expiredTitle = t('sales:clientOffers.expiredActionsDisabled', {
          defaultValue: 'Expired offers cannot change status; extend the expiration date.',
        });
        const deleteTitle = expired
          ? t('sales:clientOffers.expiredCannotDelete', {
              defaultValue: 'Expired offers cannot be deleted',
            })
          : t('common:buttons.delete');
        const canRevertRowToDraft =
          canRevertTerminalStatus &&
          Boolean(onRevertOfferToDraft) &&
          !hasOrder &&
          (row.status === 'accepted' || row.status === 'denied');

        return (
          <div className="flex justify-end gap-2">
            {row.linkedQuoteId && onViewQuote && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onViewQuote(row.linkedQuoteId);
                      }}
                      aria-label={t('sales:clientOffers.viewQuote', { defaultValue: 'View quote' })}
                      className="p-2 rounded-lg transition-colors text-zinc-400 hover:text-praetor hover:bg-zinc-100"
                    >
                      <i className="fa-solid fa-link"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {t('sales:clientOffers.viewQuote', { defaultValue: 'View quote' })}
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
                    aria-label={t('common:buttons.edit')}
                    className="p-2 rounded-lg transition-colors text-zinc-400 hover:text-praetor hover:bg-zinc-100"
                  >
                    <i className="fa-solid fa-pen-to-square"></i>
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{t('common:buttons.edit')}</TooltipContent>
            </Tooltip>
            {row.status === 'draft' && mayTransition && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (expired) return;
                        handleStatusUpdate(row, { status: 'sent' });
                      }}
                      disabled={expired}
                      aria-label={t('sales:clientOffers.markSent', {
                        defaultValue: 'Mark as sent',
                      })}
                      className={`p-2 rounded-lg transition-colors text-blue-700 ${expired ? 'cursor-not-allowed opacity-50' : 'hover:text-blue-600 hover:bg-blue-50'}`}
                    >
                      <i className="fa-solid fa-paper-plane"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {expired
                    ? expiredTitle
                    : t('sales:clientOffers.markSent', { defaultValue: 'Mark as sent' })}
                </TooltipContent>
              </Tooltip>
            )}
            {row.status === 'sent' && (
              <>
                {mayAccept && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (expired) return;
                            handleStatusUpdate(row, { status: 'accepted' });
                          }}
                          disabled={expired}
                          aria-label={t('sales:clientOffers.markAccepted', {
                            defaultValue: 'Mark as accepted',
                          })}
                          className={`p-2 rounded-lg transition-colors text-emerald-700 ${expired ? 'cursor-not-allowed opacity-50' : 'hover:text-emerald-600 hover:bg-emerald-50'}`}
                        >
                          <i className="fa-solid fa-check"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {expired
                        ? expiredTitle
                        : t('sales:clientOffers.markAccepted', {
                            defaultValue: 'Mark as accepted',
                          })}
                    </TooltipContent>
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
                            if (expired) return;
                            handleStatusUpdate(row, { status: 'denied' });
                          }}
                          disabled={expired}
                          aria-label={t('sales:clientOffers.markDenied', {
                            defaultValue: 'Mark as denied',
                          })}
                          className={`p-2 rounded-lg transition-colors text-red-600 ${expired ? 'cursor-not-allowed opacity-50' : 'hover:text-red-600 hover:bg-red-50'}`}
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {expired
                        ? expiredTitle
                        : t('sales:clientOffers.markDenied', { defaultValue: 'Mark as denied' })}
                    </TooltipContent>
                  </Tooltip>
                )}
                {mayTransition && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('sales:clientOffers.revertToDraft', {
                            defaultValue: 'Revert to Draft',
                          })}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (expired) return;
                            handleStatusUpdate(row, { status: 'draft' });
                          }}
                          disabled={expired}
                          className={`text-emerald-700 hover:text-emerald-700 hover:bg-emerald-50 ${expired ? 'cursor-not-allowed opacity-50' : ''}`}
                        >
                          <RotateCcw className="size-4" aria-hidden="true" />
                          <span className="sr-only">
                            {t('sales:clientOffers.revertToDraft', {
                              defaultValue: 'Revert to Draft',
                            })}
                          </span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {expired
                        ? expiredTitle
                        : t('sales:clientOffers.revertToDraftTooltip', {
                            defaultValue:
                              'The offer will return to Draft. This action is available only when there are no linked sale orders.',
                          })}
                    </TooltipContent>
                  </Tooltip>
                )}
              </>
            )}
            {linkedOrderId && onViewOrder && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('accounting:clientsOrders.viewOrder')}
                onClick={() => onViewOrder(linkedOrderId)}
              >
                <i className="fa-solid fa-link" />
              </Button>
            )}
            {row.status === 'accepted' && !hasOrder && onCreateClientsOrder && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void submitOrder(row, 'order', undefined, (intent) =>
                          onCreateClientsOrder(row, intent),
                        ).catch((error) => toastError(error.message));
                      }}
                      aria-label={t('sales:clientOffers.createOrder', {
                        defaultValue: 'Create sale order',
                      })}
                      className="p-2 rounded-lg transition-colors text-zinc-400 hover:text-praetor hover:bg-zinc-100"
                    >
                      <i className="fa-solid fa-cart-plus"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {t('sales:clientOffers.createOrder', { defaultValue: 'Create sale order' })}
                </TooltipContent>
              </Tooltip>
            )}
            {canRevertRowToDraft && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('sales:clientOffers.revertToDraft', {
                        defaultValue: 'Revert to Draft',
                      })}
                      data-testid={`client-offer-revert-${row.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openRevertConfirm(row);
                      }}
                      className="text-amber-700 hover:text-amber-700 hover:bg-amber-50"
                    >
                      <RotateCcw className="size-4" aria-hidden="true" />
                      <span className="sr-only">
                        {t('sales:clientOffers.revertToDraft', {
                          defaultValue: 'Revert to Draft',
                        })}
                      </span>
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  {t('sales:clientOffers.revertToDraftTooltip', {
                    defaultValue:
                      'The offer will return to Draft. This action is available only when there are no linked sale orders.',
                  })}
                </TooltipContent>
              </Tooltip>
            )}
            {row.status === 'draft' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (expired) return;
                        dispatch({ type: 'promptDelete', offer: row });
                      }}
                      disabled={expired}
                      aria-label={deleteTitle}
                      className={`p-2 text-red-600 rounded-lg transition-colors ${expired ? 'cursor-not-allowed opacity-50' : 'hover:text-red-600 hover:bg-red-50'}`}
                    >
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{deleteTitle}</TooltipContent>
              </Tooltip>
            )}
          </div>
        );
      },
    },
  ];

  const openAddModal = () => {
    dispatch({ type: 'openAddModal' });
    setFormData(getDefaultFormData());
    setErrors({});
    setPreviewVersion(null);
  };

  const handleClientChange = (clientId: string) => {
    const client = clients.find((item) => item.id === clientId);
    setFormData((prev) => ({
      ...prev,
      clientId,
      clientName: client?.name || '',
    }));
  };

  const addItem = () => {
    if (isReadOnly) return;
    const nextItem: ClientOfferItem = {
      id: createTemporaryLineItemId(),
      offerId: editingOffer?.id || '',
      productId: '',
      productName: '',
      quantity: Number.NaN,
      durationUnit: 'months',
      unitType: 'hours',
      unitPrice: Number.NaN,
      productMolPercentage: null,
      pricingSemanticsVersion:
        editingOffer || formData.linkedQuoteId
          ? getDocumentPricingSemanticsVersion(formData.items)
          : undefined,
      supplierQuoteId: null,
      supplierQuoteItemId: null,
      supplierQuoteSupplierName: null,
      supplierQuoteUnitPrice: null,
      note: '',
    };
    setFormData((prev) => ({
      ...prev,
      items: [...(prev.items || []), nextItem],
    }));
  };

  const removeItem = (index: number) => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      items: (prev.items || []).filter((_, itemIndex) => itemIndex !== index),
    }));
  };

  const updateItem = (
    index: number,
    field: keyof ClientOfferItem,
    value: string | number | undefined,
  ) => {
    if (isReadOnly) return;
    setFormData((prev) => {
      const items = [...(prev.items || [])];
      const current = { ...items[index], [field]: value };

      if (field === 'productId') {
        const product = products.find((item) => item.id === value);
        if (product) {
          current.productName = product.name;
          Object.assign(current, catalogProductPricing(product, current));
          current.supplierQuoteId = null;
          current.supplierQuoteItemId = null;
          current.supplierQuoteSupplierName = null;
          current.supplierQuoteUnitPrice = null;
          current.supplierQuoteBaseQuantity = null;
          current.supplierQuoteBaseUnitPrice = null;
        }
      }

      if (field === 'supplierQuoteItemId') {
        if (!value) {
          current.supplierQuoteId = null;
          current.supplierQuoteItemId = null;
          current.supplierQuoteSupplierName = null;
          current.supplierQuoteUnitPrice = null;
          current.supplierQuoteBaseQuantity = null;
          current.supplierQuoteBaseUnitPrice = null;

          const product = products.find((p) => p.id === current.productId);
          if (product) {
            Object.assign(current, catalogProductPricing(product, current));
          }
          items[index] = current;
          return { ...prev, items };
        }

        const selectedQuote = sourceableSupplierQuotes.find((quote) =>
          quote.items.some((item) => item.id === value),
        );
        const selectedQuoteItem = selectedQuote?.items.find((item) => item.id === value);

        if (selectedQuote && selectedQuoteItem) {
          const product = selectedQuoteItem.productId
            ? products.find((p) => p.id === selectedQuoteItem.productId)
            : undefined;

          const netCost = selectedQuoteItem.unitPrice;

          current.productId = selectedQuoteItem.productId || '';
          current.productName = product?.name || selectedQuoteItem.productName;
          current.supplierQuoteId = selectedQuote.id;
          current.supplierQuoteItemId = selectedQuoteItem.id;
          current.supplierQuoteSupplierName = selectedQuote.supplierName;
          current.productCostUnit = null;
          current.saleBasis = undefined;
          current.unitCostOverride = null;
          current.unitType = selectedQuoteItem.unitType || 'hours';
          if (product) {
            current.productCost = Number(product.costo);
            current.productMolPercentage = product.molPercentage;
          } else {
            current.productCost = netCost;
            current.productMolPercentage = null;
          }
          // Pull quantity, cost, sale price, and duration from the supplier item. The helper also
          // stamps the pick-time quantity/cost baseline used by the server's genuine-edit check.
          Object.assign(current, pickedSupplierLineFields(current, selectedQuoteItem));
        }
      }

      items[index] = current;
      return { ...prev, items };
    });
  };

  // Duration value entered in the item's chosen unit (issue #757). Stored canonically as whole
  // canonical months; pricing separately uses the numeric value shown in the selected unit.
  const handleDurationValueChange = (index: number, value: string) => {
    if (isReadOnly) return;
    const unit = normalizeDurationUnit(formData.items?.[index]?.durationUnit);
    // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- Duration handler calls a domain helper, not a functional state updater.
    updateItem(
      // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- The rule anchors this multi-line helper call on its first argument.
      index,
      'durationMonths',
      value === '' ? undefined : parseDurationValueToMonths(value, unit),
    );
  };

  // Switching months↔years keeps the displayed number and reinterprets it under the new unit
  // (e.g. "2" months → "2" years = 24 months), mirroring how the quantity unit selector behaves.
  const handleDurationUnitChange = (index: number, newUnit: DurationUnit) => {
    if (isReadOnly) return;
    setFormData((prev) => {
      const items = [...(prev.items || [])];
      const item = items[index];
      if (!item || normalizeDurationUnit(item.durationUnit) === newUnit) return prev;
      // 'N/A' marks the line as duration-less and applies neutral ×1 pricing. Months/years preserve
      // the displayed number under the new unit while updating its canonical stored months.
      const durationValue = getDurationInputValue(item);
      const durationMonths =
        newUnit === 'na' || durationValue === undefined
          ? undefined
          : durationValueToMonths(durationValue, newUnit);
      items[index] = {
        ...items[index],
        durationUnit: newUnit,
        durationMonths,
      };
      return { ...prev, items };
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    const started = session.current;
    // Read-only-except-date mode (sent/expired, issue #779): submitting extends ONLY the
    // expiration date. Revalidation needs a date from today onward — a cleared or still-past
    // date would leave the offer expired, so reject it loudly instead of silently "saving".
    if (expirationEditableWhileReadOnly && editingOffer) {
      if (!formData.expirationDate || isDateOnlyBeforeToday(formData.expirationDate, today)) {
        toastError(
          t('sales:clientOffers.expirationExtendInvalid', {
            defaultValue: 'Set an expiration date of today or later to revalidate the offer',
          }),
        );
        return;
      }
      dispatch({ type: 'setIsSubmitting', value: true });
      try {
        const saved = await saveEdit(formData, editingOffer.id, {
          updatedAt: editingOffer.updatedAt,
          expirationDate: formData.expirationDate,
        });
        if (session.current !== started) return;
        if (latest.current !== draft) {
          if (saved) dispatch({ type: 'setEditingOffer', offer: saved });
          return;
        }
      } catch (err) {
        toastError((err as Error).message || t('sales:clientOffers.failedToSave'));
        return;
      } finally {
        if (session.current === started) dispatch({ type: 'setIsSubmitting', value: false });
      }
      closeModal();
      return;
    }
    if (isReadOnly) return;

    const nextErrors: Record<string, string> = {};
    if (!formData.clientId) {
      nextErrors.clientId = t('sales:clientOffers.clientRequired');
    }
    if (editingOffer && !formData.id?.trim()) {
      nextErrors.id = t('sales:clientOffers.offerCodeRequired', {
        defaultValue: 'Offer code is required',
      });
    }
    if (!formData.items || formData.items.length === 0) {
      nextErrors.items = t('sales:clientOffers.itemsRequired');
    } else if (formData.items.some((item) => !isPositiveFiniteNumber(item.quantity))) {
      nextErrors.items = t('common:validation.positiveQuantityRequired');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: Partial<ClientOffer> = {
      ...formData,
      id: formData.id?.trim() || undefined,
      discount: Number(formData.discount ?? 0),
      items: (formData.items || []).map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice ?? 0),
        productCost: item.productCost === undefined ? undefined : Number(item.productCost),
        discount: item.discount === undefined ? undefined : Number(item.discount),
        ...normalizeDurationForSubmit(item),
      })),
    };

    dispatch({ type: 'setIsSubmitting', value: true });
    try {
      if (editingOffer) {
        const { status: _status, ...updates } = payload;
        const saved = await saveEdit(formData, editingOffer.id, {
          ...updates,
          updatedAt: editingOffer.updatedAt,
          ...packageRemovalPatch(editingOffer.items, updates.items ?? []),
        });
        if (session.current !== started) return;
        if (latest.current !== draft) {
          if (saved) {
            dispatch({ type: 'setEditingOffer', offer: saved });
            const rows = new Map(
              (formData.items ?? []).map((item, index) => [item.id, saved.items[index]?.id]),
            );
            setFormData((current) => ({
              ...current,
              id: current.id === draft.id ? saved.id : current.id,
              items: current.items?.map((item) => ({
                ...item,
                id: rows.get(item.id) ?? item.id,
                offerId: saved.id,
              })),
            }));
          }
          return;
        }
      } else if (onAddOffer) {
        await onAddOffer(payload);
      }
    } catch (err) {
      toastError(
        err instanceof Error && 'errorCode' in err && err.errorCode === 'stale_offer'
          ? t('sales:clientOffers.staleOffer')
          : (err as Error).message || t('sales:clientOffers.failedToSave'),
      );
      return;
    } finally {
      if (session.current === started) dispatch({ type: 'setIsSubmitting', value: false });
    }
    closeModal();
  };

  const formTotals = useMemo(() => {
    const discountValue = Number.isNaN(formData.discount ?? 0) ? 0 : (formData.discount ?? 0);
    return calculatePricingTotals(
      formData.items || [],
      discountValue,
      formData.discountType || 'percentage',
    );
  }, [formData.discount, formData.discountType, formData.items]);

  const [submitDeletion] = useState(customerActions);
  const handleDelete = async () => {
    if (!offerToDelete) return;
    if (isDeleting) return;
    dispatch({ type: 'setIsDeleting', value: true });
    try {
      await submitDeletion(offerToDelete, 'delete', String(offerToDelete.updatedAt), (intent) =>
        onDeleteOffer(offerToDelete.id, intent),
      );
      dispatch({ type: 'deleteSuccess' });
    } catch (err) {
      toastError((err as Error).message || t('sales:clientOffers.failedToDelete'));
    } finally {
      dispatch({ type: 'setIsDeleting', value: false });
    }
  };

  return {
    t,
    i18n,
    offers,
    quotes,
    onAddOffer,
    onViewQuote,
    currency,
    canViewSupplierQuotes,
    canViewInternalListing,
    canEditRevisionTitles,
    paymentTermsOptions,
    clientOptions,
    productOptions,
    supplierQuoteSelectOptions,
    supplierQuoteItemIndex,
    getSupplierQuoteItemDisplayValue,
    refreshLineFromSupplier,
    isLinkedProductMissing,
    productsById,
    allSupplierQuoteIds,
    quoteIdBySupplierQuoteItemId,
    updateProductSelection,
    handleUnitTypeChange,
    dispatch,
    editingOffer,
    offerToDelete,
    offerToRevert,
    revertReason,
    isModalOpen,
    isDeleteConfirmOpen,
    isRevertConfirmOpen,
    isSubmitting,
    isDeleting,
    isReverting,
    clientOfferCodePreview,
    isSourcedCreate,
    errors: previewVersion ? {} : errors,
    formData,
    setFormData,
    previewVersion,
    productRowToDelete,
    setProductRowToDelete,
    closeModal,
    isOfferExpired,
    baseReadOnly,
    isReadOnly,
    isClientLocked,
    expirationEditableWhileReadOnly,
    readOnlyReason,
    supplierLockedReason,
    statusEditable,
    clientStatus,
    readOnlyStatus,
    statusLabel,
    tableInitialFilterState,
    openEditModal,
    handleVersionPreview,
    handleClearPreview,
    handleVersionRestored,
    getStatusLabel,
    offerIdsWithOrders,
    canRevertTerminalStatus,
    onRevertOfferToDraft,
    handleStatusUpdate,
    openRevertConfirm,
    closeRevertConfirm,
    handleRevertToDraft,
    handleDelete,
    columns,
    mayHistory,
    mayRestore,
    openAddModal,
    handleClientChange,
    addItem,
    removeItem,
    updateItem,
    handleDurationValueChange,
    handleDurationUnitChange,
    handleSubmit,
    formTotals,
  };
};

type ClientOffersController = ReturnType<typeof useClientOffersController>;

const ClientOffersView: React.FC<ClientOffersViewProps> = (props) => {
  // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- Custom-hook invocation is misclassified as a state updater.
  const controller = useClientOffersController(props);
  return <ClientOffersLayout controller={controller} />;
};

const ClientOffersLayout: React.FC<{ controller: ClientOffersController }> = ({ controller }) => (
  <div className="space-y-6">
    <ClientOfferFormModal controller={controller} />
    <ClientOfferRevertModal controller={controller} />
    <ClientOfferDeleteDialogs controller={controller} />
    <ClientOffersHeader controller={controller} />
    <ClientOffersTable controller={controller} />
  </div>
);

const ClientOfferFormModal: React.FC<{ controller: ClientOffersController }> = ({ controller }) => {
  const {
    t,
    isModalOpen,
    closeModal,
    handleSubmit,
    editingOffer,
    previewVersion,
    handleVersionPreview,
    handleClearPreview,
    handleVersionRestored,
    baseReadOnly,
  } = controller;
  const { revisionId: selectedRevisionId, versionId: selectedVersionId } =
    getHistoryPreviewIds(previewVersion);
  const revisionRestoreDisabled = baseReadOnly;
  const {
    open: versionsDialogOpen,
    onOpenChange: handleVersionsDialogOpenChange,
    setOpen: setVersionsDialogOpen,
    bindPreview,
  } = useVersionHistoryDialogOpen(selectedVersionId, handleClearPreview);
  const dismissModal = useCallback(() => {
    setVersionsDialogOpen(false);
    closeModal();
  }, [closeModal, setVersionsDialogOpen]);

  return (
    <Modal isOpen={isModalOpen} onClose={dismissModal}>
      <ModalContent size="full" className="max-h-[90vh]">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <ClientOfferModalHeader controller={{ ...controller, closeModal: dismissModal }} />
          <ModalBody className="flex-1 space-y-5">
            {controller.mayHistory && editingOffer?.id ? (
              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(28rem,40rem)]">
                <div className="min-w-0 space-y-5">
                  <ClientOfferClientSection controller={controller} />
                </div>
                <OfferRevisionsPanel
                  expectedUpdatedAt={editingOffer.updatedAt}
                  className="min-w-0 lg:justify-self-stretch"
                  offerId={editingOffer.id}
                  selectedRevisionId={selectedRevisionId}
                  onPreview={(revision) =>
                    handleVersionPreview({
                      ...revision,
                      offerId: editingOffer.id,
                      reason: 'update',
                    })
                  }
                  onClearPreview={handleClearPreview}
                  onRestored={handleVersionRestored}
                  canEditTitle={controller.canEditRevisionTitles}
                  disabled={!controller.mayRestore || revisionRestoreDisabled}
                  secondaryAction={{
                    label: t('sales:clientOffers.revisionHistory.openVersionHistory', {
                      defaultValue: 'Open full history',
                    }),
                    onClick: () => setVersionsDialogOpen(true),
                  }}
                />
              </div>
            ) : (
              <ClientOfferClientSection controller={controller} />
            )}
            <ClientOfferItemsSection controller={controller} />
            <ClientOfferNotesSummarySection controller={controller} />
          </ModalBody>
          <ClientOfferModalFooter controller={controller} />
        </form>
      </ModalContent>
      {controller.mayHistory && editingOffer?.id ? (
        <VersionHistoryDialog
          open={versionsDialogOpen}
          onOpenChange={handleVersionsDialogOpenChange}
          title={t('sales:clientOffers.versionHistory.title', {
            defaultValue: 'Version History',
          })}
          description={t('sales:clientOffers.versionHistory.infoTooltip', {
            defaultValue: 'Automatic snapshots created when you save or restore the document.',
          })}
        >
          <OfferVersionsPanel
            updatedAt={editingOffer.updatedAt}
            layout="dialog"
            offerId={editingOffer.id}
            selectedVersionId={selectedVersionId}
            onPreview={bindPreview(handleVersionPreview)}
            onClearPreview={handleClearPreview}
            onRestored={handleVersionRestored}
            disabled={!controller.mayRestore || baseReadOnly}
          />
        </VersionHistoryDialog>
      ) : null}
    </Modal>
  );
};

function getOfferRestoreAction(controller: ClientOffersController) {
  const {
    t,
    editingOffer,
    baseReadOnly,
    isOfferExpired,
    offerIdsWithOrders,
    canRevertTerminalStatus,
    onRevertOfferToDraft,
    handleStatusUpdate,
    openRevertConfirm,
    previewVersion,
  } = controller;
  const showRestoreToDraft = Boolean(
    editingOffer && baseReadOnly && editingOffer.status !== 'draft' && previewVersion === null,
  );
  const revertLabel = t('sales:clientOffers.revertToDraft', {
    defaultValue: 'Revert to Draft',
  });
  let restoreDisabled = true;
  let restoreTooltip = t('sales:clientOffers.revertToDraftTooltip', {
    defaultValue:
      'The offer will return to Draft. This action is available only when there are no linked sale orders.',
  });
  let onRestoreClick: (() => void) | undefined;

  if (editingOffer && showRestoreToDraft) {
    const expired = isOfferExpired(editingOffer);
    const hasOrder = editingOffer.hasLinkedOrder ?? offerIdsWithOrders.has(editingOffer.id);

    if (editingOffer.status === 'sent') {
      if (expired) {
        restoreTooltip = t('sales:clientOffers.expiredActionsDisabled', {
          defaultValue: 'Expired offers cannot change status; extend the expiration date.',
        });
      } else {
        restoreDisabled = false;
        onRestoreClick = () => {
          void handleStatusUpdate(editingOffer, { status: 'draft' });
        };
      }
    } else if (editingOffer.status === 'accepted' || editingOffer.status === 'denied') {
      if (hasOrder) {
        restoreTooltip = t('sales:clientQuotes.cannotRevertLinkedSale', {
          defaultValue: 'Cannot revert: linked sale order exists',
        });
      } else if (!canRevertTerminalStatus || !onRevertOfferToDraft) {
        restoreTooltip = t('sales:clientOffers.revertRequiresElevatedRole', {
          defaultValue: 'Only Admin or Top Manager can restore terminal offers to draft',
        });
      } else {
        restoreDisabled = false;
        onRestoreClick = () => {
          openRevertConfirm(editingOffer);
        };
      }
    } else {
      restoreTooltip = t('sales:clientOffers.revertStatusNotCompatible', {
        defaultValue: 'This status cannot be restored to draft',
      });
    }
  }
  return { showRestoreToDraft, revertLabel, restoreDisabled, restoreTooltip, onRestoreClick };
}

const ClientOfferModalHeader: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, closeModal, editingOffer, isReadOnly, baseReadOnly, readOnlyReason, onViewQuote } =
    controller;
  const { showRestoreToDraft, revertLabel, restoreDisabled, restoreTooltip, onRestoreClick } =
    getOfferRestoreAction(controller);
  return (
    <ModalHeader>
      <div className="flex w-full items-start justify-between gap-4">
        <ModalTitle className="min-w-0 flex-1 flex-wrap items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
            <i
              className={`fa-solid ${editingOffer ? 'fa-pen-to-square' : 'fa-plus'}`}
              aria-hidden="true"
            ></i>
          </span>
          {isReadOnly
            ? t('sales:clientOffers.viewOffer', { defaultValue: 'View offer' })
            : editingOffer
              ? t('sales:clientOffers.editOffer', { defaultValue: 'Edit offer' })
              : t('sales:clientOffers.newOffer', { defaultValue: 'New offer' })}
          {baseReadOnly ? (
            <ModalReadOnlyStatusBanner>{readOnlyReason}</ModalReadOnlyStatusBanner>
          ) : null}
          {showRestoreToDraft ? (
            <ModalRestoreToDraftButton
              label={revertLabel}
              tooltip={restoreTooltip}
              disabled={restoreDisabled}
              testId="client-offer-modal-restore-draft"
              onClick={() => {
                onRestoreClick?.();
              }}
            />
          ) : null}
        </ModalTitle>
        <div className="flex shrink-0 items-center gap-2">
          {editingOffer?.linkedQuoteId && onViewQuote ? (
            <LinkedRecordHeaderButton
              label={t('sales:clientOffers.viewLinkedQuote', { defaultValue: 'View linked quote' })}
              onClick={() => onViewQuote(editingOffer.linkedQuoteId)}
            />
          ) : null}
          <ModalCloseButton onClick={closeModal} />
        </div>
      </div>
    </ModalHeader>
  );
};

const ClientOfferSectionHeading: React.FC<{
  label: React.ReactNode;
  description?: string;
  status?: string;
  statusLabel?: string;
}> = ({ label, description, status, statusLabel }) => (
  <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
    <span className="size-1.5 rounded-full bg-primary"></span>
    {label}
    {description && status && statusLabel && (
      <FieldTooltip description={description} status={status} statusLabel={statusLabel} />
    )}
  </h4>
);

const ClientOfferClientSection: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, clientStatus, statusLabel } = controller;

  return (
    <div className="space-y-2">
      <ClientOfferSectionHeading
        label={t('sales:clientOffers.clientInformation', { defaultValue: 'Client Information' })}
        description={t('sales:fieldInfo.clientInformation', {
          defaultValue: 'Client and document details',
        })}
        status={clientStatus}
        statusLabel={statusLabel}
      />
      <div className="grid grid-cols-2 gap-3">
        <ClientOfferClientField controller={controller} />
        <ClientOfferCodeField controller={controller} />
        <ClientOfferPaymentTermsField controller={controller} />
        <ClientOfferExpirationField controller={controller} />
      </div>
      <ClientOfferDescriptionField controller={controller} />
    </div>
  );
};

const ClientOfferClientField: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, errors, clientOptions, formData, handleClientChange, isReadOnly, isClientLocked } =
    controller;

  return (
    <Field data-invalid={Boolean(errors.clientId)}>
      <SelectControl
        id="client-offer-client"
        options={clientOptions}
        value={formData.clientId || ''}
        onChange={(value) => handleClientChange(value as string)}
        placeholder={t('sales:clientOffers.selectAClient', { defaultValue: 'Select a client' })}
        searchable={true}
        disabled={isReadOnly || isClientLocked}
        label={t('sales:clientOffers.client', { defaultValue: 'Client' })}
        required
        buttonClassName="h-9"
        className={errors.clientId ? 'border-red-300' : ''}
      />
      <FieldError className="text-xs">{errors.clientId}</FieldError>
    </Field>
  );
};

const ClientOfferCodeField: React.FC<{ controller: ClientOffersController }> = ({ controller }) => {
  const {
    t,
    errors,
    formData,
    setFormData,
    editingOffer,
    isReadOnly,
    clientOfferCodePreview,
    isSourcedCreate,
  } = controller;

  return (
    <Field data-invalid={Boolean(errors.id)}>
      <FieldLabel htmlFor="client-offer-code" required={Boolean(editingOffer)}>
        {t('sales:clientOffers.offerCode', { defaultValue: 'Offer code' })}
      </FieldLabel>
      <Input
        id="client-offer-code"
        type="text"
        value={formData.id || ''}
        disabled={isReadOnly}
        onChange={(event) => setFormData((prev) => ({ ...prev, id: event.target.value }))}
        placeholder={
          isSourcedCreate
            ? t('sales:clientOffers.inheritedCodePlaceholder', {
                defaultValue: 'Inherited from source quote',
              })
            : (clientOfferCodePreview ??
              t('sales:clientOffers.autoCodePlaceholder', { defaultValue: 'Auto-generated' }))
        }
        className={errors.id ? 'border-red-300 font-medium' : 'font-medium'}
        aria-invalid={Boolean(errors.id)}
      />
      <FieldError className="text-xs">{errors.id}</FieldError>
      {!editingOffer && (
        <FieldDescription className="text-xs">
          {isSourcedCreate
            ? t('sales:clientOffers.inheritedCodeDescription', {
                defaultValue: 'Leave blank to inherit the source quote code counter.',
              })
            : clientOfferCodePreview
              ? t('sales:clientOffers.autoCodePreviewDescription', {
                  preview: clientOfferCodePreview,
                  defaultValue:
                    'Leave blank to generate {{preview}} from the document code template.',
                })
              : t('sales:clientOffers.autoCodeDescription', {
                  defaultValue: 'Leave blank to generate the next code automatically.',
                })}
        </FieldDescription>
      )}
    </Field>
  );
};

const ClientOfferDescriptionField: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => (
  <Field className="w-full">
    <FieldLabel htmlFor="client-offer-description">
      {controller.t('sales:clientOffers.description', { defaultValue: 'Description' })}
    </FieldLabel>
    <Input
      id="client-offer-description"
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
);

const ClientOfferPaymentTermsField: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, formData, setFormData, paymentTermsOptions, isReadOnly } = controller;

  return (
    <Field>
      <SelectControl
        id="client-offer-payment-terms"
        options={paymentTermsOptions}
        value={formData.paymentTerms || 'immediate'}
        onChange={(value) =>
          setFormData((prev) => ({
            ...prev,
            paymentTerms: value as ClientOffer['paymentTerms'],
          }))
        }
        searchable={false}
        disabled={isReadOnly}
        label={t('sales:clientOffers.paymentTerms', { defaultValue: 'Payment terms' })}
        buttonClassName="h-9"
      />
    </Field>
  );
};

const ClientOfferExpirationField: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, formData, setFormData, isReadOnly, expirationEditableWhileReadOnly } = controller;

  return (
    <Field>
      <FieldLabel htmlFor="client-offer-expiration-date" required>
        {t('sales:clientOffers.expirationDate', { defaultValue: 'Expiration date' })}
      </FieldLabel>
      <DateField
        id="client-offer-expiration-date"
        required
        value={formData.expirationDate || ''}
        disabled={isReadOnly && !expirationEditableWhileReadOnly}
        onChange={(value) => setFormData((prev) => ({ ...prev, expirationDate: value }))}
      />
    </Field>
  );
};

const getClientOfferItemRevenue = (item: ClientOfferItem) => getItemPricingContext(item).netRevenue;

const getClientOfferItemMargin = (item: ClientOfferItem) => getItemPricingContext(item).lineMargin;
const ClientOfferItemsSection: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, errors, formData, addItem, isReadOnly, currency } = controller;
  const items = formData.items;
  const getIndex = useMemo(() => createLineItemIndexResolver(items), [items]);
  const getLine = (item: ClientOfferItem) =>
    getClientOfferLineContext(controller, item, getIndex(item));

  const columns: Column<ClientOfferItem>[] = [
    {
      id: 'supplierQuote',
      header: t('sales:clientQuotes.supplierQuoteColumn'),
      ...SUPPLIER_QUOTE_COLUMN,
      accessorFn: (item) =>
        controller.getSupplierQuoteItemDisplayValue(item.supplierQuoteItemId) || '',
      cell: ({ row }) => {
        const index = getIndex(row);
        const line = getLine(row);
        return (
          <div className="relative flex min-w-[196px] items-center gap-1">
            {line.supplierDataStale && line.linkedSupplierRef && (
              <StaleSupplierDataButton
                onClick={() =>
                  line.linkedSupplierRef &&
                  controller.refreshLineFromSupplier(index, line.linkedSupplierRef.item)
                }
              />
            )}
            <ClientOfferSupplierPicker
              controller={controller}
              item={row}
              index={index}
              className="min-w-0 flex-1"
              buttonClassName="h-9 w-full"
            />
          </div>
        );
      },
    },
    {
      id: 'product',
      header: t('sales:clientOffers.product', { defaultValue: 'Product' }),
      minWidth: 244,
      accessorFn: (item) =>
        (item.packageGroup && item.productName) ||
        controller.productsById.get(item.productId)?.name ||
        item.productName ||
        '',
      cell: ({ row }) => {
        const index = getIndex(row);
        return (
          <div className="relative flex min-w-[220px] items-center gap-1">
            <ClientOfferProductPicker
              controller={controller}
              item={row}
              index={index}
              className="min-w-0 flex-1"
              buttonClassName="h-9 w-full"
            />
          </div>
        );
      },
    },
    {
      id: 'quantity',
      header: t('sales:clientOffers.qty', { defaultValue: 'Qty' }),
      ...CUSTOMER_UNIT_COLUMN,
      accessorKey: 'quantity',
      align: 'right',
      cell: ({ row }) => {
        const index = getIndex(row);
        return (
          <div className="w-max ml-auto">
            <ClientOfferQuantityEditor
              controller={controller}
              item={row}
              index={index}
              line={getLine(row)}
              compact
            />
          </div>
        );
      },
    },
    {
      id: 'duration',
      header: t('sales:clientOffers.durationColumn', { defaultValue: 'Duration' }),
      ...CUSTOMER_UNIT_COLUMN,
      accessorFn: (item) => getItemPricingContext(item).durationMultiplier,
      align: 'right',
      cell: ({ row }) => {
        const index = getIndex(row);
        return (
          <div className="w-max ml-auto">
            <ClientOfferDurationEditor
              controller={controller}
              index={index}
              line={getLine(row)}
              compact
            />
          </div>
        );
      },
    },
    {
      id: 'cost',
      header: t('crm:internalListing.cost'),
      accessorFn: (item) => getItemPricingContext(item).unitCost,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <ClientOfferCostEditor controller={controller} line={getLine(row)} compact />
        </div>
      ),
    },
    {
      id: 'unitPrice',
      header: t('crm:internalListing.salePrice'),
      accessorKey: 'unitPrice',
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <ClientOfferSalePriceEditor controller={controller} line={getLine(row)} />
        </div>
      ),
    },
    {
      id: 'mol',
      header: t('sales:clientQuotes.molLabel', { defaultValue: 'MOL' }),
      accessorFn: (item) => getItemPricingContext(item).molPercentage,
      align: 'right',
      cell: ({ row }) => (
        <div className="flex min-w-[100px] items-center justify-end gap-1">
          <ClientOfferMolEditor controller={controller} line={getLine(row)} compact />
        </div>
      ),
    },
    {
      id: 'totalCost',
      header: t('sales:clientQuotes.totalCost', { defaultValue: 'Total cost' }),
      accessorFn: (item) => getItemPricingContext(item).lineCost,
      align: 'right',
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums">
          {formatDecimal(getItemPricingContext(row).lineCost)} {currency}
        </span>
      ),
    },
    {
      id: 'discount',
      header: t('common:labels.discount'),
      accessorFn: (item) => item.discount ?? 0,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[110px]">
          <ClientOfferDiscountEditor
            controller={controller}
            item={row}
            index={getIndex(row)}
            compact
          />
        </div>
      ),
    },
    {
      id: 'margin',
      header: t('sales:clientQuotes.marginLabel'),
      accessorFn: getClientOfferItemMargin,
      align: 'right',
      className: 'text-emerald-600',
      cell: ({ row }) => (
        <span className="font-semibold text-emerald-600 tabular-nums">
          {formatDecimal(getClientOfferItemMargin(row))} {currency}
        </span>
      ),
    },
    {
      id: 'revenue',
      header: t('sales:clientQuotes.revenue'),
      accessorFn: getClientOfferItemRevenue,
      align: 'right',
      cell: ({ row }) => (
        <div className="min-w-[130px]">
          <ClientOfferRevenueEditor controller={controller} line={getLine(row)} />
        </div>
      ),
    },
    {
      id: 'note',
      header: t('common:labels.notes'),
      minWidth: LINE_ITEM_NOTE_COLUMN_MIN_WIDTH,
      accessorFn: (item) => item.note || '',
      cell: ({ row }) => (
        <div className={LINE_ITEM_NOTE_CELL_CLASSNAME}>
          <ClientOfferItemNote controller={controller} item={row} index={getIndex(row)} />
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('common:labels.actions'),
      align: 'right',
      cell: ({ row }) => {
        const line = getLine(row);
        return renderProductLineActions(controller, line, () =>
          controller.setProductRowToDelete(getIndex(row)),
        );
      },
    },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ClientOfferSectionHeading
          label={t('sales:clientOffers.items', { defaultValue: 'Items' })}
        />
        <AddLineMenu
          canViewInternalListing={controller.canViewInternalListing}
          disabled={isReadOnly}
          onAddItem={addItem}
          version={
            controller.editingOffer || controller.formData.linkedQuoteId
              ? getDocumentPricingSemanticsVersion(items)
              : undefined
          }
          onAddPackage={(lines) =>
            controller.setFormData((prev) => ({
              ...prev,
              items: [
                ...(prev.items ?? []),
                ...lines.map((line) => ({ ...line, offerId: prev.id ?? '' })),
              ],
            }))
          }
        />
      </div>
      {errors.items && <p className="ml-1 text-[10px] font-bold text-red-500">{errors.items}</p>}
      <PackageLines<ClientOfferItem>
        reorderable
        items={items ?? []}
        document={{
          ...controller.formData,
          id: controller.editingOffer?.id || controller.formData.id,
        }}
        currency={controller.currency}
        readOnly={controller.isReadOnly}
        onChange={(next) => controller.setFormData((prev) => ({ ...prev, items: next }))}
        title={t('sales:clientOffers.items', { defaultValue: 'Items' })}
        persistenceKey="sales.clientOffers.items"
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
            {t('sales:clientOffers.noItemsAdded', { defaultValue: 'No items added yet' })}
          </div>
        }
      />
    </div>
  );
};
const getClientOfferLineContext = (
  controller: ClientOffersController,
  item: ClientOfferItem,
  index: number,
) => {
  const {
    isReadOnly,
    readOnlyReason,
    supplierLockedReason,
    statusEditable,
    allSupplierQuoteIds,
    productsById,
    supplierQuoteItemIndex,
    quoteIdBySupplierQuoteItemId,
    setFormData,
  } = controller;
  const {
    lineCost,
    netRevenue: lineSalePrice,
    lineMargin,
    revenueMultiplier,
  } = getItemPricingContext(item);
  const rawCost = item.supplierQuoteItemId ? item.supplierQuoteUnitPrice : item.productCost;
  const cost =
    rawCost === undefined || rawCost === null || !Number.isFinite(Number(rawCost))
      ? undefined
      : getEffectiveUnitCost(item);
  const molPercentage = item.productMolPercentage ?? undefined;
  const unitPrice = Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : undefined;
  const revenue = unitPrice === undefined ? undefined : lineSalePrice;
  const canEditRevenue = Number.isFinite(revenueMultiplier) && revenueMultiplier > 0;
  const durationUnit = normalizeDurationUnit(item.durationUnit);
  const durationValue = getDurationInputValue(item);
  const product = productsById.get(item.productId);
  const isSupply = product?.type === 'supply' && !isTimeCostUnit(item.productCostUnit);
  const isLinkedToSupplierQuote = Boolean(item.supplierQuoteItemId);
  const linkedSupplierRef = item.supplierQuoteItemId
    ? supplierQuoteItemIndex.get(item.supplierQuoteItemId)
    : undefined;
  const supplierLineLocked = isSupplierLineLocked(item, linkedSupplierRef);
  const supplierDataStale =
    !isReadOnly && !supplierLineLocked && isSupplierLineStale(item, linkedSupplierRef?.item);
  const supplierQuoteHref = buildSupplierQuoteQuickViewHref(
    resolveLinkedSupplierQuoteId(item, quoteIdBySupplierQuoteItemId),
    allSupplierQuoteIds,
  );
  const productHref = buildProductQuickViewHref(item.productId, productsById);
  const linkedFieldStatus = getLinkedFieldStatus({
    isReadOnly,
    isLinkedToSupplierQuote,
    readOnlyReason,
    supplierLockedReason,
    statusEditable,
  });

  const handleCostChange = (value: string) => {
    if (isReadOnly) return;
    setFormData(makeCostUpdater<Partial<ClientOffer>>(index, value));
  };

  const handleMolChange = (value: string) => {
    if (isReadOnly) return;
    setFormData(makeMolUpdater<Partial<ClientOffer>>(index, value));
  };

  const handleUnitPriceChange = (value: string) => {
    if (isReadOnly) return;
    setFormData(makeUnitPriceUpdater<Partial<ClientOffer>>(index, value));
  };

  const handleRevenueChange = (value: string) => {
    if (isReadOnly || !canEditRevenue) return;
    setFormData(makeRevenueUpdater<Partial<ClientOffer>>(index, value));
  };

  return {
    cost,
    unitPrice,
    revenue,
    molPercentage,
    lineCost,
    canEditRevenue,
    durationUnit,
    durationValue,
    isSupply,
    lineSalePrice,
    lineMargin,
    isLinkedToSupplierQuote,
    linkedSupplierRef,
    supplierLineLocked,
    supplierDataStale,
    supplierQuoteHref,
    productHref,
    linkedFieldStatus,
    handleCostChange,
    handleUnitPriceChange,
    handleMolChange,
    handleRevenueChange,
  };
};

type ClientOfferLineContext = ReturnType<typeof getClientOfferLineContext>;

const ClientOfferSupplierPicker: React.FC<{
  controller: ClientOffersController;
  item: ClientOfferItem;
  index: number;
  className: string;
  buttonClassName: string;
}> = ({ controller, item, index, className, buttonClassName }) => {
  const {
    t,
    supplierQuoteSelectOptions,
    isReadOnly,
    updateItem,
    getSupplierQuoteItemDisplayValue,
  } = controller;

  return (
    <SelectControl
      options={supplierQuoteSelectOptions}
      value={item.supplierQuoteItemId || 'none'}
      onChange={(val) =>
        updateItem(index, 'supplierQuoteItemId', val === 'none' ? '' : (val as string))
      }
      placeholder={t('sales:clientQuotes.selectSupplierQuote')}
      displayValue={getSupplierQuoteItemDisplayValue(item.supplierQuoteItemId)}
      displayValueIsPlaceholder={!item.supplierQuoteItemId}
      valueClassName="font-medium"
      searchable={true}
      disabled={isReadOnly}
      className={className}
      buttonClassName={buttonClassName}
    />
  );
};

const ClientOfferProductPicker: React.FC<{
  controller: ClientOffersController;
  item: ClientOfferItem;
  index: number;
  className: string;
  buttonClassName: string;
}> = ({ controller, item, index, className, buttonClassName }) => {
  const { t, productOptions, isReadOnly, isLinkedProductMissing, updateProductSelection } =
    controller;

  return (
    <ProductSelectOrFallback
      currency={controller.currency}
      catalog={controller.canViewInternalListing ? controller.productsById : undefined}
      item={item}
      index={index}
      options={productOptions}
      isProductMissing={isLinkedProductMissing(item)}
      isReadOnly={isReadOnly}
      ariaLabel={t('sales:clientOffers.selectProduct', { defaultValue: 'Select product' })}
      placeholder={t('sales:clientOffers.selectProduct', { defaultValue: 'Select product' })}
      onProductChange={updateProductSelection}
      className={className}
      buttonClassName={buttonClassName}
    />
  );
};

const ClientOfferQuantityEditor: React.FC<{
  controller: ClientOffersController;
  item: ClientOfferItem;
  index: number;
  line: ClientOfferLineContext;
  compact?: boolean;
}> = ({ controller, item, index, line, compact }) => {
  const { t, isReadOnly, updateItem, handleUnitTypeChange } = controller;

  return (
    <div className="flex items-center justify-end gap-1">
      <ValidatedNumberInput
        step="0.01"
        min="0"
        required
        placeholder="0,00"
        aria-label={t('sales:clientOffers.qty', { defaultValue: 'Qty' })}
        value={item.quantity}
        onValueChange={(value) =>
          updateItem(index, 'quantity', parsePricingFactor(value) ?? Number.NaN)
        }
        disabled={isReadOnly || line.supplierLineLocked}
        className={
          compact
            ? 'field-sizing-content w-auto min-w-[5ch] flex-none text-sm p-2 bg-white border border-zinc-200 rounded-lg focus:ring-2 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
            : 'w-full text-sm px-3 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-2 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed flex-1'
        }
      />
      <span className="text-xs font-semibold text-zinc-400 shrink-0">/</span>
      <UnitTypeSelector
        value={(item.unitType || 'hours') as SupplierUnitType}
        onChange={(val) => handleUnitTypeChange(index, val)}
        isSupply={line.isSupply}
        quantity={Number(item.quantity) || 0}
        disabled={isReadOnly || line.isLinkedToSupplierQuote}
      />
    </div>
  );
};

const ClientOfferDurationEditor: React.FC<{
  controller: ClientOffersController;
  index: number;
  line: ClientOfferLineContext;
  compact?: boolean;
}> = ({ controller, index, line, compact }) => {
  const { t, isReadOnly, handleDurationValueChange, handleDurationUnitChange } = controller;

  return (
    <div className="flex items-center justify-end gap-1">
      <ValidatedNumberInput
        step="1"
        min="1"
        placeholder="0"
        aria-label={t('sales:clientOffers.durationColumn', { defaultValue: 'Duration' })}
        value={line.durationValue}
        onValueChange={(value) => handleDurationValueChange(index, value)}
        disabled={isReadOnly || line.durationUnit === 'na'}
        className={
          compact
            ? 'field-sizing-content w-auto min-w-[5ch] flex-none text-sm px-1 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
            : 'w-full text-sm px-3 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-2 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed flex-1'
        }
      />
      <span
        className={
          compact
            ? 'text-[9px] font-semibold text-zinc-400 shrink-0'
            : 'text-xs font-semibold text-zinc-400 shrink-0'
        }
      >
        /
      </span>
      <DurationUnitSelector
        value={line.durationUnit}
        onChange={(val) => handleDurationUnitChange(index, val)}
        count={line.durationValue ?? 0}
        disabled={isReadOnly}
      />
    </div>
  );
};

const ClientOfferCostEditor: React.FC<{
  controller: ClientOffersController;
  line: ClientOfferLineContext;
  compact?: boolean;
}> = ({ controller, line, compact }) => {
  const { currency, isReadOnly } = controller;
  const isLinkedToSupplierQuote = line.isLinkedToSupplierQuote;

  return (
    <div className="flex w-full items-center justify-end gap-1">
      <ValidatedNumberInput
        value={line.cost}
        placeholder="0,00"
        aria-label={controller.t('crm:internalListing.cost')}
        formatDecimals={2}
        onValueChange={line.handleCostChange}
        disabled={isReadOnly || line.supplierLineLocked}
        className={
          compact
            ? 'w-full max-w-[5rem] flex-none text-sm px-1 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
            : 'w-full text-sm p-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
        }
      />
      <span className="text-[9px] font-semibold text-zinc-400 shrink-0">{currency}</span>
      {!compact && <>{isLinkedToSupplierQuote && <SupplierQuoteCostHint />}</>}
    </div>
  );
};

const ClientOfferMolEditor: React.FC<{
  controller: ClientOffersController;
  line: ClientOfferLineContext;
  compact?: boolean;
}> = ({ controller, line, compact }) => {
  const { isReadOnly } = controller;

  return (
    <>
      <ValidatedNumberInput
        value={line.molPercentage}
        placeholder="0,00"
        min={MIN_MOL_PERCENTAGE}
        max={MAX_MOL_PERCENTAGE}
        allowNegative
        aria-label={controller.t('sales:clientQuotes.molLabel', { defaultValue: 'MOL' })}
        formatDecimals={MOL_PERCENTAGE_DECIMALS}
        onValueChange={line.handleMolChange}
        disabled={isReadOnly}
        className={
          compact
            ? 'w-full max-w-[5rem] flex-none text-sm px-1 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
            : 'w-full text-sm p-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
        }
      />
      <span className="text-[9px] font-semibold text-zinc-400 shrink-0">%</span>
    </>
  );
};

const ClientOfferSalePriceEditor: React.FC<{
  controller: ClientOffersController;
  line: ClientOfferLineContext;
}> = ({ controller, line }) => (
  <div className="flex w-full items-center justify-end gap-1">
    <ValidatedNumberInput
      value={line.unitPrice}
      placeholder="0,00"
      min={0}
      aria-label={controller.t('crm:internalListing.salePrice')}
      formatDecimals={2}
      onValueChange={line.handleUnitPriceChange}
      disabled={controller.isReadOnly}
      className="field-sizing-content w-auto min-w-[5rem] max-w-[24ch] flex-none border-border bg-background px-1 py-2 text-right text-sm text-foreground"
    />
    <span className="shrink-0 text-[9px] font-semibold text-muted-foreground">
      {controller.currency}
    </span>
  </div>
);

const ClientOfferRevenueEditor: React.FC<{
  controller: ClientOffersController;
  line: ClientOfferLineContext;
}> = ({ controller, line }) => (
  <div className="flex w-full items-center justify-end gap-1">
    <ValidatedNumberInput
      value={line.revenue}
      placeholder="0,00"
      min={0}
      aria-label={controller.t('sales:clientQuotes.revenue')}
      formatDecimals={2}
      onValueChange={line.handleRevenueChange}
      disabled={controller.isReadOnly || !line.canEditRevenue}
      className="field-sizing-content w-auto min-w-[5rem] max-w-[24ch] flex-none border-border bg-background px-1 py-2 text-right text-sm text-foreground"
    />
    <span className="shrink-0 text-[9px] font-semibold text-muted-foreground">
      {controller.currency}
    </span>
  </div>
);

const ClientOfferDiscountEditor: React.FC<{
  controller: ClientOffersController;
  item: ClientOfferItem;
  index: number;
  compact?: boolean;
}> = ({ controller, item, index, compact }) => (
  <div className="flex w-full items-center justify-end gap-1">
    <ValidatedNumberInput
      value={item.discount}
      placeholder="0,00"
      min={0}
      max={100}
      step="0.01"
      formatDecimals={2}
      aria-label={controller.t('common:labels.discount')}
      onValueChange={(value) => controller.updateItem(index, 'discount', parsePricingFactor(value))}
      disabled={controller.isReadOnly}
      className={
        compact
          ? 'w-full max-w-[5rem] flex-none text-sm px-1 py-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
          : 'w-full text-sm p-2 bg-white border border-zinc-200 rounded-lg focus:ring-1 focus:ring-praetor outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed'
      }
    />
    <span className="shrink-0 text-[9px] font-semibold text-zinc-400">%</span>
  </div>
);

const ClientOfferItemNote: React.FC<{
  controller: ClientOffersController;
  item: ClientOfferItem;
  index: number;
}> = ({ controller, item, index }) => {
  const { t, isReadOnly, updateItem } = controller;

  return (
    <Input
      type="text"
      placeholder={t('form:placeholderNotes', { defaultValue: 'Optional notes...' })}
      value={item.note || ''}
      onChange={(event) => updateItem(index, 'note', event.target.value)}
      disabled={isReadOnly}
    />
  );
};

const ClientOfferNotesSummarySection: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => (
  <div className="flex flex-col gap-4 border-t border-border pt-4 md:flex-row">
    <ClientOfferNotesField controller={controller} />
    <ClientOfferSummaryPanel controller={controller} />
  </div>
);

const ClientOfferNotesField: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, formData, setFormData, isReadOnly, readOnlyStatus, statusLabel } = controller;

  return (
    <Field className="md:w-2/3">
      <ClientOfferSectionHeading
        label={t('sales:clientOffers.notes', { defaultValue: 'Notes' })}
        description={t('sales:fieldInfo.notes', {
          defaultValue: 'Additional notes for the entire document',
        })}
        status={readOnlyStatus}
        statusLabel={statusLabel}
      />
      <FieldLabel htmlFor="client-offer-notes" className="sr-only">
        {t('sales:clientOffers.notes', { defaultValue: 'Notes' })}
      </FieldLabel>
      <Textarea
        id="client-offer-notes"
        rows={4}
        value={formData.notes || ''}
        disabled={isReadOnly}
        placeholder={t('sales:clientOffers.additionalNotesPlaceholder', {
          defaultValue: 'Additional notes...',
        })}
        onChange={(event) => setFormData((prev) => ({ ...prev, notes: event.target.value }))}
        className="min-h-28 resize-none"
      />
    </Field>
  );
};

const ClientOfferSummaryPanel: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, formData, setFormData, formTotals, currency, isReadOnly } = controller;
  const {
    grossSubtotal,
    totalDiscountAmount,
    totalDiscountPercentage,
    total,
    margin,
    marginPercentage,
  } = formTotals;

  return (
    <div className="space-y-2 md:w-1/3">
      <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
        <span className="size-1.5 rounded-full bg-primary"></span>
        {t('sales:clientOffers.summary', { defaultValue: 'Summary' })}
      </h4>
      <CostSummaryPanel
        currency={currency}
        subtotal={grossSubtotal}
        total={total}
        subtotalLabel={t('sales:clientOffers.subtotal', { defaultValue: 'Subtotal' })}
        totalLabel={t('sales:clientOffers.total', { defaultValue: 'Total' })}
        globalDiscount={{
          label: t('sales:clientOffers.globalDiscount', { defaultValue: 'Global Discount' }),
          value: formData.discount || 0,
          type: formData.discountType || 'percentage',
          onChange: (value) =>
            setFormData((prev) => ({
              ...prev,
              discount: parsePricingFactor(value) ?? 0,
            })),
          onTypeChange: (type) => setFormData((prev) => ({ ...prev, discountType: type })),
          disabled: isReadOnly,
        }}
        discountRow={
          totalDiscountAmount > 0
            ? {
                label: t('common:labels.totalDiscount'),
                amount: totalDiscountAmount,
                percentage: totalDiscountPercentage,
              }
            : undefined
        }
        margin={{
          label: `${t('sales:clientOffers.margin', { defaultValue: 'Margin' })} (${formatMolPercentage(marginPercentage)})`,
          amount: margin,
        }}
      />
    </div>
  );
};

const ClientOfferModalFooter: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const { t, closeModal, isReadOnly, expirationEditableWhileReadOnly, isSubmitting, editingOffer } =
    controller;

  return (
    <ModalFooter>
      <Button type="button" variant="outline" onClick={closeModal}>
        {t('common:buttons.cancel')}
      </Button>
      {(!isReadOnly || expirationEditableWhileReadOnly) && (
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? t('common:buttons.saving')
            : editingOffer
              ? t('common:buttons.update')
              : t('common:buttons.save')}
        </Button>
      )}
    </ModalFooter>
  );
};

const ClientOfferRevertModal: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const {
    t,
    isRevertConfirmOpen,
    closeRevertConfirm,
    offerToRevert,
    getStatusLabel,
    revertReason,
    dispatch,
    isReverting,
    handleRevertToDraft,
  } = controller;

  return (
    <Modal isOpen={isRevertConfirmOpen} onClose={closeRevertConfirm} ariaLabel={null}>
      {() => (
        <ModalContent size="sm">
          <ModalHeader>
            <ModalTitle>
              {t('sales:clientOffers.revertToDraftTitle', {
                defaultValue: 'Revert offer to Draft?',
              })}
            </ModalTitle>
            <ModalCloseButton onClick={closeRevertConfirm} />
          </ModalHeader>
          <ModalBody className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('sales:clientOffers.revertToDraftDescription', {
                defaultValue:
                  'This moves {{offerId}} from {{status}} back to Draft and records the change in the audit trail.',
                offerId: offerToRevert
                  ? formatDocumentCode(offerToRevert.id, offerToRevert.revisionCode)
                  : '',
                status: offerToRevert ? getStatusLabel(offerToRevert.status) : '',
              })}
            </p>
            <Field>
              <FieldLabel htmlFor="client-offer-revert-reason">
                {t('sales:clientOffers.revertReasonLabel', { defaultValue: 'Reason' })}
              </FieldLabel>
              <Textarea
                id="client-offer-revert-reason"
                value={revertReason}
                onChange={(event) =>
                  dispatch({ type: 'setRevertReason', value: event.target.value })
                }
                disabled={isReverting}
                placeholder={t('sales:clientOffers.revertReasonPlaceholder', {
                  defaultValue: 'Optional note for the audit trail',
                })}
                className="min-h-24 resize-none"
              />
            </Field>
          </ModalBody>
          <ModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeRevertConfirm}
              disabled={isReverting}
            >
              {t('common:buttons.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleRevertToDraft}
              disabled={isReverting}
            >
              {isReverting
                ? t('common:buttons.saving')
                : t('sales:clientOffers.confirmRevertToDraft', {
                    defaultValue: 'Revert to Draft',
                  })}
            </Button>
          </ModalFooter>
        </ModalContent>
      )}
    </Modal>
  );
};

const ClientOfferDeleteDialogs: React.FC<{ controller: ClientOffersController }> = ({
  controller,
}) => {
  const {
    t,
    isDeleteConfirmOpen,
    isDeleting,
    dispatch,
    handleDelete,
    offerToDelete,
    productRowToDelete,
    setProductRowToDelete,
    removeItem,
  } = controller;

  return (
    <>
      <DeleteConfirmModal
        isOpen={isDeleteConfirmOpen}
        onClose={() => {
          if (isDeleting) return;
          dispatch({ type: 'closeDeleteConfirm' });
        }}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
        title={t('sales:clientOffers.deleteTitle', { defaultValue: 'Delete offer?' })}
        description={
          offerToDelete ? formatDocumentCode(offerToDelete.id, offerToDelete.revisionCode) : ''
        }
      />
      <DeleteConfirmModal
        isOpen={productRowToDelete !== null}
        onClose={() => setProductRowToDelete(null)}
        onConfirm={() => {
          if (productRowToDelete !== null) {
            removeItem(productRowToDelete);
          }
          setProductRowToDelete(null);
        }}
        title={t('sales:clientOffers.removeProductTitle')}
        description={t('sales:clientOffers.removeProductConfirm')}
        zIndex={70}
      />
    </>
  );
};

const ClientOffersHeader: React.FC<{ controller: ClientOffersController }> = ({ controller }) => {
  const { t, onAddOffer, openAddModal } = controller;

  return (
    <PageHeader
      title={t('sales:clientOffers.title', { defaultValue: 'Client Offers' })}
      primaryAction={
        onAddOffer && (
          <HeaderAddButton onClick={openAddModal}>
            {t('sales:clientOffers.addOffer', { defaultValue: 'Add offer' })}
          </HeaderAddButton>
        )
      }
    />
  );
};

const ClientOffersTable: React.FC<{ controller: ClientOffersController }> = ({ controller }) => {
  const { t, offers, columns, openEditModal, isOfferExpired, tableInitialFilterState } = controller;

  return (
    <StandardTable<ClientOffer>
      title={t('sales:clientOffers.activeOffers', { defaultValue: 'Customer offers' })}
      viewKey="sales.client_offers"
      data={offers}
      columns={columns}
      defaultRowsPerPage={5}
      onRowClick={(row) => openEditModal(row)}
      rowClassName={(row) =>
        isOfferExpired(row)
          ? 'hover:bg-zinc-50/50 cursor-pointer bg-red-50/30'
          : 'cursor-pointer hover:bg-zinc-50/50'
      }
      initialFilterState={tableInitialFilterState}
    />
  );
};

export default ClientOffersView;
