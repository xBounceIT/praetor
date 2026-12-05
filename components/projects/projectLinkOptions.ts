import type { ClientOffer, ClientsOrder } from '../../types';
import { formatDocumentCode } from '../../utils/document-code';

export const formatProjectOrderId = (id: string) => `#${id.replace('co-', '')}`;

export const projectOrderOptions = (
  orders: Pick<ClientsOrder, 'id' | 'clientId' | 'clientName' | 'status'>[],
  clientId: string,
  selectedId = '',
) =>
  orders.flatMap((order) =>
    clientId &&
    order.clientId === clientId &&
    (order.status === 'confirmed' || order.id === selectedId)
      ? [
          {
            id: order.id,
            name: `${order.clientName} - ${formatProjectOrderId(order.id)}`,
            disabled: order.status !== 'confirmed',
          },
        ]
      : [],
  );

export const projectOfferOptions = (
  offers: Pick<ClientOffer, 'id' | 'clientId' | 'clientName' | 'status' | 'revisionCode'>[],
  clientId: string,
  selectedId: string,
  noneLabel: string,
) => [
  { id: '', name: noneLabel },
  ...offers.flatMap((offer) =>
    clientId &&
    offer.clientId === clientId &&
    (offer.status === 'sent' || offer.status === 'accepted' || offer.id === selectedId)
      ? [
          {
            id: offer.id,
            name: `${offer.clientName} - ${formatDocumentCode(offer.id, offer.revisionCode)}`,
          },
        ]
      : [],
  ),
];
