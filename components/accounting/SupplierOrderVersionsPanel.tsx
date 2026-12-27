import type React from 'react';
import { useCallback, useEffect, useReducer, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { supplierOrdersApi } from '../../services/api/supplierOrders';
import type { SupplierOrderVersion, SupplierOrderVersionRow, SupplierSaleOrder } from '../../types';
import { createBrowserUuid } from '../../utils/browserUuid';
import { asyncRowsReducer, createInitialAsyncRowsState } from '../shared/asyncRowsState';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import { VersionHistoryPanel } from '../shared/VersionHistoryPanel';

interface SupplierOrderVersionsPanelProps {
  orderId: string;
  expectedUpdatedAt?: number;
  selectedVersionId: string | null;
  onPreview: (version: SupplierOrderVersion) => void;
  onClearPreview: () => void;
  onRestored: (updatedOrder: SupplierSaleOrder) => void;
  disabled?: boolean;
  layout?: 'inline' | 'dialog';
  className?: string;
}

const SupplierOrderVersionsPanel: React.FC<SupplierOrderVersionsPanelProps> = ({
  orderId,
  expectedUpdatedAt,
  selectedVersionId,
  onPreview,
  onClearPreview,
  onRestored,
  disabled,
  layout = 'inline',
  className,
}) => {
  const { t, i18n } = useTranslation('accounting');
  const [historyState, dispatchHistory] = useReducer(
    asyncRowsReducer<SupplierOrderVersionRow>,
    createInitialAsyncRowsState<SupplierOrderVersionRow>(),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoreInFlight, setRestoreInFlight] = useState(false);

  const previewRequest = useRef(0);
  const invalidatePreview = useCallback(() => {
    previewRequest.current++;
  }, []);

  const reload = useCallback(async () => {
    dispatchHistory({ type: 'loading' });
    try {
      const versions = await supplierOrdersApi.listVersions(orderId);
      dispatchHistory({ type: 'loaded', rows: versions });
    } catch {
      dispatchHistory({ type: 'failed', error: t('supplierOrders.versionHistory.loadFailed') });
    }
  }, [orderId, t]);

  useEffect(() => {
    reload();
    return invalidatePreview;
  }, [reload, invalidatePreview]);

  const handleSelect = useCallback(
    async (row: SupplierOrderVersionRow) => {
      if (restoreInFlight) return;
      const request = ++previewRequest.current;
      if (row.id === selectedVersionId) return;
      try {
        const version = await supplierOrdersApi.getVersion(orderId, row.id);
        if (previewRequest.current !== request) return;
        dispatchHistory({ type: 'setError', error: null });
        onPreview(version);
      } catch {
        if (previewRequest.current !== request) return;
        dispatchHistory({ type: 'setError', error: t('supplierOrders.versionHistory.loadFailed') });
      }
    },
    [orderId, onPreview, selectedVersionId, restoreInFlight, t],
  );

  const restoreIntent = useRef<{ payload: string; key: string } | null>(null);
  const handleRestoreConfirmed = useCallback(async () => {
    if (!selectedVersionId) return;
    setRestoreInFlight(true);
    try {
      const payload = JSON.stringify([orderId, selectedVersionId, expectedUpdatedAt]);
      if (restoreIntent.current?.payload !== payload)
        restoreIntent.current = { payload, key: createBrowserUuid() };
      const updated = await supplierOrdersApi.restoreVersion(orderId, selectedVersionId, {
        key: restoreIntent.current.key,
        expectedUpdatedAt,
      });
      dispatchHistory({ type: 'setError', error: null });
      onRestored(updated);
      setConfirmOpen(false);
      await reload();
    } catch (e) {
      dispatchHistory({
        type: 'setError',
        error:
          e instanceof Error && e.message
            ? e.message
            : t('supplierOrders.versionHistory.loadFailed'),
      });
    } finally {
      setRestoreInFlight(false);
    }
  }, [selectedVersionId, orderId, expectedUpdatedAt, onRestored, reload, t]);

  return (
    <>
      <VersionHistoryPanel
        layout={layout}
        className={className}
        separateCurrent
        onReselectCurrent={invalidatePreview}
        rows={historyState.rows}
        selectedVersionId={selectedVersionId}
        isLoading={historyState.isLoading}
        error={historyState.error}
        locale={i18n.language}
        disabled={disabled}
        restoreInFlight={restoreInFlight}
        labels={{
          title: t('supplierOrders.versionHistory.title'),
          empty: t('supplierOrders.versionHistory.empty'),
          reasonRestore: t('supplierOrders.versionHistory.reasonRestore'),
          reasonUpdate: t('supplierOrders.versionHistory.reasonUpdate'),
          backToCurrent: t('supplierOrders.versionHistory.backToCurrent'),
          restoreButton: t('supplierOrders.versionHistory.restoreButton'),
          searchPlaceholder: t('supplierOrders.versionHistory.searchPlaceholder'),
          searchAriaLabel: t('supplierOrders.versionHistory.searchAriaLabel'),
          noResults: t('supplierOrders.versionHistory.noResults'),
          currentBadge: t('supplierOrders.versionHistory.currentBadge'),
          previewBadge: t('supplierOrders.versionHistory.previewBadge'),
          infoTooltip: t('supplierOrders.versionHistory.infoTooltip'),
        }}
        onSelect={handleSelect}
        onClearPreview={() => {
          if (restoreInFlight) return;
          invalidatePreview();
          onClearPreview();
        }}
        onRestore={() => {
          invalidatePreview();
          setConfirmOpen(true);
        }}
      />
      <DeleteConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleRestoreConfirmed}
        zIndex={70}
        isDeleting={restoreInFlight}
        restoreLabel={t('supplierOrders.versionHistory.restoreButton')}
        title={t('supplierOrders.versionHistory.restoreConfirmTitle')}
        description={t('supplierOrders.versionHistory.restoreConfirmDescription')}
      />
    </>
  );
};

export default SupplierOrderVersionsPanel;
