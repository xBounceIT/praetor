import { clientOffersApi } from '@/services/api/clientOffers';
import type { ClientOffer, OfferRevision } from '@/types';
import { useSupplierIntent } from '../../hooks/useSupplierIntent';
import { RevisionHistoryPanel } from '../shared/RevisionHistoryPanel';

type OfferRevisionApi = Pick<
  typeof clientOffersApi,
  'listRevisions' | 'getRevision' | 'updateRevisionTitle' | 'restoreRevision'
>;

export const OfferRevisionsPanel = (props: {
  offerId: string;
  expectedUpdatedAt?: number;
  selectedRevisionId: string | null;
  onPreview: (revision: OfferRevision) => void;
  onClearPreview: () => void;
  onRestored: (offer: ClientOffer) => void;
  canEditTitle?: boolean;
  disabled?: boolean;
  revisionApi?: OfferRevisionApi;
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
      objectId={props.offerId}
      translationPrefix="clientOffers"
      separateCurrent
      confirmWithRestoreLabel
      selectedRevisionId={props.selectedRevisionId}
      list={(props.revisionApi ?? clientOffersApi).listRevisions}
      get={(props.revisionApi ?? clientOffersApi).getRevision}
      compareTitle
      updateTitle={async (id, rid, title, old) => {
        const intent = titleIntent.forInput([id, rid, title, old]);
        const value = await (props.revisionApi ?? clientOffersApi).updateRevisionTitle(
          id,
          rid,
          title,
          { ...intent, expectedTitle: old },
        );
        if (titleIntent.current(intent.key)) titleIntent.reset();
        return value;
      }}
      restore={(id, rid) =>
        (props.revisionApi ?? clientOffersApi).restoreRevision(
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
