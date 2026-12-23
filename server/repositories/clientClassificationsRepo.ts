import { eq, sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../db/drizzle.ts';
import { clientClassifications, DEFAULT_CLASSIFICATION_ID } from '../db/schema/clients.ts';
import { getForeignKeyViolation } from '../utils/db-errors.ts';

export const isClassificationConflict = (error: unknown) =>
  getForeignKeyViolation(error)?.constraint ===
  'clients_classification_id_client_classifications_id_fk';

const selection = {
  id: clientClassifications.id,
  name: clientClassifications.name,
  isDefault: sql<boolean>`${clientClassifications.id} = ${DEFAULT_CLASSIFICATION_ID}`,
};

export const list = (exec: DbExecutor = db) =>
  exec
    .select(selection)
    .from(clientClassifications)
    .orderBy(sql`lower(${clientClassifications.name})`);

export const create = async (id: string, name: string, exec: DbExecutor = db) => {
  const [created] = await exec
    .insert(clientClassifications)
    .values({ id, name })
    .returning(selection);
  return created;
};

export const rename = async (id: string, name: string, exec: DbExecutor = db) => {
  const [updated] = await exec
    .update(clientClassifications)
    .set({ name })
    .where(eq(clientClassifications.id, id))
    .returning(selection);
  return updated;
};

export const remove = async (id: string, exec: DbExecutor = db) => {
  if (id === DEFAULT_CLASSIFICATION_ID) return { status: 'default' } as const;
  // Let the FK arbitrate concurrent assignments, including disabled and out-of-scope clients.
  try {
    const [deleted] = await exec
      .delete(clientClassifications)
      .where(eq(clientClassifications.id, id))
      .returning(selection);
    return deleted ? ({ status: 'deleted', deleted } as const) : ({ status: 'missing' } as const);
  } catch (error) {
    if (isClassificationConflict(error)) return { status: 'in_use' } as const;
    throw error;
  }
};
