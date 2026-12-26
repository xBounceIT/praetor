import type { TimeEntry, TimeEntryDraft } from '../../types';
import { fetchApi } from './client';
import { normalizeTimeEntry } from './normalizers';

export type EntriesPage = {
  entries: TimeEntry[];
  nextCursor: string | null;
};

export type EntriesCursorPosition = { createdAt: number; id: string };

// Mirror of server/repositories/entriesRepo.ts:encodeCursor. The server emits
// base64url(JSON({createdAt: µs-text, id})); we only need ms-precision here
// for "is this entry inside the page's coverage window" comparisons (the id
// tiebreaker handles same-ms collisions).
//
// `created_at::text` from a Postgres TIMESTAMP (without time zone) has no
// zone marker (e.g. `2026-05-16 10:32:45.123456`). pg-node parses TIMESTAMP
// columns as UTC server-side, so each entry's `createdAt` in the payload is
// UTC ms-since-epoch. The cursor text MUST be parsed in the same domain —
// `new Date(cursorText)` alone would interpret a no-zone string as local
// time and shift the window boundary by the browser's UTC offset, dropping
// or keeping the wrong rows.
export const decodeEntriesCursor = (raw: string | null): EntriesCursorPosition | null => {
  if (!raw) return null;
  try {
    const padded = raw.length % 4 === 0 ? raw : raw + '='.repeat(4 - (raw.length % 4));
    const json = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    const parsed: unknown = JSON.parse(json);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as { createdAt?: unknown }).createdAt === 'string' &&
      typeof (parsed as { id?: unknown }).id === 'string'
    ) {
      const c = parsed as { createdAt: string; id: string };
      const hasZone = /Z$|[+-]\d{2}(?::?\d{2})?$/.test(c.createdAt);
      const isoLike = c.createdAt.replace(' ', 'T') + (hasZone ? '' : 'Z');
      const ms = new Date(isoLike).getTime();
      if (Number.isFinite(ms)) return { createdAt: ms, id: c.id };
    }
  } catch {
    // fallthrough - corrupt/foreign cursor is treated as "no info"
  }
  return null;
};

export type GenerateRecurringResponse = {
  replayed?: boolean;
  generated: TimeEntry[];
  generatedCount: number;
  skippedExistingCount: number;
  range: { fromDate: string; toDate: string };
};

type CreateTimeEntryInput = TimeEntryDraft & { userId?: string };
type UpdateTimeEntryInput = Partial<Omit<TimeEntry, 'version'>> & Pick<TimeEntry, 'version'>;

const intentHeaders = (key?: string) => (key ? { 'Idempotency-Key': key } : undefined);
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const entriesApi = {
  listPage: async (
    options: {
      userId?: string;
      projectId?: string;
      cursor?: string | null;
      limit?: number;
      fromDate?: string;
      toDate?: string;
      purpose?: 'ril' | 'project';
      signal?: AbortSignal;
    } = {},
  ): Promise<EntriesPage> => {
    const params = new URLSearchParams();
    if (options.userId) params.set('userId', options.userId);
    if (options.projectId) params.set('projectId', options.projectId);
    params.set('limit', String(options.limit ?? 500));
    if (options.cursor) params.set('cursor', options.cursor);
    if (options.fromDate) params.set('fromDate', options.fromDate);
    if (options.toDate) params.set('toDate', options.toDate);
    if (options.purpose) params.set('purpose', options.purpose);
    const page = await fetchApi<EntriesPage>(`/entries?${params.toString()}`, {
      signal: options.signal,
    });
    return { entries: page.entries.map(normalizeTimeEntry), nextCursor: page.nextCursor };
  },

  create: (entry: CreateTimeEntryInput, key?: string): Promise<TimeEntry> =>
    fetchApi<TimeEntry>('/entries', {
      method: 'POST',
      headers: intentHeaders(key),
      body: JSON.stringify(entry),
    }).then(normalizeTimeEntry),

  update: (id: string, updates: UpdateTimeEntryInput, key?: string): Promise<TimeEntry> =>
    fetchApi<TimeEntry>(`/entries/${id}`, {
      method: 'PUT',
      headers: intentHeaders(key),
      body: JSON.stringify(updates),
    }).then(normalizeTimeEntry),

  delete: (id: string, version?: number, key?: string): Promise<void> =>
    fetchApi(`/entries/${id}${version === undefined ? '' : '?version=' + version}`, {
      method: 'DELETE',
      headers: intentHeaders(key),
    }),

  prepareStop: (taskId: string, entry?: Pick<TimeEntry, 'id' | 'version'>) => {
    const query = new URLSearchParams({ timeZone: browserTimeZone() });
    if (entry) {
      query.set('entryId', entry.id);
      query.set('version', String(entry.version));
    }
    return fetchApi<{ revision: string }>(
      '/entries/recurring/stop/' + encodeURIComponent(taskId) + '?' + query,
    );
  },
  stopRecurring: (
    taskId: string,
    action: 'stop' | 'delete_future' | 'delete_all',
    revision: string,
    key: string,
  ) =>
    fetchApi<void>('/entries/recurring/stop', {
      method: 'POST',
      headers: intentHeaders(key),
      body: JSON.stringify({ taskId, action, revision, timeZone: browserTimeZone() }),
    }),

  bulkDelete: (
    projectId: string,
    task: string,
    options?: { taskId?: string; futureOnly?: boolean; placeholderOnly?: boolean },
  ): Promise<void> => {
    const params = new URLSearchParams({ projectId, task });
    if (options?.taskId) params.set('taskId', options.taskId);
    if (options?.futureOnly) {
      params.set('futureOnly', 'true');
      params.set('timeZone', browserTimeZone());
    }
    if (options?.placeholderOnly) params.append('placeholderOnly', 'true');
    return fetchApi(`/entries?${params.toString()}`, { method: 'DELETE' });
  },

  /**
   * Materialize recurring task templates into placeholder time entries server-side.
   * Idempotent: re-running with the same window does not create duplicates.
   */
  generateRecurring: async (
    input: {
      fromDate: string;
      toDate: string;
      userId?: string;
      taskId?: string;
    },
    key?: string,
  ): Promise<GenerateRecurringResponse> => {
    const result = await fetchApi<GenerateRecurringResponse>(
      input.taskId ? '/entries/recurring/refresh' : '/entries/recurring/generate',
      {
        method: 'POST',
        body: JSON.stringify(input),
        headers: intentHeaders(key),
      },
    );
    return { ...result, generated: result.generated.map(normalizeTimeEntry) };
  },
};
