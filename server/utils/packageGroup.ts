// A document owns these values. Resolving a snapshot never reads the live catalog.
export type PackageGroup = { instanceId: string; name: string; collapsed: boolean };

export const packageNameSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 150,
  pattern: '^(?![\\s\\S]*\\x00)\\s*\\S',
} as const;

export const packageGroupSchema = {
  type: 'object',
  nullable: true,
  additionalProperties: false,
  properties: {
    instanceId: { type: 'string', format: 'uuid' },
    name: packageNameSchema,
    collapsed: { type: 'boolean' },
  },
  required: ['instanceId', 'name', 'collapsed'],
} as const;

export const samePackageGroup = (a?: PackageGroup | null, b?: PackageGroup | null) =>
  a?.instanceId === b?.instanceId && a?.name === b?.name && a?.collapsed === b?.collapsed;

export function validPackageGroups(items: readonly unknown[]) {
  const groups = new Map<string, PackageGroup>();
  for (const row of items) {
    const group = (row as { packageGroup?: PackageGroup | null })?.packageGroup;
    if (group == null) continue;
    const previous = groups.get(group.instanceId);
    if (previous && !samePackageGroup(group, previous)) return false;
    groups.set(group.instanceId, group);
  }
  return true;
}

// For linked document creation only. A matching source row can be retained once.
// The caller supplies only sources that the document writer is authorized to read.
export function inheritPackageGroups<
  T extends { id?: string | null; packageGroup?: PackageGroup | null },
>(items: T[], sources: readonly { id: string; packageGroup?: PackageGroup | null }[]): T[] {
  const groups = new Map(sources.filter((s) => s.packageGroup).map((s) => [s.id, s.packageGroup]));
  if (!groups.size) return items;
  return items.map((item) => {
    if (!item.id || !groups.has(item.id)) return item;
    const packageGroup = groups.get(item.id);
    groups.delete(item.id);
    return item.packageGroup === undefined ? { ...item, packageGroup } : item;
  });
}
