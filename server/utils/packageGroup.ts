export const PACKAGE_MAX_PRODUCTS = 500;
export const PACKAGE_CODE_MAX_LENGTH = 50;
export const PACKAGE_CODE_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const PACKAGE_NOTES_MAX_LENGTH = 2000;

export type ProductPackage = {
  version?: string;
  id: string;
  name: string;
  packageCode?: string | null;
  notes?: string | null;
  items: { productId: string }[];
};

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

export const removedPackageGroupIdsSchema = {
  type: 'array',
  uniqueItems: true,
  items: { type: 'string', format: 'uuid' },
  description:
    'Instance IDs explicitly removed by this edit. An unacknowledged loss of a group returns 409.',
} as const;

type GroupedItem = { id?: string | null; packageGroup?: PackageGroup | null };

// Compare against the rows read under the document write lock. An old editor may
// submit a full item list without any of the groups that were added since it opened.
export function assertPackageReplacement(
  stored: readonly GroupedItem[],
  next: readonly GroupedItem[],
  body: unknown,
) {
  if (!stored.some((row) => row.packageGroup)) return;
  const removed = new Set((body as { removedPackageGroupIds?: string[] }).removedPackageGroupIds);
  const retained = new Set(next.map((row) => row.packageGroup?.instanceId));
  const nextById = new Map(next.map((row) => [row.id, row.packageGroup?.instanceId]));
  for (const row of stored) {
    const id = row.packageGroup?.instanceId;
    if (!id || removed.has(id)) continue;
    if (!retained.has(id) || (row.id && nextById.has(row.id) && nextById.get(row.id) !== id)) {
      throw Object.assign(
        new Error('Package lines have changed. Reload the document before saving.'),
        { statusCode: 409 },
      );
    }
  }
}
