import { expect, test } from 'bun:test';
import crm from '../../locales/it/crm.json';
import sales from '../../locales/it/sales.json';

test('Italian daily rates use Giorno regardless of the line quantity', () => {
  expect(crm.internalListing.days).toBe('Giorno');
  for (const labels of [sales.clientQuotes, sales.supplierQuotes]) {
    expect(labels.day).toBe('Giorno');
    expect(labels.days).toBe('Giorno');
  }
});
