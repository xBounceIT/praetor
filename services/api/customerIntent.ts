import { createBrowserUuid } from '../../utils/browserUuid';

export type CustomerIntent = { key: string; version?: string };
export const precondition = (intent?: CustomerIntent) =>
  intent?.version ? '?expectedVersion=' + encodeURIComponent(intent.version) : '';
export const intentHeaders = (intent?: CustomerIntent) =>
  intent ? { headers: { 'Idempotency-Key': intent.key } } : {};

// A draft object survives retries. Editing a field or opening a fresh form produces a new draft.
// Separate buttons on the same immutable row are separate intents.
export function customerActions<T = void>() {
  const owners = new WeakMap<
    object,
    Map<string, { intent: CustomerIntent; pending?: Promise<T | void> }>
  >();
  return (
    owner: object,
    action: string,
    version: string | undefined,
    submit: (intent: CustomerIntent) => void | Promise<T | void>,
  ) => {
    let actions = owners.get(owner);
    if (!actions) {
      actions = new Map();
      owners.set(owner, actions);
    }
    const entry = actions.get(action) ?? {
      intent: { key: createBrowserUuid(), version },
      pending: undefined,
    };
    if (entry.pending) return entry.pending;
    actions.set(action, entry);
    const run = async () => {
      const result = await submit(entry.intent);
      actions.delete(action);
      return result;
    };
    entry.pending = run().finally(() => {
      entry.pending = undefined;
    });
    return entry.pending;
  };
}
