const API_BASE = import.meta.env.VITE_API_URL || '/api';

// Without this, a hung server (no TCP reset) leaves the UI on a spinner forever.
const DEFAULT_TIMEOUT_MS = 30_000;

let sessionExpiry: number | null = null;
let absoluteExpiry: number | null = null;
let sessionGeneration = 0;
let sessionRotation: Promise<unknown> | undefined;
export const getAbsoluteSessionExpiry = () => absoluteExpiry;
export const getSessionExpiry = () => sessionExpiry;
export const clearSessionExpiry = () => {
  sessionExpiry = null;
  absoluteExpiry = null;
  sessionGeneration += 1;
};

/** @hidden */
export const rotateSession = async <T>(request: () => Promise<T>) => {
  const generation = sessionGeneration;
  const rotation = request().then((result) => {
    if (generation === sessionGeneration) sessionGeneration += 1;
    return result;
  });
  sessionRotation = rotation;
  try {
    return await rotation;
  } finally {
    if (sessionRotation === rotation) sessionRotation = undefined;
  }
};

const updateSessionExpiry = (response: Response) => {
  const absolute = Number(response.headers.get('x-session-expires-at'));
  const idle = Number(response.headers.get('x-session-idle-expires-at'));
  if (absolute > 0 && idle > 0) {
    const next = Math.min(absolute, idle);
    if (next === sessionExpiry && absolute === absoluteExpiry) return;
    absoluteExpiry = absolute;
    sessionExpiry = next;
    window.dispatchEvent(new Event('praetor-session-expiry'));
  }
};

export const getApiBase = () => API_BASE;

// Error thrown by the API client. Carries the HTTP status so callers can
// distinguish auth rejections (401/403) from transient failures (network
// errors -> status 0, 5xx, etc).
export class ApiError extends Error {
  public readonly status: number;
  public readonly isNetworkError: boolean;
  public readonly errorCode?: string;

  constructor(message: string, status: number, isNetworkError = false, errorCode?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.errorCode = errorCode;
  }
}

export interface FetchApiOptions extends RequestInit {
  // Override the default 30s request timeout. `null` disables it — use for endpoints
  // that may legitimately take longer (e.g. AI completions) and that supply their
  // own AbortSignal for cancellation.
  timeoutMs?: number | null;
}

const checkResponse = async (response: Response, generation: number) => {
  if (response.ok) {
    if (generation === sessionGeneration) updateSessionExpiry(response);
    return;
  }

  const error = await response.json().catch(() => ({ error: 'Request failed' }));
  const code = typeof error?.errorCode === 'string' ? error.errorCode : undefined;
  const sessionEndCode = code ?? (response.status === 401 ? 'session_revoked' : undefined);
  if (sessionEndCode === 'session_revoked' && generation === sessionGeneration && sessionRotation) {
    // Rotation can revoke the old cookie before the browser has received its replacement.
    await sessionRotation.catch(() => undefined);
  }
  if (
    generation === sessionGeneration &&
    sessionExpiry !== null &&
    (sessionEndCode === 'session_expired' ||
      sessionEndCode === 'session_revoked' ||
      sessionEndCode === 'account_disabled')
  ) {
    window.dispatchEvent(new CustomEvent('praetor-session-ended', { detail: sessionEndCode }));
  }
  throw new ApiError(
    error?.message || error?.error || `HTTP ${response.status}`,
    response.status,
    false,
    code,
  );
};

export const fetchApi = async <T>(endpoint: string, options: FetchApiOptions = {}): Promise<T> => {
  const generation = sessionGeneration;
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: callerSignal, ...fetchOptions } = options;

  const headers: HeadersInit = {
    ...(fetchOptions.body && !(fetchOptions.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...fetchOptions.headers,
  };

  const timeoutSignal = timeoutMs == null ? null : AbortSignal.timeout(timeoutMs);
  let signal: AbortSignal | undefined;
  if (timeoutSignal && callerSignal) {
    signal = AbortSignal.any([callerSignal, timeoutSignal]);
  } else {
    signal = timeoutSignal ?? callerSignal ?? undefined;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...fetchOptions,
      headers,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('Request timed out', 0, true);
    }
    const message = err instanceof Error ? err.message : 'Network request failed';
    throw new ApiError(message, 0, true);
  }

  await checkResponse(response, generation);

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
};

export const fetchApiStream = async (
  endpoint: string,
  options: RequestInit = {},
): Promise<Response> => {
  const generation = sessionGeneration;
  const headers: HeadersInit = {
    ...options.headers,
  };

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network request failed';
    throw new ApiError(message, 0, true);
  }

  await checkResponse(response, generation);
  return response;
};
