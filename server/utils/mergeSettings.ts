// Merge only fields the editor changed. A repeated write of the same value is
// harmless, but two distinct edits to one field require a fresh decision.
export function mergeSettings<T extends object>(
  current: T,
  expected: T,
  submitted: T,
  fields: readonly (keyof T)[],
): T | undefined {
  const merged = { ...current };
  for (const field of fields) {
    if (submitted[field] === expected[field]) continue;
    if (current[field] !== expected[field] && current[field] !== submitted[field]) return undefined;
    if (submitted[field] === undefined) delete merged[field];
    else merged[field] = submitted[field];
  }
  return merged;
}

export const CODE_FIELDS = ['prefix', 'template', 'sequencePadding'] as const;
