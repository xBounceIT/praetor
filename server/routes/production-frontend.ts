import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import compress from '@fastify/compress';
import staticFiles from '@fastify/static';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';

const spaRoute = { schema: { hide: true } };

const productionFrontend: FastifyPluginAsync<{ root: string }> = async (fastify, options) => {
  const root = resolve(options.root);
  await Promise.all(
    ['index.html', 'docs/index.html', 'docs/frontend/index.html'].map(async (entry) => {
      const file = join(root, entry);
      if (!(await stat(file)).isFile()) {
        throw new Error(`Production frontend entry is not a file: ${file}`);
      }
      await access(file, constants.R_OK);
    }),
  );

  await fastify.register(compress, {
    encodings: ['gzip'],
    globalDecompression: false,
    threshold: 512,
  });
  const cache = {
    cacheControl: false,
    setHeaders(reply: FastifyReply, file: string) {
      const path = relative(root, file);
      // Only generated, fingerprinted assets get a cache lifetime across releases.
      const fingerprinted = /^(?:assets\/.+-[\w-]{8}|docs\/_astro\/.+\.[\w-]{8})\.[^.]+$/.test(
        path,
      );
      reply.header('Vary', 'Accept-Encoding');
      reply.header(
        'Cache-Control',
        fingerprinted ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  };
  await fastify.register(staticFiles, {
    ...cache,
    root,
    wildcard: false,
    globIgnore: ['api', 'api/**', 'docs/**'],
  });
  await fastify.register(staticFiles, {
    ...cache,
    root: join(root, 'docs'),
    prefix: '/docs',
    redirect: true,
    decorateReply: false,
  });

  for (const path of ['/docs/api', '/docs/api/']) {
    fastify.get(path, spaRoute, (_request, reply) => reply.sendFile('index.html'));
  }

  fastify.get<{ Params: { '*': string } }>('/*', spaRoute, (request, reply) => {
    const segments = request.params['*'].split('/');
    if (
      ['api', 'assets', 'docs'].includes(segments[0]) ||
      segments.some((part) => part.includes('.'))
    ) {
      return reply.callNotFound();
    }
    return reply.sendFile('index.html');
  });
};

export default productionFrontend;
