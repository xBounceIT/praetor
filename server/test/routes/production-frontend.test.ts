import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.ts';

const shell = '<html>Praetor application</html>';
const script = 'console.log("an asset");\n'.repeat(100);
const guide = '<html>User guide</html>';
let root: string;
let app: FastifyInstance;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'praetor-static-'));
  for (const dir of ['assets', 'docs/en/guide', 'api']) {
    await mkdir(join(root, dir), { recursive: true });
  }
  await Promise.all([
    writeFile(join(root, 'index.html'), shell),
    writeFile(join(root, 'assets/app-abc12345.js'), script),
    writeFile(join(root, 'docs/index.html'), guide),
    writeFile(join(root, 'docs/en/guide/index.html'), guide),
    writeFile(join(root, 'api/unregistered.txt'), 'static fixture'),
  ]);
  app = await buildApp({ staticRoot: root });
});

afterAll(async () => {
  await app?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

test('keeps API responses on Fastify, including misses within the API prefix', async () => {
  const health = await app.inject('/api/health');
  expect(health.statusCode).toBe(200);
  expect(health.json().status).toBe('ok');
  for (const url of ['/api', '/api/unknown', '/api/unregistered.txt']) {
    const response = await app.inject(url);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ statusCode: 404 });
  }
});

test('keeps frontend and documentation requests out of the API rate limit', async () => {
  const before = await app.inject('/api/auth/providers');
  expect(before.statusCode).toBe(200);
  expect(before.headers['x-ratelimit-limit']).toBeDefined();
  expect(before.headers['x-ratelimit-remaining']).toBeDefined();

  for (const url of [
    '/',
    '/projects/deep-link',
    '/assets/app-abc12345.js',
    '/docs/',
    '/docs/api',
  ]) {
    const response = await app.inject(url);
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-ratelimit-limit']).toBeUndefined();
  }

  const after = await app.inject('/api/auth/providers');
  expect(after.statusCode).toBe(200);
  expect(Number(after.headers['x-ratelimit-remaining'])).toBe(
    Number(before.headers['x-ratelimit-remaining']) - 1,
  );
});

test('requires a complete static build', async () => {
  await expect(buildApp({ staticRoot: join(root, 'absent') })).rejects.toThrow('index.html');
});

test('rejects a documentation directory in place of its built entry file', async () => {
  const incompleteRoot = await mkdtemp(join(tmpdir(), 'praetor-static-incomplete-'));
  try {
    await mkdir(join(incompleteRoot, 'docs/index.html'), { recursive: true });
    await writeFile(join(incompleteRoot, 'index.html'), shell);
    await expect(buildApp({ staticRoot: incompleteRoot })).rejects.toThrow('docs/index.html');
  } finally {
    await rm(incompleteRoot, { recursive: true, force: true });
  }
});

test('loads SPA routes and both documentation surfaces', async () => {
  for (const url of ['/', '/projects/deep-link', '/docs/api', '/docs/api/']) {
    const response = await app.inject(url);
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(shell);
    expect(response.headers['cache-control']).toBe('no-cache');
  }

  const redirect = await app.inject('/docs/en/guide?section=first');
  expect(redirect.statusCode).toBe(301);
  expect(redirect.headers.location).toBe('/docs/en/guide/?section=first');
  expect((await app.inject('/docs/en/guide/')).body).toBe(guide);

  for (const url of [
    '/missing.js',
    '/assets/missing',
    '/docs/en/missing/',
    '/docs/frontend/index.html',
  ]) {
    expect((await app.inject(url)).statusCode).toBe(404);
  }
  expect((await app.inject({ method: 'POST', url: '/projects/deep-link' })).statusCode).toBe(404);
});

test('serves compressed assets with safe caching and revalidates the shell', async () => {
  const url = '/assets/app-abc12345.js';
  const asset = await app.inject({ url, headers: { 'accept-encoding': 'gzip' } });
  expect(asset.statusCode).toBe(200);
  expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(asset.headers['content-encoding']).toBe('gzip');
  expect(asset.headers.vary?.toString().toLowerCase()).toContain('accept-encoding');
  expect(gunzipSync(asset.rawPayload).toString()).toBe(script);

  const identity = await app.inject(url);
  expect(identity.body).toBe(script);
  expect(identity.headers.vary?.toString().toLowerCase()).toContain('accept-encoding');
  expect((await app.inject('/docs/en/guide/')).headers['cache-control']).toBe('no-cache');

  const head = await app.inject({ url: '/', method: 'HEAD' });
  expect(head.statusCode).toBe(200);
  expect(head.body).toBe('');
  expect(head.headers.etag).toBeDefined();
  const conditional = await app.inject({
    url: '/',
    headers: { 'if-none-match': head.headers.etag },
  });
  expect(conditional.statusCode).toBe(304);
  expect(conditional.headers['cache-control']).toBe('no-cache');
});

const published = await Bun.file(new URL('../../../docs/api/openapi.json', import.meta.url)).json();

test('Swagger UI publishes the current Fastify operations and schemas', async () => {
  await app.ready();
  const paths = app.swagger().paths ?? {};
  expect(Object.keys(published.paths).sort()).toEqual(Object.keys(paths).sort());
  for (const [path, methods] of Object.entries(paths)) {
    expect(published.paths[path], path).toEqual(methods);
  }
});

test('client updates accept an optional, non-nullable code', () => {
  const { requestBody } = published.paths['/api/clients/{id}'].put;
  const { schema } = requestBody.content['application/json'];
  expect(schema.properties.clientCode.type).toBe('string');
  expect(schema.properties.clientCode.nullable).not.toBe(true);
  expect(schema.required ?? []).not.toContain('clientCode');
});

test.each(['clients', 'suppliers'])(
  'bulk %s keeps row validation optional in OpenAPI',
  (resource) => {
    const { requestBody } = published.paths[`/api/${resource}/bulk`].post;
    const { schema } = requestBody.content['application/json'];
    expect(schema.required).toContain(resource);
    expect(schema.properties[resource].items.required).toBeUndefined();
  },
);
