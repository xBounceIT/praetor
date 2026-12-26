import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import type { PublicSsoProvider } from '../../types';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { installI18nMock } from '../helpers/i18n';

installI18nMock();

const user = { id: 'u1', name: 'Test User' };
const login = mock(async (_email: string, _password: string) => ({}));
const me = mock(async () => user);
const providers = mock(async (): Promise<PublicSsoProvider[]> => []);
const sso = mock(async (_providerId: string) => {});

mock.module('../../services/api', () => ({
  default: {
    auth: {
      login: (...args: Parameters<typeof login>) => login(...args),
      me: () => me(),
      listProviders: () => providers(),
      signInWithSso: (id: string) => sso(id),
    },
  },
  ApiError: ApiErrorStub,
}));

const Login = (await import('../../components/Login')).default;

beforeEach(() => {
  login.mockReset();
  login.mockResolvedValue({});
  me.mockReset();
  me.mockResolvedValue(user);
  providers.mockReset();
  providers.mockResolvedValue([]);
  sso.mockClear();
});

const submit = () => {
  fireEvent.change(screen.getByLabelText('common:labels.email'), {
    target: { value: 'user@praetor.test' },
  });
  fireEvent.change(screen.getByLabelText('common:labels.password'), {
    target: { value: 'fixture password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'auth:login.signIn' }));
};

test('signs in with email and obtains the permission-bearing Praetor user', async () => {
  const onLogin = mock();
  render(<Login onLogin={onLogin} />);
  submit();
  await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user));
  expect(login).toHaveBeenCalledWith('user@praetor.test', 'fixture password');
  expect(me).toHaveBeenCalledTimes(1);
});

test('shows a configured provider and starts its sign-in flow', async () => {
  providers.mockResolvedValue([{ id: 'fixture', protocol: 'saml', name: 'Example IdP' }]);
  render(<Login onLogin={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: /Example IdP/ }));
  expect(sso).toHaveBeenCalledWith('fixture');
});

test('shows credential errors without setting the active user', async () => {
  login.mockRejectedValue(new ApiErrorStub('Invalid email or password', 401));
  const onLogin = mock();
  render(<Login onLogin={onLogin} />);
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'auth:login.errors.invalidCredentials',
  );
  expect(screen.queryByText('Invalid email or password')).toBeNull();
  expect(onLogin).not.toHaveBeenCalled();
});

const configured: PublicSsoProvider[] = [
  { id: 'one', name: 'First', protocol: 'oidc' },
  { id: 'two', name: 'Second', protocol: 'saml', autoRedirect: true },
];

afterEach(() => {
  window.sessionStorage.removeItem('praetor.ssoReturnHash');
  window.history.replaceState(null, '', '/');
});

test('automatically starts exactly the selected provider once in Strict Mode', async () => {
  providers.mockResolvedValue(configured);
  render(
    <StrictMode>
      <Login onLogin={() => {}} allowAutoSso ssoReturnHash="#/crm/clients" />
    </StrictMode>,
  );
  await waitFor(() => expect(sso).toHaveBeenCalledWith('two'));
  expect(sso).toHaveBeenCalledTimes(1);
  expect(window.sessionStorage.getItem('praetor.ssoReturnHash')).toBe('#/crm/clients');
});

test('keeps the normal sign-in controls when automatic sign-in is suppressed', async () => {
  providers.mockResolvedValue(configured);
  render(<Login onLogin={() => {}} />);
  await screen.findByRole('button', { name: 'Second' });
  expect(sso).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  expect(sso).toHaveBeenCalledWith('one');
});

test('a cancelled callback shows a generic error without restarting sign-in', async () => {
  window.history.replaceState(null, '', '/?ssoError=1&error=denied&error_description=private');
  providers.mockResolvedValue(configured);
  render(
    <StrictMode>
      <Login onLogin={() => {}} allowAutoSso />
    </StrictMode>,
  );
  await screen.findByRole('button', { name: 'Second' });
  await screen.findByText('auth:admin.sso.loginErrors.generic');
  expect(window.location.search).toBe('');
  expect(sso).not.toHaveBeenCalled();
});

test('failed automatic sign-in permits a manual retry', async () => {
  providers.mockResolvedValue(configured);
  sso.mockRejectedValueOnce(new Error('private'));
  render(<Login onLogin={() => {}} allowAutoSso />);
  await screen.findByText('auth:admin.sso.loginErrors.generic');
  expect(sso).toHaveBeenCalledTimes(1);
  expect(window.sessionStorage.getItem('praetor.ssoReturnHash')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  expect(sso).toHaveBeenLastCalledWith('one');
});

test('links each visible sign-in label to the corresponding control', async () => {
  await act(async () => {
    render(<Login onLogin={() => {}} />);
  });
  for (const name of ['email', 'password']) {
    const label = screen.getByText('common:labels.' + name, { selector: 'label' });
    const input = screen.getByLabelText('common:labels.' + name);
    expect(input.id).toBeTruthy();
    expect(label).toHaveAttribute('for', input.id);
  }
});
