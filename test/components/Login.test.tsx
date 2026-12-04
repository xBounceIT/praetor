import { beforeEach, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiErrorStub } from '../helpers/apiErrorStub';
import { installI18nMock } from '../helpers/i18n';

installI18nMock();

const user = { id: 'u1', name: 'Test User' };
const login = mock(async (_email: string, _password: string) => ({ twoFactorRequired: false }));
const me = mock(async () => user);
const providers = mock(
  async (): Promise<Array<{ id: string; protocol: 'oidc' | 'saml'; name: string }>> => [],
);
const sso = mock(async (_providerId: string) => {});
const verify = mock(async (_code: string, _backup: boolean) => {});

mock.module('../../services/api', () => ({
  default: {
    auth: {
      login: (...args: Parameters<typeof login>) => login(...args),
      me: () => me(),
      listProviders: () => providers(),
      signInWithSso: (id: string) => sso(id),
      verifyTwoFactor: (code: string, backup: boolean) => verify(code, backup),
    },
  },
  ApiError: ApiErrorStub,
}));

const Login = (await import('../../components/Login')).default;

beforeEach(() => {
  login.mockReset();
  login.mockResolvedValue({ twoFactorRequired: false });
  me.mockReset();
  me.mockResolvedValue(user);
  providers.mockReset();
  providers.mockResolvedValue([]);
  sso.mockClear();
  verify.mockClear();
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

test('keeps the user signed out during a Better Auth second-factor challenge', async () => {
  login.mockResolvedValue({ twoFactorRequired: true });
  const onLogin = mock();
  render(<Login onLogin={onLogin} />);
  submit();
  await screen.findByText('totpChallenge.title');
  expect(onLogin).not.toHaveBeenCalled();
  expect(me).not.toHaveBeenCalled();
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
  await screen.findByText('Invalid email or password');
  expect(onLogin).not.toHaveBeenCalled();
});
