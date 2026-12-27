import { eq, sql } from 'drizzle-orm';
import { type DbExecutor, runAtomically, db } from '../db/drizzle.ts';
import { revisionCodeTemplate } from '../db/schema/revisions.ts';
import { CODE_FIELDS, mergeSettings } from '../utils/mergeSettings.ts';
import {
  DEFAULT_REVISION_CODE_TEMPLATE,
  validateRevisionCodeTemplate,
  type RevisionCodeTemplate,
} from '../utils/revision-codes.ts';

export const get = async (exec: DbExecutor = db): Promise<RevisionCodeTemplate> => {
  const rows = await exec
    .select()
    .from(revisionCodeTemplate)
    .where(eq(revisionCodeTemplate.id, 'default'))
    .limit(1);
  return rows[0]
    ? {
        prefix: rows[0].prefix,
        template: rows[0].template,
        sequencePadding: rows[0].sequencePadding,
      }
    : DEFAULT_REVISION_CODE_TEMPLATE;
};

export const upsert = async (
  config: RevisionCodeTemplate,
  exec: DbExecutor = db,
): Promise<RevisionCodeTemplate> => {
  await exec
    .insert(revisionCodeTemplate)
    .values({ id: 'default', ...config })
    .onConflictDoUpdate({
      target: revisionCodeTemplate.id,
      set: {
        prefix: config.prefix,
        template: config.template,
        sequencePadding: config.sequencePadding,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      },
    });
  return get(exec);
};

export const updateExpected = async (
  submitted: RevisionCodeTemplate,
  expected: RevisionCodeTemplate,
  exec: DbExecutor = db,
) =>
  runAtomically(exec, async (tx) => {
    // The singleton can still be implicit. Serialize writers even before its first insert.
    await tx.execute(sql`LOCK TABLE ${revisionCodeTemplate} IN SHARE ROW EXCLUSIVE MODE`);
    const merged = mergeSettings(await get(tx), expected, submitted, CODE_FIELDS);
    if (!merged || !validateRevisionCodeTemplate(merged).ok) return undefined;
    return upsert(merged, tx);
  });
