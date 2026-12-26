import type React from 'react';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clientQuotesApi } from '../../services/api/clientQuotes';
import { customerActions } from '../../services/api/customerIntent';
import type { Quote, QuoteVersion, QuoteVersionRow } from '../../types';
import { asyncRowsReducer, createInitialAsyncRowsState } from '../shared/asyncRowsState';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import { VersionHistoryPanel } from '../shared/VersionHistoryPanel';

interface QuoteVersionsPanelProps {
  quoteId: string;
  updatedAt: number;
  selectedVersionId: string | null;
  onPreview: (version: QuoteVersion) => void;
  onClearPreview: () => void;
  onRestored: (updatedQuote: Quote) => void;
  disabled?: boolean;
  layout?: 'inline' | 'dialog';
  className?: string;
}

const QuoteVersionsPanel: React.FC<QuoteVersionsPanelProps> = ({
  quoteId,
  updatedAt,
  selectedVersionId,
  onPreview,
  onClearPreview,
  onRestored,
  disabled,
  layout = 'inline',
  className,
}) => {
  const { t, i18n } = useTranslation('sales');
  const [historyState, dispatchHistory] = useReducer(
    asyncRowsReducer<QuoteVersionRow>,
    createInitialAsyncRowsState<QuoteVersionRow>(),
  );
  const [submit] = useState(customerActions);
  const [owner] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoreInFlight, setRestoreInFlight] = useState(false);

  const reload = useCallback(async () => {
    dispatchHistory({ type: 'loading' });
    try {
      const versions = await clientQuotesApi.listVersions(quoteId);
      dispatchHistory({ type: 'loaded', rows: versions });
    } catch {
      dispatchHistory({ type: 'failed', error: t('clientQuotes.versionHistory.loadFailed') });
    }
  }, [quoteId, t]);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleSelect = useCallback(
    async (row: QuoteVersionRow) => {
      if (row.id === selectedVersionId) return;
      try {
        const version = await clientQuotesApi.getVersion(quoteId, row.id);
        dispatchHistory({ type: 'setError', error: null });
        onPreview(version);
      } catch {
        dispatchHistory({ type: 'setError', error: t('clientQuotes.versionHistory.loadFailed') });
      }
    },
    [quoteId, onPreview, selectedVersionId, t],
  );

  const handleRestoreConfirmed = useCallback(async () => {
    if (!selectedVersionId) return;
    setRestoreInFlight(true);
    try {
      await submit(
        owner,
        JSON.stringify([quoteId, updatedAt, selectedVersionId]),
        String(updatedAt),
        async (intent) => {
          const updated = await clientQuotesApi.restoreVersion(quoteId, selectedVersionId, intent);
          dispatchHistory({ type: 'setError', error: null });
          onRestored(updated);
          setConfirmOpen(false);
          await reload();
        },
      );
    } catch (e) {
      dispatchHistory({
        type: 'setError',
        error:
          e instanceof Error && e.message ? e.message : t('clientQuotes.versionHistory.loadFailed'),
      });
    } finally {
      setRestoreInFlight(false);
    }
  }, [submit, owner, updatedAt, selectedVersionId, quoteId, onRestored, reload, t]);

  return (
    <>
      <VersionHistoryPanel
        separateCurrent
        layout={layout}
        className={className}
        rows={historyState.rows}
        selectedVersionId={selectedVersionId}
        isLoading={historyState.isLoading}
        error={historyState.error}
        locale={i18n.language}
        disabled={disabled}
        restoreInFlight={restoreInFlight}
        labels={{
          title: t('clientQuotes.versionHistory.title'),
          empty: t('clientQuotes.versionHistory.empty'),
          reasonRestore: t('clientQuotes.versionHistory.reasonRestore'),
          reasonUpdate: t('clientQuotes.versionHistory.reasonUpdate'),
          backToCurrent: t('clientQuotes.versionHistory.backToCurrent'),
          restoreButton: t('clientQuotes.versionHistory.restoreButton'),
          searchPlaceholder: t('clientQuotes.versionHistory.searchPlaceholder'),
          searchAriaLabel: t('clientQuotes.versionHistory.searchAriaLabel'),
          noResults: t('clientQuotes.versionHistory.noResults'),
          currentBadge: t('clientQuotes.versionHistory.currentBadge'),
          previewBadge: t('clientQuotes.versionHistory.previewBadge'),
          infoTooltip: t('clientQuotes.versionHistory.infoTooltip'),
        }}
        onSelect={handleSelect}
        onClearPreview={onClearPreview}
        onRestore={() => setConfirmOpen(true)}
      />
      <DeleteConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleRestoreConfirmed}
        zIndex={70}
        restoreLabel={t('clientQuotes.versionHistory.restoreButton')}
        title={t('clientQuotes.versionHistory.restoreConfirmTitle')}
        description={t('clientQuotes.versionHistory.restoreConfirmDescription')}
      />
    </>
  );
};

export default QuoteVersionsPanel;
