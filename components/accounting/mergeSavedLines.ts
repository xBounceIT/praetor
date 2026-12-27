import { createLineItemIndexResolver } from '../../utils/lineItemIndex';

// A replacement returns new IDs in submitted order. The live draft may already
// have reordered, removed or added lines, so match it by the pre-save ID.
export function mergeSavedLines<T extends { id: string }>(
  submitted: T[],
  current: T[],
  saved: T[],
  keepEdits: (item: T, stored: T) => T,
): T[] {
  if (current === submitted) return saved;
  const indexOf = createLineItemIndexResolver(submitted);
  return current.map((item) => {
    const index = indexOf(item);
    const original = submitted[index];
    const stored = saved[index];
    if (!stored) return item;
    return item === original ? stored : keepEdits(item, stored);
  });
}
