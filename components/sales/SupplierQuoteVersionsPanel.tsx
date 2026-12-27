import type React from 'react';
import { useCallback, useEffect, useReducer, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatestRef } from '../../hooks/useLatestRef';
import { useSupplierIntent } from '../../hooks/useSupplierIntent';
import { supplierQuotesApi } from '../../services/api/supplierQuotes';
import type { SupplierQuote, SupplierQuoteVersion, SupplierQuoteVersionRow } from '../../types';
import { asyncRowsReducer, createInitialAsyncRowsState } from '../shared/asyncRowsState';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import { VersionHistoryPanel } from '../shared/VersionHistoryPanel';

interface SupplierQuoteVersionsPanelProps {
  quoteId: string;
  expectedUpdatedAt?: number;
  selectedVersionId: string | null;
  onPreview: (version: SupplierQuoteVersion) => void;
  onClearPreview: () => void;
  onRestored: (updatedQuote: SupplierQuote) => void;
  disabled?: boolean;
  layout?: 'inline' | 'dialog';
  className?: string;
}

const SupplierQuoteVersionsPanel: React.FC<SupplierQuoteVersionsPanelProps> = ({
  quoteId,
  expectedUpdatedAt,
  selectedVersionId,
  onPreview,
  onClearPreview,
  onRestored,
  disabled,
  layout = 'inline',
  className,
}) => {
  const { t, i18n } = useTranslation('sales');
  const tRef = useLatestRef(t);
  const [historyState, dispatchHistory] = useReducer(
    asyncRowsReducer<SupplierQuoteVersionRow>,
    createInitialAsyncRowsState<SupplierQuoteVersionRow>(),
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
      const versions = await supplierQuotesApi.listVersions(quoteId);
      dispatchHistory({ type: 'loaded', rows: versions });
    } catch {
      dispatchHistory({
        type: 'failed',
        error: tRef.current('supplierQuotes.versionHistory.loadFailed'),
      });
    }
  }, [quoteId, tRef]);

  useEffect(() => {
    reload();
    return invalidatePreview;
  }, [reload, invalidatePreview]);

  const handleSelect = useCallback(
    async (row: SupplierQuoteVersionRow) => {
      if (row.id === selectedVersionId || restoreInFlight) return;
      const request = ++previewRequest.current;
      try {
        const version = await supplierQuotesApi.getVersion(quoteId, row.id);
        if (request !== previewRequest.current) return;
        dispatchHistory({ type: 'setError', error: null });
        onPreview(version);
      } catch {
        if (request !== previewRequest.current) return;
        dispatchHistory({ type: 'setError', error: t('supplierQuotes.versionHistory.loadFailed') });
      }
    },
    [quoteId, onPreview, selectedVersionId, t, restoreInFlight],
  );

  const intent = useSupplierIntent();
  const handleRestoreConfirmed = useCallback(async () => {
    if (!selectedVersionId) return;
    setRestoreInFlight(true);
    try {
      const updated = await supplierQuotesApi.restoreVersion(
        quoteId,
        selectedVersionId,
        intent.forInput([quoteId, selectedVersionId], expectedUpdatedAt),
      );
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
            : t('supplierQuotes.versionHistory.loadFailed'),
      });
    } finally {
      setRestoreInFlight(false);
    }
  }, [intent, expectedUpdatedAt, selectedVersionId, quoteId, onRestored, reload, t]);

  return (
    <>
      <VersionHistoryPanel
        layout={layout}
        separateCurrent
        onReselectCurrent={invalidatePreview}
        className={className}
        rows={historyState.rows}
        selectedVersionId={selectedVersionId}
        isLoading={historyState.isLoading}
        error={historyState.error}
        locale={i18n.language}
        disabled={disabled}
        restoreInFlight={restoreInFlight}
        labels={{
          title: t('supplierQuotes.versionHistory.title'),
          empty: t('supplierQuotes.versionHistory.empty'),
          reasonRestore: t('supplierQuotes.versionHistory.reasonRestore'),
          reasonUpdate: t('supplierQuotes.versionHistory.reasonUpdate'),
          backToCurrent: t('supplierQuotes.versionHistory.backToCurrent'),
          restoreButton: t('supplierQuotes.versionHistory.restoreButton'),
          searchPlaceholder: t('supplierQuotes.versionHistory.searchPlaceholder'),
          searchAriaLabel: t('supplierQuotes.versionHistory.searchAriaLabel'),
          noResults: t('supplierQuotes.versionHistory.noResults'),
          currentBadge: t('supplierQuotes.versionHistory.currentBadge'),
          previewBadge: t('supplierQuotes.versionHistory.previewBadge'),
          infoTooltip: t('supplierQuotes.versionHistory.infoTooltip'),
        }}
        onSelect={handleSelect}
        onClearPreview={() => {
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
        restoreLabel={t('supplierQuotes.versionHistory.restoreButton')}
        isDeleting={restoreInFlight}
        title={t('supplierQuotes.versionHistory.restoreConfirmTitle')}
        description={t('supplierQuotes.versionHistory.restoreConfirmDescription')}
      />
    </>
  );
};

export default SupplierQuoteVersionsPanel;
