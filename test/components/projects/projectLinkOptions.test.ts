import { expect, test } from 'bun:test';
import {
  projectClientOptions,
  projectOfferOptions,
  projectOrderOptions,
} from '../../../components/projects/projectLinkOptions';
import type { ClientOffer, ClientsOrder } from '../../../types';

const order = (id: string, clientId: string, status: ClientsOrder['status']) => ({
  id,
  clientId,
  clientName: clientId,
  status,
});

const offer = (id: string, clientId: string, status: ClientOffer['status']) => ({
  id,
  clientId,
  clientName: clientId,
  status,
});

test('job customer options retain CRM labels and add distinct customers from confirmed orders', () => {
  const clients = [
    { id: 'a', name: 'Amber CRM' },
    { id: 'empty', name: 'No orders' },
  ];
  const orders = [
    order('a-confirmed', 'a', 'confirmed'),
    order('b-confirmed', 'b', 'confirmed'),
    order('b-extra', 'b', 'confirmed'),
    order('c-draft', 'c', 'draft'),
  ];

  expect(projectClientOptions(clients, orders)).toEqual([...clients, { id: 'b', name: 'b' }]);
  expect(projectClientOptions(clients, [])).toEqual(clients);
});

test('job order options require the customer and keep confirmed-only eligibility', () => {
  const orders = [
    order('a-confirmed', 'a', 'confirmed'),
    order('a-draft', 'a', 'draft'),
    order('b-confirmed', 'b', 'confirmed'),
  ];
  expect(projectOrderOptions(orders, '')).toEqual([]);
  expect(projectOrderOptions(orders, 'a').map(({ id }) => id)).toEqual(['a-confirmed']);
  expect(projectOrderOptions(orders, 'b', 'a-confirmed').map(({ id }) => id)).toEqual([
    'b-confirmed',
  ]);
  expect(projectOrderOptions(orders, 'a', 'a-draft')).toContainEqual({
    id: 'a-draft',
    name: 'a - #a-draft',
    disabled: true,
  });
});

test('job offers keep an existing compatible link and never expose another customer', () => {
  const offers = [
    offer('a-sent', 'a', 'sent'),
    offer('a-denied', 'a', 'denied'),
    offer('b-accepted', 'b', 'accepted'),
  ];
  const ids = (clientId: string, selected: string) =>
    projectOfferOptions(offers, clientId, selected, 'No offer').map(({ id }) => id);
  expect(ids('', 'a-denied')).toEqual(['']);
  expect(ids('a', '')).toEqual(['', 'a-sent']);
  expect(ids('a', 'a-denied')).toEqual(['', 'a-sent', 'a-denied']);
  expect(ids('b', 'a-denied')).toEqual(['', 'b-accepted']);
});
