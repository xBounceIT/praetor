import type { FastifyRequest } from 'fastify';
import { authConfiguration } from './betterAuth.ts';

export const authHeaders = (request: FastifyRequest) => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  headers.delete('authorization');
  headers.delete('content-length');
  headers.set('x-praetor-client-ip', request.ip);
  return headers;
};

export const hasTrustedOrigin = (request: FastifyRequest) =>
  request.headers.origin === authConfiguration().origin;
