import { supplierQuotesApi } from '@/services/api/supplierQuotes';
import type { SupplierQuote, SupplierQuoteRevision } from '@/types';
import { useSupplierIntent } from '../../hooks/useSupplierIntent';
import { RevisionHistoryPanel } from '../shared/RevisionHistoryPanel';

export const SupplierQuoteRevisionsPanel = (props: {
  quoteId: string;
  expectedUpdatedAt?: number;
  selectedRevisionId: string | null;
  onPreview: (revision: SupplierQuoteRevision) => void;
  onClearPreview: () => void;
  onRestored: (quote: SupplierQuote) => void;
  canEditTitle?: boolean;
  disabled?: boolean;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}) => {
  const titleIntent = useSupplierIntent(),
    restoreIntent = useSupplierIntent();
  return (
    <RevisionHistoryPanel
      objectId={props.quoteId}
      translationPrefix="supplierQuotes"
      separateCurrent
      compareTitle
      selectedRevisionId={props.selectedRevisionId}
      list={supplierQuotesApi.listRevisions}
      get={supplierQuotesApi.getRevision}
      updateTitle={async (id, rid, title, old) => {
        const intent = titleIntent.forInput([id, rid, title, old]);
        const updated = await supplierQuotesApi.updateRevisionTitle(id, rid, title, {
          ...intent,
          expectedTitle: old,
        });
        if (titleIntent.current(intent.key)) titleIntent.reset();
        return updated;
      }}
      restore={(id, rid) =>
        supplierQuotesApi.restoreRevision(
          id,
          rid,
          restoreIntent.forInput([id, rid], props.expectedUpdatedAt),
        )
      }
      onPreview={props.onPreview}
      onClearPreview={props.onClearPreview}
      onRestored={props.onRestored}
      canEditTitle={props.canEditTitle}
      disabled={props.disabled}
      secondaryAction={props.secondaryAction}
      className={props.className}
    />
  );
};
