import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../../db/drizzle.ts';
import { suppliers } from '../../db/schema/suppliers.ts';
import {
  findById,
  updateIfCodeAvailable,
  type SupplierUpdate,
} from '../../repositories/suppliersRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('SUPPLIER_EDITS_POSTGRES'))(
  'supplier saves merge disjoint edits, reject stale writes and preserve legacy codes on reload',
  async () => {
    getPostgresTestConfig();
    const id = crypto.randomUUID();
    const supplierCode = 'OLD/' + id;
    const save = (patch: SupplierUpdate, expected: SupplierUpdate) =>
      updateIfCodeAvailable(id, patch, db, expected);
    await db.insert(suppliers).values({
      id,
      name: 'Synthetic',
      supplierCode,
      notes: 'old',
      paymentTerms: '30',
    });
    try {
      const disjoint = await Promise.all([
        save({ notes: 'first' }, { notes: 'old' }),
        save({ paymentTerms: '60' }, { paymentTerms: '30' }),
      ]);
      expect(disjoint.map((result) => result.ok)).toEqual([true, true]);
      expect(await findById(id)).toMatchObject({
        supplierCode,
        notes: 'first',
        paymentTerms: '60',
      });

      // A repeat after completion still has a stale precondition. PUT has no replay receipt.
      const stale = { ok: false, reason: 'stale' } as const;
      expect(await save({ notes: 'first' }, { notes: 'old' })).toEqual(stale);
      expect(await save({ notes: 'draft' }, { notes: 'first' })).toMatchObject({ ok: true });

      const competing = await Promise.all(
        ['A', 'B'].map((notes) => save({ notes }, { notes: 'draft' })),
      );
      expect(competing.filter((result) => result.ok)).toHaveLength(1);
      expect(competing).toContainEqual(stale);
      const winner = competing[0].ok ? 'A' : 'B';
      expect(
        await save({ notes: 'lost', paymentTerms: '90' }, { notes: 'draft', paymentTerms: '60' }),
      ).toEqual(stale);
      expect(await findById(id)).toMatchObject({ supplierCode, notes: winner, paymentTerms: '60' });
    } finally {
      await db.delete(suppliers).where(eq(suppliers.id, id));
    }
  },
);
