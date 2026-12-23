import { expect, test } from 'bun:test';
import {
  allowsLocalBootstrapPassword,
  isValidPassword,
  readAuthConfig,
} from '../../auth/config.ts';

const production = {
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://praetor.example.test',
  BETTER_AUTH_SECRET: 'synthetic-only-A5a5-session-secret-kJ99812',
};

test('the sample bootstrap password is restricted to explicit development on loopback', () => {
  for (const NODE_ENV of [
    undefined,
    '',
    'production',
    'test',
    'staging',
    'Development',
    'developement',
  ]) {
    expect(
      allowsLocalBootstrapPassword({
        NODE_ENV,
        BETTER_AUTH_URL: 'http://localhost:3000',
        PRAETOR_COMPOSE_BIND_ADDRESS: '127.0.0.1',
      }),
    ).toBe(false);
  }
  const development = { NODE_ENV: 'development' };
  expect(allowsLocalBootstrapPassword(development)).toBe(false);
  expect(
    allowsLocalBootstrapPassword({
      ...development,
      APP_BIND_ADDRESS: '127.0.0.1',
      LISTEN_HOST: '0.0.0.0',
    }),
  ).toBe(false);
  expect(allowsLocalBootstrapPassword({ ...development, LISTEN_HOST: '::1' })).toBe(true);
  expect(
    allowsLocalBootstrapPassword({ ...development, PRAETOR_COMPOSE_BIND_ADDRESS: '127.0.0.1' }),
  ).toBe(true);
  expect(
    allowsLocalBootstrapPassword({ ...development, PRAETOR_COMPOSE_BIND_ADDRESS: '0.0.0.0' }),
  ).toBe(false);
  expect(
    allowsLocalBootstrapPassword({
      NODE_ENV: 'development',
      BETTER_AUTH_URL: 'https://example.test',
      PRAETOR_COMPOSE_BIND_ADDRESS: '127.0.0.1',
    }),
  ).toBe(false);
});

test('local passwords can be short but must be nonblank, within the limit and non-default', () => {
  for (const password of ['x', 'a'.repeat(11), 'a'.repeat(128)]) {
    expect(isValidPassword(password)).toBe(true);
  }
  for (const password of [
    undefined,
    '',
    '   ',
    'a'.repeat(129),
    'password',
    'change-me-strong-admin-password',
  ]) {
    expect(isValidPassword(password)).toBe(false);
  }
});

test('requires an HTTPS browser origin and secure cookies in production', () => {
  expect(readAuthConfig(production)).toMatchObject({
    origin: 'https://praetor.example.test',
    secureCookies: true,
    sessionMaxSeconds: 28800,
  });
  expect(() =>
    readAuthConfig({ ...production, BETTER_AUTH_URL: 'http://127.0.0.1:3000' }),
  ).toThrow();
  expect(() =>
    readAuthConfig({ ...production, BETTER_AUTH_URL: 'https://praetor.example.test/path' }),
  ).toThrow();
  expect(() => readAuthConfig({ ...production, BETTER_AUTH_SECRET: '' })).toThrow(
    'BETTER_AUTH_SECRET',
  );
  expect(isValidPassword('change-me-strong-admin-password')).toBe(false);
});

const developmentHttp = {
  ...production,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://praetor.example.test:3000',
};

test('development accepts one explicit HTTP origin without enabling the sample password', () => {
  expect(
    readAuthConfig({ ...developmentHttp, BETTER_AUTH_URL: ' http://Praetor.example.test:3000/ ' }),
  ).toMatchObject({ origin: developmentHttp.BETTER_AUTH_URL, secureCookies: false });
  expect(allowsLocalBootstrapPassword({ ...developmentHttp, LISTEN_HOST: '127.0.0.1' })).toBe(
    false,
  );
  expect(readAuthConfig({ ...production, NODE_ENV: 'development' }).secureCookies).toBe(true);
});

test('only explicit development allows HTTP outside loopback', () => {
  for (const NODE_ENV of ['production', 'test', 'staging', 'Development', '', undefined]) {
    expect(() => readAuthConfig({ ...developmentHttp, NODE_ENV })).toThrow('BETTER_AUTH_URL');
  }
  const loopback = 'http://127.0.0.1:3000';
  expect(readAuthConfig({ NODE_ENV: 'test', BETTER_AUTH_URL: loopback })).toMatchObject({
    origin: loopback,
    secureCookies: false,
  });
});

test.each([
  'ftp://praetor.example.test',
  'http:invalid',
  'http://user:pass@praetor.example.test',
  'http://praetor.example.test/path',
  'http://praetor.example.test?query',
  'http://praetor.example.test#fragment',
  'http://*.example.test',
  'http://%2A.example.test',
])('development rejects non-origin or wildcard BETTER_AUTH_URL %s', (BETTER_AUTH_URL) => {
  expect(() => readAuthConfig({ ...developmentHttp, BETTER_AUTH_URL })).toThrow('BETTER_AUTH_URL');
});

test('accepts fixed OIDC and SAML configurations and rejects inconsistent provider input', () => {
  const oidc = {
    id: 'corporate',
    name: 'Corporate',
    protocol: 'oidc' as const,
    domain: 'auth.example.test',
    issuer: 'https://auth.example.test',
    authorizationEndpoint: 'https://auth.example.test/authorize',
    tokenEndpoint: 'https://auth.example.test/token',
    jwksEndpoint: 'https://auth.example.test/jwks',
    clientId: 'fixture',
    clientSecret: 'synthetic-only',
  };
  const saml = {
    id: 'partners',
    name: 'Partners',
    protocol: 'saml' as const,
    domain: 'partners.example.test',
    issuer: 'urn:test:partners',
    entryPoint: 'https://partners.example.test/signin',
    certificate: '-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----',
    emailAttribute: 'email',
  };
  const redirectId = (enabled?: string, id?: string, providers: unknown[] = [oidc, saml]) =>
    readAuthConfig({
      ...production,
      BETTER_AUTH_SSO_PROVIDERS: JSON.stringify(providers),
      BETTER_AUTH_SSO_AUTO_REDIRECT: enabled,
      BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID: id,
    }).autoRedirectProviderId;
  expect(redirectId()).toBeUndefined();
  expect(redirectId(undefined, oidc.id)).toBeUndefined();
  expect(redirectId('false', oidc.id)).toBeUndefined();
  expect(redirectId('yes', saml.id)).toBeUndefined();
  expect(redirectId('true', oidc.id)).toBe(oidc.id);
  expect(redirectId('true', saml.id)).toBe(saml.id);
  expect(redirectId('true', oidc.id, [])).toBeUndefined();
  for (const id of [undefined, '', 'missing', 'Corporate', 'https://other.example.test']) {
    expect(redirectId('true', id)).toBeUndefined();
  }
  expect(() => redirectId('true', oidc.id, [oidc, oidc])).toThrow('duplicate provider');

  const readProviders = (providers: unknown[]) =>
    readAuthConfig({
      ...production,
      BETTER_AUTH_SSO_PROVIDERS: JSON.stringify(providers),
    }).providers;
  expect(readProviders([oidc, saml])).toEqual([oidc, saml]);
  expect(readProviders([{ ...oidc, bindOnFirstLogin: true }])).toEqual([
    { ...oidc, bindOnFirstLogin: true },
  ]);
  expect(() => readProviders([{ ...oidc, bindOnFirstLogin: 'true' }])).toThrow('invalid');
  expect(() => readProviders([{ ...saml, bindOnFirstLogin: true }])).toThrow('invalid');
  expect(readProviders([{ ...oidc, trustPrivateEndpoints: true }])).toEqual([
    { ...oidc, trustPrivateEndpoints: true },
  ]);
  expect(() => readProviders([{ ...oidc, trustPrivateEndpoints: 'true' }])).toThrow('invalid');
  expect(() => readProviders([{ ...saml, trustPrivateEndpoints: true }])).toThrow('invalid');
  expect(() => readProviders([oidc, oidc])).toThrow('duplicate provider');
  expect(() =>
    readProviders([{ ...oidc, tokenEndpoint: 'http://auth.example.test/token' }]),
  ).toThrow('HTTPS');
  expect(() =>
    readAuthConfig({
      ...developmentHttp,
      BETTER_AUTH_SSO_PROVIDERS: JSON.stringify([{ ...oidc, issuer: 'http://auth.example.test' }]),
    }),
  ).toThrow('BETTER_AUTH_SSO_PROVIDERS requires HTTPS');
  expect(() => readProviders([{ ...saml, callbackUrl: 'https://other.example.test' }])).toThrow(
    'invalid',
  );
});
