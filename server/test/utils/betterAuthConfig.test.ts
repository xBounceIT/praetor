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

test('uses one configured browser origin and requires secure cookies outside loopback', () => {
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
  const readProviders = (providers: unknown[]) =>
    readAuthConfig({
      ...production,
      BETTER_AUTH_SSO_PROVIDERS: JSON.stringify(providers),
    }).providers;
  expect(readProviders([oidc, saml])).toEqual([oidc, saml]);
  expect(readProviders([{ ...oidc, trustPrivateEndpoints: true }])).toEqual([
    { ...oidc, trustPrivateEndpoints: true },
  ]);
  expect(() => readProviders([{ ...oidc, trustPrivateEndpoints: 'true' }])).toThrow('invalid');
  expect(() => readProviders([{ ...saml, trustPrivateEndpoints: true }])).toThrow('invalid');
  expect(() => readProviders([oidc, oidc])).toThrow('duplicate provider');
  expect(() =>
    readProviders([{ ...oidc, tokenEndpoint: 'http://auth.example.test/token' }]),
  ).toThrow('HTTPS');
  expect(() => readProviders([{ ...saml, callbackUrl: 'https://other.example.test' }])).toThrow(
    'invalid',
  );
});
