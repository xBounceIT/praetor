import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { buildResponse } from '../helpers/fetchMock';

const originalFetch = globalThis.fetch;
const fetchMock = mock(async (_input: unknown, _init?: unknown): Promise<unknown> =>
  buildResponse({ status: 204 }),
);
globalThis.fetch = fetchMock as unknown as typeof fetch;

const {
  fetchApi,
  fetchApiStream,
  clearSessionExpiry,
  getSessionExpiry,
  getAbsoluteSessionExpiry,
  rotateSession,
} = await import('../../services/api/client');

beforeEach(() => {
  fetchMock.mockReset();
  clearSessionExpiry();
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe('services/api/client', () => {
  describe('fetchApi', () => {
    test('successful JSON response is parsed and returned', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({ status: 200, json: () => ({ hello: 'world' }) }),
      );

      const result = await fetchApi<{ hello: string }>('/things');
      expect(result).toEqual({ hello: 'world' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    test('returns empty object for 204 responses without parsing JSON', async () => {
      fetchMock.mockImplementationOnce(async () => buildResponse({ status: 204 }));

      const result = await fetchApi<Record<string, unknown>>('/empty');
      expect(result).toEqual({});
    });

    test('reports the earlier server session expiry without storing a credential', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({
          status: 200,
          headers: { 'x-session-expires-at': '3000', 'x-session-idle-expires-at': '2000' },
          json: () => ({}),
        }),
      );
      await fetchApi('/auth/me');
      expect(getSessionExpiry()).toBe(2000);
      expect(getAbsoluteSessionExpiry()).toBe(3000);
      fetchMock.mockResolvedValueOnce(
        buildResponse({
          status: 204,
          headers: { 'x-session-expires-at': '3000', 'x-session-idle-expires-at': '4000' },
        }),
      );
      await fetchApi('/auth/activity');
      expect(getSessionExpiry()).toBe(getAbsoluteSessionExpiry());
      clearSessionExpiry();
      expect(getAbsoluteSessionExpiry()).toBeNull();
      expect(localStorage.getItem('praetor_auth_token')).toBeNull();
    });

    test('reports revocation for the current browser session from both API clients', async () => {
      fetchMock.mockResolvedValueOnce(
        buildResponse({
          status: 204,
          headers: { 'x-session-expires-at': '3000', 'x-session-idle-expires-at': '2000' },
        }),
      );
      await fetchApi('/auth/activity');

      const onSessionEnded = mock();
      window.addEventListener('praetor-session-ended', onSessionEnded);
      try {
        for (const request of [fetchApi, fetchApiStream]) {
          fetchMock.mockResolvedValueOnce(
            buildResponse({ status: 401, json: () => ({ errorCode: 'session_revoked' }) }),
          );
          await expect(request('/protected')).rejects.toMatchObject({
            status: 401,
            errorCode: 'session_revoked',
          });
        }
        expect(onSessionEnded).toHaveBeenCalledTimes(2);
      } finally {
        window.removeEventListener('praetor-session-ended', onSessionEnded);
      }
    });

    test('ignores a revocation response from a previous browser session', async () => {
      const sessionResponse = buildResponse({
        status: 204,
        headers: { 'x-session-expires-at': '3000', 'x-session-idle-expires-at': '2000' },
      });
      fetchMock.mockResolvedValueOnce(sessionResponse);
      await fetchApi('/auth/activity');

      const previousResponse = Promise.withResolvers<unknown>();
      fetchMock.mockReturnValueOnce(previousResponse.promise);
      const pendingRequest = fetchApi('/protected');
      clearSessionExpiry();
      fetchMock.mockResolvedValueOnce(sessionResponse);
      await fetchApi('/auth/activity');

      const onSessionEnded = mock();
      window.addEventListener('praetor-session-ended', onSessionEnded);
      try {
        previousResponse.resolve(
          buildResponse({ status: 401, json: () => ({ errorCode: 'session_revoked' }) }),
        );
        await expect(pendingRequest).rejects.toMatchObject({ status: 401 });
        expect(onSessionEnded).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('praetor-session-ended', onSessionEnded);
      }
    });

    test('waits for password rotation before reporting a revoked request', async () => {
      fetchMock.mockResolvedValueOnce(
        buildResponse({
          status: 204,
          headers: { 'x-session-expires-at': '3000', 'x-session-idle-expires-at': '2000' },
        }),
      );
      await fetchApi('/auth/activity');

      const onSessionEnded = mock();
      window.addEventListener('praetor-session-ended', onSessionEnded);
      try {
        for (const succeeds of [true, false]) {
          const replacement = Promise.withResolvers<void>();
          const rotation = rotateSession(() => replacement.promise);
          const rotationResult = rotation.catch((error: unknown) => error);
          fetchMock.mockResolvedValueOnce(
            buildResponse({ status: 401, json: () => ({ errorCode: 'session_revoked' }) }),
          );
          const revoked = fetchApi('/protected').catch((error: unknown) => error);
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(onSessionEnded).not.toHaveBeenCalled();

          if (succeeds) replacement.resolve();
          else replacement.reject(new Error('Password change failed'));
          await rotationResult;
          expect(await revoked).toMatchObject({ status: 401 });
          expect(onSessionEnded).toHaveBeenCalledTimes(succeeds ? 0 : 1);
        }
      } finally {
        window.removeEventListener('praetor-session-ended', onSessionEnded);
      }
    });

    test('omits Authorization header when no token is set', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const headers = (init as { headers: Record<string, string> }).headers;
        expect(headers.Authorization).toBeUndefined();
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/public');
    });

    test('sets Content-Type=application/json automatically when a body is present', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const headers = (init as { headers: Record<string, string> }).headers;
        expect(headers['Content-Type']).toBe('application/json');
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/post', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    });

    test('does not set Content-Type when no body is provided', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const headers = (init as { headers: Record<string, string> }).headers;
        expect(headers['Content-Type']).toBeUndefined();
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/get');
    });

    test('error response with body.message throws Error with that message', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({ status: 400, json: () => ({ message: 'Bad input' }) }),
      );
      await expect(fetchApi('/bad')).rejects.toThrow('Bad input');
    });

    test('error response with body.error throws Error with that message', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({ status: 422, json: () => ({ error: 'validation failed' }) }),
      );
      await expect(fetchApi('/v')).rejects.toThrow('validation failed');
    });

    test('error response with unparseable JSON falls back to "Request failed"', async () => {
      // When response.json() rejects, the implementation defaults the parsed
      // payload to `{ error: 'Request failed' }`.
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({
          status: 500,
          json: () => Promise.reject(new Error('not json')),
        }),
      );
      await expect(fetchApi('/crash')).rejects.toThrow('Request failed');
    });

    test('error response with empty body falls back to "HTTP <status>"', async () => {
      // When the parsed body has neither `message` nor `error`, the implementation
      // throws `HTTP <status>`.
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({ status: 503, json: () => ({}) }),
      );
      await expect(fetchApi('/crash')).rejects.toThrow('HTTP 503');
    });

    test('network error from fetch propagates to caller', async () => {
      fetchMock.mockImplementationOnce(async () => {
        throw new TypeError('Failed to fetch');
      });
      await expect(fetchApi('/down')).rejects.toThrow('Failed to fetch');
    });

    test('passes an AbortSignal to fetch so requests time out instead of hanging forever', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const sig = (init as { signal?: AbortSignal }).signal;
        expect(sig).toBeInstanceOf(AbortSignal);
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/with-timeout');
    });

    test('maps a fetch TimeoutError to ApiError "Request timed out"', async () => {
      fetchMock.mockImplementationOnce(async () => {
        throw new DOMException('timed out', 'TimeoutError');
      });
      await expect(fetchApi('/slow')).rejects.toMatchObject({
        name: 'ApiError',
        status: 0,
        isNetworkError: true,
        message: 'Request timed out',
      });
    });

    test('combines caller-provided signal with the timeout signal', async () => {
      const callerController = new AbortController();
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const sig = (init as { signal: AbortSignal }).signal;
        expect(sig.aborted).toBe(false);
        callerController.abort(new DOMException('caller cancelled', 'AbortError'));
        expect(sig.aborted).toBe(true);
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/cancellable', { signal: callerController.signal });
    });

    test('timeoutMs: null disables the timeout and forwards only the caller signal', async () => {
      const callerController = new AbortController();
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const sig = (init as { signal: AbortSignal | undefined }).signal;
        expect(sig).toBe(callerController.signal);
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/long', { signal: callerController.signal, timeoutMs: null });
    });

    test('timeoutMs: null with no caller signal leaves signal undefined', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const sig = (init as { signal: AbortSignal | undefined }).signal;
        expect(sig).toBeUndefined();
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/long', { timeoutMs: null });
    });

    test('timeoutMs is not forwarded to fetch', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        expect((init as Record<string, unknown>).timeoutMs).toBeUndefined();
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/x', { timeoutMs: 5000 });
    });

    test('caller can override headers via options.headers', async () => {
      fetchMock.mockImplementationOnce(async (_input: unknown, init: unknown) => {
        const headers = (init as { headers: Record<string, string> }).headers;
        expect(headers['X-Custom']).toBe('yes');
        return buildResponse({ status: 200, json: () => ({}) });
      });
      await fetchApi('/custom', { headers: { 'X-Custom': 'yes' } });
    });
  });

  describe('fetchApiStream', () => {
    test('returns the raw Response without parsing the body', async () => {
      const fakeResponse = buildResponse({ status: 200, json: () => ({ wont: 'parse' }) });
      fetchMock.mockImplementationOnce(async () => fakeResponse);

      const result = await fetchApiStream('/stream');
      expect(result).toBe(fakeResponse as never);
    });

    test('throws ApiError carrying the HTTP status on non-ok stream responses', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({ status: 500, json: () => ({ message: 'boom' }) }),
      );
      await expect(fetchApiStream('/bad-stream')).rejects.toMatchObject({
        name: 'ApiError',
        status: 500,
        message: 'boom',
      });
    });

    test('non-ok stream with unparseable body falls back to "Request failed"', async () => {
      fetchMock.mockImplementationOnce(async () =>
        buildResponse({
          status: 503,
          json: () => Promise.reject(new Error('not json')),
        }),
      );
      await expect(fetchApiStream('/crash-stream')).rejects.toThrow('Request failed');
    });

    test('network error from fetch surfaces as ApiError with isNetworkError=true', async () => {
      fetchMock.mockImplementationOnce(async () => {
        throw new TypeError('Failed to fetch');
      });
      await expect(fetchApiStream('/down-stream')).rejects.toMatchObject({
        name: 'ApiError',
        status: 0,
        isNetworkError: true,
      });
    });
  });
});
