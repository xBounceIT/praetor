import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RevisionRow, RevisionTitleUpdate } from '@/types';
import { asyncRowsReducer, createInitialAsyncRowsState } from './asyncRowsState';
import DeleteConfirmModal from './DeleteConfirmModal';
import { RevisionTitleDialog } from './RevisionTitleDialog';
import { VersionHistoryPanel } from './VersionHistoryPanel';

type RevisionWithSnapshot = RevisionRow & { snapshot: unknown };

interface RevisionHistoryPanelProps<TRevision extends RevisionWithSnapshot, TRestored> {
  objectId: string;
  translationPrefix: string;
  compareTitle?: boolean;
  selectedRevisionId: string | null;
  list: (id: string) => Promise<RevisionRow[]>;
  get: (id: string, revisionId: string) => Promise<TRevision>;
  updateTitle: (
    id: string,
    revisionId: string,
    title: string | null,
    expectedTitle?: string | null,
  ) => Promise<RevisionTitleUpdate>;
  restore: (id: string, revisionId: string) => Promise<TRestored>;
  onPreview: (revision: TRevision) => void;
  onClearPreview: () => void;
  onRestored: (restored: TRestored) => void;
  canEditTitle?: boolean;
  separateCurrent?: boolean;
  confirmWithRestoreLabel?: boolean;
  disabled?: boolean;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}

export function RevisionHistoryPanel<TRevision extends RevisionWithSnapshot, TRestored>(
  props: RevisionHistoryPanelProps<TRevision, TRestored>,
) {
  return <DocumentRevisionHistory key={props.objectId} {...props} />;
}

function DocumentRevisionHistory<TRevision extends RevisionWithSnapshot, TRestored>({
  objectId,
  translationPrefix,
  compareTitle,
  selectedRevisionId,
  list,
  get,
  updateTitle,
  restore,
  onPreview,
  onClearPreview,
  onRestored,
  canEditTitle = false,
  separateCurrent = false,
  confirmWithRestoreLabel = false,
  disabled,
  secondaryAction,
  className,
}: RevisionHistoryPanelProps<TRevision, TRestored>) {
  const { t, i18n } = useTranslation('sales');
  const [state, dispatch] = useReducer(
    asyncRowsReducer<RevisionRow>,
    createInitialAsyncRowsState<RevisionRow>(),
  );
  const mounted = useRef(false);
  const previewRequest = useRef(0);
  const [pendingRestore, setPendingRestore] = useState<{
    revisionId: string;
    restore: typeof restore;
  } | null>(null);
  const [restoreInFlight, setRestoreInFlight] = useState(false);
  const [titleRow, setTitleRow] = useState<RevisionRow | null>(null);
  const [titleInFlight, setTitleInFlight] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    dispatch({ type: 'loading' });
    try {
      dispatch({ type: 'loaded', rows: await list(objectId) });
    } catch {
      dispatch({
        type: 'failed',
        error: t(`${translationPrefix}.revisionHistory.loadFailed`, {
          defaultValue: 'Impossibile caricare le revisioni',
        }),
      });
    }
  }, [list, objectId, t, translationPrefix]);

  useEffect(() => {
    reload();
  }, [reload]);

  useLayoutEffect(() => {
    mounted.current = true;
    previewRequest.current++;
    return () => {
      mounted.current = false;
    };
  }, [selectedRevisionId]);

  const handleSelect = useCallback(
    async (row: RevisionRow) => {
      if (pendingRestore || row.id === selectedRevisionId) return;
      const request = ++previewRequest.current;
      try {
        dispatch({ type: 'setError', error: null });
        const revision = await get(objectId, row.id);
        if (mounted.current && request === previewRequest.current) onPreview(revision);
      } catch {
        if (!mounted.current || request !== previewRequest.current) return;
        dispatch({
          type: 'setError',
          error: t(`${translationPrefix}.revisionHistory.loadFailed`, {
            defaultValue: 'Impossibile caricare le revisioni',
          }),
        });
      }
    },
    [get, objectId, onPreview, pendingRestore, selectedRevisionId, t, translationPrefix],
  );

  const handleRestore = async () => {
    if (!pendingRestore || disabled || restoreInFlight) return;
    setRestoreInFlight(true);
    try {
      const restored = await pendingRestore.restore(objectId, pendingRestore.revisionId);
      if (!mounted.current) return;
      onRestored(restored);
      setPendingRestore(null);
      await reload();
    } catch (error) {
      dispatch({
        type: 'setError',
        error:
          error instanceof Error && error.message
            ? error.message
            : t(`${translationPrefix}.revisionHistory.restoreFailed`, {
                defaultValue: 'Ripristino non riuscito',
              }),
      });
    } finally {
      setRestoreInFlight(false);
    }
  };

  const handleTitleUpdate = useCallback(
    async (title: string) => {
      if (!canEditTitle || !titleRow) return;
      setTitleInFlight(true);
      setTitleError(null);
      try {
        const updated = await updateTitle(
          objectId,
          titleRow.id,
          title.trim() || null,
          ...(compareTitle ? ([titleRow.title] as const) : ([] as const)),
        );
        dispatch({
          type: 'loaded',
          rows: state.rows.map((row) =>
            row.id === updated.id ? { ...row, title: updated.title } : row,
          ),
        });
        setTitleRow(null);
      } catch (error) {
        setTitleError(
          error instanceof Error && error.message
            ? error.message
            : t('revisionTitleDialog.saveFailed', {
                defaultValue: 'Impossibile aggiornare il titolo della revisione.',
              }),
        );
      } finally {
        setTitleInFlight(false);
      }
    },
    [canEditTitle, objectId, state.rows, t, titleRow, updateTitle, compareTitle],
  );

  const restoreButton = t(`${translationPrefix}.revisionHistory.restoreButton`, {
    defaultValue: 'Ripristina revisione',
  });
  const rows = state.rows.map((row) => ({ ...row, reason: 'update' as const }));
  return (
    <>
      <VersionHistoryPanel
        layout="inline"
        separateCurrent={separateCurrent}
        className={className}
        secondaryAction={
          secondaryAction && {
            ...secondaryAction,
            onClick: () => {
              previewRequest.current++;
              secondaryAction.onClick();
            },
          }
        }
        rows={rows}
        selectedVersionId={selectedRevisionId}
        isLoading={state.isLoading}
        error={state.error}
        locale={i18n.language}
        disabled={disabled}
        restoreInFlight={restoreInFlight}
        labels={{
          title: t(`${translationPrefix}.revisionHistory.title`, {
            defaultValue: 'Storico revisioni',
          }),
          empty: t(`${translationPrefix}.revisionHistory.empty`, {
            defaultValue: 'Nessuna revisione inviata',
          }),
          reasonRestore: '',
          reasonUpdate: t(`${translationPrefix}.revisionHistory.snapshot`, {
            defaultValue: 'Snapshot inviato',
          }),
          backToCurrent: t(`${translationPrefix}.revisionHistory.backToCurrent`, {
            defaultValue: 'Torna alla versione corrente',
          }),
          restoreButton,
          searchPlaceholder: t(`${translationPrefix}.revisionHistory.searchPlaceholder`, {
            defaultValue: 'Cerca revisione…',
          }),
          searchAriaLabel: t(`${translationPrefix}.revisionHistory.searchAriaLabel`, {
            defaultValue: 'Cerca nelle revisioni',
          }),
          noResults: t(`${translationPrefix}.revisionHistory.noResults`, {
            defaultValue: 'Nessuna revisione corrisponde alla ricerca',
          }),
          currentBadge: t(`${translationPrefix}.revisionHistory.currentBadge`, {
            defaultValue: 'Corrente',
          }),
          previewBadge: t(`${translationPrefix}.revisionHistory.previewBadge`, {
            defaultValue: 'Anteprima',
          }),
          editTitle: t('revisionTitleDialog.editAction', {
            defaultValue: 'Modifica titolo revisione',
          }),
          infoTooltip: t(`${translationPrefix}.revisionHistory.infoTooltip`, {
            defaultValue:
              'Snapshot immutabili creati all’invio. Lo storico dei salvataggi è disponibile dal link in basso.',
          }),
        }}
        onSelect={handleSelect}
        onEditTitle={
          canEditTitle
            ? (row) => {
                setTitleError(null);
                setTitleRow(row);
              }
            : undefined
        }
        onClearPreview={() => {
          previewRequest.current++;
          onClearPreview();
        }}
        onRestore={() => {
          if (!selectedRevisionId || disabled || restoreInFlight) return;
          previewRequest.current++;
          // Capture the restore callback too: it owns the displayed document version.
          setPendingRestore({ revisionId: selectedRevisionId, restore });
        }}
      />
      <RevisionTitleDialog
        open={canEditTitle && Boolean(titleRow)}
        initialTitle={titleRow?.title}
        isSaving={titleInFlight}
        error={titleError}
        onOpenChange={(open) => {
          if (!open && !titleInFlight) {
            setTitleError(null);
            setTitleRow(null);
          }
        }}
        onConfirm={(title) => void handleTitleUpdate(title)}
      />
      <DeleteConfirmModal
        isOpen={Boolean(pendingRestore)}
        isDeleting={restoreInFlight}
        onClose={() => {
          if (!restoreInFlight) setPendingRestore(null);
        }}
        onConfirm={handleRestore}
        zIndex={70}
        restoreLabel={confirmWithRestoreLabel ? restoreButton : undefined}
        title={t(`${translationPrefix}.revisionHistory.restoreConfirmTitle`, {
          defaultValue: 'Ripristinare la revisione?',
        })}
        description={t(`${translationPrefix}.revisionHistory.restoreConfirmDescription`, {
          defaultValue:
            'Il contenuto verrà ripristinato in bozza senza liberare il numero di revisione corrente.',
        })}
      />
    </>
  );
}
