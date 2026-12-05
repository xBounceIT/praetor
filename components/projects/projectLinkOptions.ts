import type { Client, ClientOffer, ClientsOrder } from '../../types';
import { formatDocumentCode } from '../../utils/document-code';

type ProjectOrder = Pick<ClientsOrder, 'id' | 'clientId' | 'clientName' | 'status'>;

export const formatProjectOrderId = (id: string) => `#${id.replace('co-', '')}`;

export const projectClientOptions = (
  clients: readonly Pick<Client, 'id' | 'name'>[],
  orders: readonly ProjectOrder[],
) => {
  const namesById = new Map(clients.map(({ id, name }) => [id, name]));
  for (const order of orders) {
    if (order.status === 'confirmed' && !namesById.has(order.clientId)) {
      namesById.set(order.clientId, order.clientName);
    }
  }
  return Array.from(namesById, ([id, name]) => ({ id, name }));
};

export const projectOrderOptions = (orders: ProjectOrder[], clientId: string, selectedId = '') =>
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
