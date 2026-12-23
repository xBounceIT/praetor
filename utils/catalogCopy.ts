function nextCopyValue(
  source: string,
  existing: Set<string>,
  limit: number,
  suffix: (index: number) => string,
) {
  const base = Array.from(source.trim());
  for (let index = 1; ; index++) {
    const ending = suffix(index);
    const value =
      base
        .slice(0, limit - ending.length)
        .join('')
        .trimEnd() + ending;
    if (!existing.has(value.toLowerCase())) return value;
  }
}

export function copyName(name: string, rows: { name: string }[], limit: number, label: string) {
  const names = new Set(rows.map((row) => row.name.trim().toLowerCase()));
  return nextCopyValue(name, names, limit, (n) => (n === 1 ? ` (${label})` : ` (${label} ${n})`));
}

export function copyCatalogCode(code: string, existing: (string | null | undefined)[]) {
  if (!/^[a-zA-Z0-9_-]+$/.test(code)) return '';
  const codes = new Set(existing.map((value) => value?.toLowerCase() ?? ''));
  return nextCopyValue(code, codes, 50, (n) => (n === 1 ? '-COPY' : `-COPY-${n}`));
}
