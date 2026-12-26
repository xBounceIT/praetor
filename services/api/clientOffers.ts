import type { SupplierQuoteIntent } from '../../hooks/useSupplierIntent';
import type {
  ClientOffer,
  ClientOfferUpdateResult,
  OfferRevision,
  OfferVersion,
  OfferVersionRow,
  RevisionRow,
  RevisionTitleUpdate,
} from '../../types';
import { fetchApi } from './client';
import { type CustomerIntent, precondition, intentHeaders } from './customerIntent';
import { normalizeClientOffer } from './normalizers';
import { encodePathSegment } from './path';

export const clientOffersApi = {
  list: (): Promise<ClientOffer[]> =>
    fetchApi<ClientOffer[]>('/sales/client-offers').then((offers) =>
      offers.map(normalizeClientOffer),
    ),

  create: (offerData: Partial<ClientOffer>, intent?: CustomerIntent): Promise<ClientOffer> =>
    fetchApi<ClientOffer>('/sales/client-offers' + precondition(intent), {
      method: 'POST',
      ...intentHeaders(intent),
      body: JSON.stringify(offerData),
    }).then(normalizeClientOffer),

  update: (
    id: string,
    updates: Partial<ClientOffer>,
    intent?: CustomerIntent,
  ): Promise<ClientOfferUpdateResult> =>
    fetchApi<ClientOfferUpdateResult>(`/sales/client-offers/${encodePathSegment(id)}`, {
      method: 'PUT',
      ...intentHeaders(intent),
      body: JSON.stringify(updates),
    }).then(normalizeClientOffer),

  revertToDraft: (id: string, reason?: string, intent?: CustomerIntent): Promise<ClientOffer> =>
    fetchApi<ClientOffer>(
      `/sales/client-offers/${encodePathSegment(id)}/revert-to-draft` + precondition(intent),
      {
        method: 'POST',
        ...intentHeaders(intent),
        body: JSON.stringify(reason ? { reason } : {}),
      },
    ).then(normalizeClientOffer),

  delete: (id: string, intent?: CustomerIntent): Promise<void> =>
    fetchApi(`/sales/client-offers/${encodePathSegment(id)}` + precondition(intent), {
      method: 'DELETE',
      ...intentHeaders(intent),
    }),

  listVersions: (id: string): Promise<OfferVersionRow[]> =>
    fetchApi<OfferVersionRow[]>(`/sales/client-offers/${encodePathSegment(id)}/versions`),

  getVersion: (id: string, versionId: string): Promise<OfferVersion> =>
    fetchApi<OfferVersion>(
      `/sales/client-offers/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}`,
    ),

  restoreVersion: (id: string, versionId: string, intent?: CustomerIntent): Promise<ClientOffer> =>
    fetchApi<ClientOffer>(
      `/sales/client-offers/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}/restore${precondition(intent)}`,
      { method: 'POST', ...intentHeaders(intent) },
    ).then(normalizeClientOffer),

  listRevisions: (id: string): Promise<RevisionRow[]> =>
    fetchApi<RevisionRow[]>(`/sales/client-offers/${encodePathSegment(id)}/revisions`),

  getRevision: (id: string, revisionId: string): Promise<OfferRevision> =>
    fetchApi<OfferRevision>(
      `/sales/client-offers/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}`,
    ),

  updateRevisionTitle: (
    id: string,
    revisionId: string,
    title: string | null,
    intent?: SupplierQuoteIntent,
  ): Promise<RevisionTitleUpdate> =>
    fetchApi<RevisionTitleUpdate>(
      `/sales/client-offers/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}`,
      {
        method: 'PATCH',
        ...intentHeaders(intent),
        body: JSON.stringify({ title, expectedTitle: intent?.expectedTitle }),
      },
    ),

  restoreRevision: (
    id: string,
    revisionId: string,
    intent?: SupplierQuoteIntent,
  ): Promise<ClientOffer> =>
    fetchApi<ClientOffer>(
      `/sales/client-offers/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}/restore` +
        (intent?.expectedUpdatedAt === undefined
          ? ''
          : '?expectedUpdatedAt=' + intent.expectedUpdatedAt),
      { method: 'POST', ...intentHeaders(intent) },
    ).then(normalizeClientOffer),
};
