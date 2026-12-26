import { clientOffersApi } from '@/services/api/clientOffers';
import type { ClientOffer, OfferRevision } from '@/types';
import { RevisionHistoryPanel } from '../shared/RevisionHistoryPanel';

type OfferRevisionApi = Pick<
  typeof clientOffersApi,
  'listRevisions' | 'getRevision' | 'updateRevisionTitle' | 'restoreRevision'
>;

export const OfferRevisionsPanel = (props: {
  offerId: string;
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
}) => (
  <RevisionHistoryPanel
    objectId={props.offerId}
    translationPrefix="clientOffers"
    confirmWithRestoreLabel
    selectedRevisionId={props.selectedRevisionId}
    list={(props.revisionApi ?? clientOffersApi).listRevisions}
    get={(props.revisionApi ?? clientOffersApi).getRevision}
    updateTitle={(props.revisionApi ?? clientOffersApi).updateRevisionTitle}
    restore={(props.revisionApi ?? clientOffersApi).restoreRevision}
    onPreview={props.onPreview}
    onClearPreview={props.onClearPreview}
    onRestored={props.onRestored}
    canEditTitle={props.canEditTitle}
    disabled={props.disabled}
    secondaryAction={props.secondaryAction}
    className={props.className}
  />
);
