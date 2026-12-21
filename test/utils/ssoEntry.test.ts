import { afterEach, expect, test } from 'bun:test';
import { clearSsoEntry, readSsoEntry, rememberSsoEntry } from '../../utils/ssoEntry';

const views = ['crm/clients', 'sales/supplier-quotes'] as const;
afterEach(() => {
  clearSsoEntry();
  window.history.replaceState(null, '', '/');
});

test('round-trips only the canonical application view and filter, never a URL', () => {
  window.history.replaceState(
    null,
    '',
    '/?redirect=https://other.test/#/suppliers/quotes?filterId=A%26B&next=external',
  );
  const entry = readSsoEntry(views);
  expect(entry.allowAutoSso).toBe(true);
  expect(entry.returnHash).toBe('#/sales/supplier-quotes?filterId=A%26B');
  expect(rememberSsoEntry(entry.returnHash)).toBe(true);
  window.history.replaceState(null, '', '/');
  const callback = readSsoEntry(views);
  expect(callback.view).toEqual({ path: 'sales/supplier-quotes', filterId: 'A&B' });
  expect(callback.allowAutoSso).toBe(false);
  clearSsoEntry();
  expect(readSsoEntry(views).view.path).toBe('');
});

test('manual login and a return with no deep link never restart automatic SSO', () => {
  window.history.replaceState(null, '', '/#/login');
  expect(readSsoEntry(views).allowAutoSso).toBe(false);
  window.history.replaceState(null, '', '/');
  expect(rememberSsoEntry('')).toBe(true);
  expect(readSsoEntry(views).allowAutoSso).toBe(false);
  clearSsoEntry();
  expect(readSsoEntry(views).allowAutoSso).toBe(true);
});

test('an explicit destination takes priority over an interrupted attempt', () => {
  rememberSsoEntry('#/sales/supplier-quotes');
  window.history.replaceState(null, '', '/#/crm/clients');
  expect(readSsoEntry(views).view.path).toBe('crm/clients');
});

test.each(['#//other.test', '#/https://other.test', '#/unknown', '#/javascript:alert(1)'])(
  'does not preserve an unrecognized destination %s',
  (hash) => {
    window.history.replaceState(null, '', '/' + hash);
    expect(readSsoEntry(views).returnHash).toBe('');
  },
);
