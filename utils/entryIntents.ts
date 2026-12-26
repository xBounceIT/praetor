import { createBrowserUuid } from './browserUuid';

// The caller owns a slot per form, cell or duplicate date. Only an unchanged,
// unacknowledged submission can reuse a key. Identical rows in other slots are independent.
export class EntryIntents {
  private readonly pending = new Map<string, { payload: string; key: string }>();

  key(slot: string, input: unknown) {
    const payload = JSON.stringify(input);
    const prior = this.pending.get(slot);
    if (prior?.payload === payload) return prior.key;
    const key = createBrowserUuid();
    this.pending.set(slot, { payload, key });
    return key;
  }

  acknowledge(slot: string, key: string) {
    if (this.pending.get(slot)?.key === key) this.pending.delete(slot);
  }
}
