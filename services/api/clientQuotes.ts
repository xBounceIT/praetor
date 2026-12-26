import type { SupplierQuoteIntent } from '../../hooks/useSupplierIntent';
import type {
  ClientOffer,
  Quote,
  QuoteMutation,
  QuoteRevision,
  QuoteVersion,
  QuoteVersionRow,
  RevisionRow,
  RevisionTitleUpdate,
} from '../../types';
import { fetchApi } from './client';
import { type CustomerIntent, precondition, intentHeaders } from './customerIntent';
import { normalizeQuote } from './normalizers';
import { encodePathSegment } from './path';

export type RollbackIntent = CustomerIntent & {
  candidateId: string;
  offerId: string;
  offerVersion: number;
};
export const clientQuotesApi = {
  list: (): Promise<Quote[]> =>
    fetchApi<Quote[]>('/sales/client-quotes').then((quotes) => quotes.map(normalizeQuote)),

  create: (quoteData: QuoteMutation, intent?: CustomerIntent): Promise<Quote> =>
    fetchApi<Quote>('/sales/client-quotes', {
      method: 'POST',
      ...intentHeaders(intent),
      body: JSON.stringify(quoteData),
    }).then(normalizeQuote),

  update: (id: string, updates: QuoteMutation, intent?: CustomerIntent): Promise<Quote> =>
    fetchApi<Quote>(`/sales/client-quotes/${encodePathSegment(id)}`, {
      method: 'PUT',
      ...intentHeaders(intent),
      body: JSON.stringify(updates),
    }).then(normalizeQuote),

  promote: (
    id: string,
    candidateId: string,
    intent?: CustomerIntent,
  ): Promise<{ quote: Quote; offer: ClientOffer }> =>
    fetchApi<{ quote: Quote; offer: ClientOffer }>(
      `/sales/client-quotes/${encodePathSegment(id)}/promote${precondition(intent)}`,
      {
        method: 'POST',
        ...intentHeaders(intent),
        body: JSON.stringify({ candidateId }),
      },
    ).then((result) => ({ ...result, quote: normalizeQuote(result.quote) })),

  rollbackPromotion: (id: string, intent?: RollbackIntent): Promise<Quote> => {
    const query = intent
      ? '?' +
        new URLSearchParams({
          expectedVersion: intent.version ?? '',
          candidateId: intent.candidateId,
          offerId: intent.offerId,
          offerVersion: String(intent.offerVersion),
        })
      : '';
    return fetchApi<Quote>(
      `/sales/client-quotes/${encodePathSegment(id)}/promotion/rollback${query}`,
      {
        ...intentHeaders(intent),
        method: 'POST',
      },
    ).then(normalizeQuote);
  },

  delete: (id: string, intent?: CustomerIntent): Promise<void> =>
    fetchApi(`/sales/client-quotes/${encodePathSegment(id)}` + precondition(intent), {
      method: 'DELETE',
      ...intentHeaders(intent),
    }),

  listVersions: (id: string): Promise<QuoteVersionRow[]> =>
    fetchApi<QuoteVersionRow[]>(`/sales/client-quotes/${encodePathSegment(id)}/versions`),

  getVersion: (id: string, versionId: string): Promise<QuoteVersion> =>
    fetchApi<QuoteVersion>(
      `/sales/client-quotes/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}`,
    ),

  restoreVersion: (id: string, versionId: string, intent?: CustomerIntent): Promise<Quote> =>
    fetchApi<Quote>(
      `/sales/client-quotes/${encodePathSegment(id)}/versions/${encodePathSegment(versionId)}/restore${precondition(intent)}`,
      { method: 'POST', ...intentHeaders(intent) },
    ).then(normalizeQuote),

  listRevisions: (id: string): Promise<RevisionRow[]> =>
    fetchApi<RevisionRow[]>(`/sales/client-quotes/${encodePathSegment(id)}/revisions`),

  getRevision: (id: string, revisionId: string): Promise<QuoteRevision> =>
    fetchApi<QuoteRevision>(
      `/sales/client-quotes/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}`,
    ),

  updateRevisionTitle: (
    id: string,
    revisionId: string,
    title: string | null,
    intent?: SupplierQuoteIntent,
  ): Promise<RevisionTitleUpdate> =>
    fetchApi<RevisionTitleUpdate>(
      `/sales/client-quotes/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}`,
      {
        method: 'PATCH',
        ...intentHeaders(intent),
        body: JSON.stringify({ title, expectedTitle: intent?.expectedTitle }),
      },
    ),

  restoreRevision: (id: string, revisionId: string, intent?: SupplierQuoteIntent): Promise<Quote> =>
    fetchApi<Quote>(
      `/sales/client-quotes/${encodePathSegment(id)}/revisions/${encodePathSegment(revisionId)}/restore` +
        (intent?.expectedUpdatedAt === undefined
          ? ''
          : '?expectedUpdatedAt=' + intent.expectedUpdatedAt),
      { method: 'POST', ...intentHeaders(intent) },
    ).then(normalizeQuote),
};
