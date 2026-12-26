import type React from 'react';
import api from '../../services/api';
import type { TimeEntry, TimeEntryDraft, User } from '../../types';
import { EntryIntents } from '../../utils/entryIntents';
import { toastError } from '../../utils/toast';

type TimeEntryUpdate = Partial<Omit<TimeEntry, 'version'>> & Pick<TimeEntry, 'version'>;

export type AddBulkResult = {
  created: TimeEntry[];
  failed: Array<{ error: unknown; entry: TimeEntryDraft }>;
};

const upsertEntriesById = (prev: TimeEntry[], next: TimeEntry[]): TimeEntry[] => {
  const byId = new Map(prev.map((entry) => [entry.id, entry]));
  for (const entry of next) {
    if ((byId.get(entry.id)?.version ?? 0) <= (entry.version ?? 0)) byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
};

export type EntryHandlersDeps = {
  currentUser: User | null;
  viewingUserId: string;
  setEntries: React.Dispatch<React.SetStateAction<TimeEntry[]>>;
};

// Invariant: callers MUST recreate these handlers whenever `currentUser` or
// `viewingUserId` change (see the `useMemo` deps in App.tsx). Each handler
// reads `currentUser` / `viewingUserId` synchronously BEFORE the first await
// (and `setEntries` after the await — that's safe because the setter
// reference is stable). There are no deferred callbacks (setTimeout /
// setInterval / detached promise chains), so as long as the factory is
// rebuilt when the user identity changes, the values are always fresh.
export const makeEntryHandlers = (deps: EntryHandlersDeps) => {
  const { currentUser, viewingUserId, setEntries } = deps;

  const intents = new EntryIntents();
  const add = async (newEntry: TimeEntryDraft, key?: string) => {
    if (!currentUser) return false;
    try {
      const targetUserId = viewingUserId || currentUser.id;
      const entry = await api.entries.create(
        {
          ...newEntry,
          userId: targetUserId,
        },
        key,
      );
      setEntries((prev) => upsertEntriesById(prev, [entry]));
      return true;
    } catch (err) {
      console.error('Failed to add entry:', err);
      toastError('Failed to add time entry');
      return false;
    }
  };

  const addBulk = async (
    newEntries: TimeEntryDraft[],
    options?: { silent?: boolean; keys?: string[] },
  ): Promise<AddBulkResult> => {
    if (!currentUser)
      return {
        created: [],
        failed: newEntries.map((entry) => ({ entry, error: new Error('Not signed in') })),
      };
    const targetUserId = viewingUserId || currentUser.id;
    const created: TimeEntry[] = [];
    const failures: Array<{ error: unknown; entry: TimeEntryDraft }> = [];

    // Same-owner writes serialize on the user row. Keep each outcome tied to its draft.
    for (const [index, entry] of newEntries.entries()) {
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- These writes are intentionally serialized to avoid same-user transaction conflicts.
        const createdEntry = await api.entries.create(
          {
            ...entry,
            userId: targetUserId,
          },
          options?.keys?.[index],
        );
        created.push(createdEntry);
      } catch (err) {
        failures.push({ error: err, entry });
        console.error('Failed to add bulk entry:', err);
      }
    }

    if (created.length > 0) {
      setEntries((prev) => upsertEntriesById(prev, created));
    }

    if (failures.length > 0 && !options?.silent) {
      toastError('Failed to add some time entries');
    }

    return { created, failed: failures };
  };

  const remove = async (id: string, version?: number) => {
    const slot = 'delete:' + id;
    const key = intents.key(slot, { version });
    try {
      await api.entries.delete(id, version, key);
      intents.acknowledge(slot, key);
      setEntries((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      console.error('Failed to delete entry:', err);
      throw err;
    }
  };

  const update = async (id: string, updates: TimeEntryUpdate) => {
    try {
      const slot = 'update:' + id;
      const key = intents.key(slot, updates);
      const updated = await api.entries.update(id, updates, key);
      intents.acknowledge(slot, key);
      setEntries((prev) =>
        prev.map((e) => (e.id === id && (e.version ?? 0) <= (updated.version ?? 0) ? updated : e)),
      );
    } catch (err) {
      console.error('Failed to update entry:', err);
      throw err;
    }
  };

  return { add, addBulk, delete: remove, update };
};
