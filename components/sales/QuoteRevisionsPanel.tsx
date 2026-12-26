import { clientQuotesApi } from '@/services/api/clientQuotes';
import type { Quote, QuoteRevision } from '@/types';
import { useSupplierIntent } from '../../hooks/useSupplierIntent';
import { RevisionHistoryPanel } from '../shared/RevisionHistoryPanel';

export const QuoteRevisionsPanel = (props: {
  quoteId: string;
  expectedUpdatedAt?: number;
  selectedRevisionId: string | null;
  onPreview: (revision: QuoteRevision) => void;
  onClearPreview: () => void;
  onRestored: (quote: Quote) => void;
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
      translationPrefix="clientQuotes"
      selectedRevisionId={props.selectedRevisionId}
      list={clientQuotesApi.listRevisions}
      get={clientQuotesApi.getRevision}
      confirmWithRestoreLabel
      compareTitle
      updateTitle={async (id, rid, title, old) => {
        const intent = titleIntent.forInput([id, rid, title, old]);
        const value = await clientQuotesApi.updateRevisionTitle(id, rid, title, {
          ...intent,
          expectedTitle: old,
        });
        if (titleIntent.current(intent.key)) titleIntent.reset();
        return value;
      }}
      restore={(id, rid) =>
        clientQuotesApi.restoreRevision(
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
