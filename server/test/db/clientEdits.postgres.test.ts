import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '../../db/drizzle.ts';
import { clients } from '../../db/schema/clients.ts';
import { update, type ClientUpdate } from '../../repositories/clientsRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('CLIENT_EDITS_POSTGRES'))(
  'client edits merge disjoint changes and reject stale batches atomically',
  async () => {
    getPostgresTestConfig();
    const id = crypto.randomUUID();
    await db.insert(clients).values({
      id,
      name: 'Synthetic',
      website: 'old',
      description: 'initial',
      atecoCode: '42',
      address: 'Via Test 12',
      addressLine: 'Via Test',
      addressCivicNumber: '12',
    });
    const save = (changes: ClientUpdate) => update(id, changes);
    const read = async () => (await db.select().from(clients).where(eq(clients.id, id)))[0];
    try {
      await Promise.all([
        save({ website: 'new', expected: { website: 'old' } }),
        save({ description: 'changed', expected: { description: 'initial' } }),
      ]);
      expect(await read()).toMatchObject({ website: 'new', description: 'changed' });
      await save({
        website: null,
        description: null,
        atecoCode: null,
        addressCivicNumber: null,
        expected: {
          website: 'new',
          description: 'changed',
          atecoCode: '42',
          addressCivicNumber: '12',
        },
      });
      expect(await read()).toMatchObject({
        website: null,
        description: null,
        atecoCode: null,
        addressCivicNumber: null,
        address: 'Via Test',
      });
      await expect(
        save({ website: 'unexpected', description: 'partial', expected: { description: null } }),
      ).rejects.toThrow('Client changed');
      await Promise.all([
        save({ addressCountry: 'Italia', expected: { addressCountry: null } }),
        save({ addressState: 'Roma', expected: { addressState: null } }),
      ]);
      expect(await read()).toMatchObject({
        address: 'Via Test, Roma, Italia',
        website: null,
        description: null,
      });
      const results = await Promise.allSettled(
        ['first', 'second'].map((website) => save({ website, expected: { website: null } })),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const winner = (await read()).website;
      expect(['first', 'second']).toContain(winner ?? '');
      await expect(
        save({
          website: 'stale',
          description: 'partial',
          expected: { website: null, description: null },
        }),
      ).rejects.toThrow('Client changed');
      expect(await read()).toMatchObject({ website: winner, description: null });
      await db
        .update(clients)
        .set({
          address: 'Via Roma 10, Italia',
          addressCivicNumber: '10',
          addressState: null,
          addressLine: null,
        })
        .where(eq(clients.id, id));
      await expect(
        save({ addressLine: 'Stale', expected: { addressLine: 'Earlier street' } }),
      ).rejects.toThrow('Client changed');
      await save({ addressCountry: 'Francia', expected: { addressCountry: 'Italia' } });
      expect(await read()).toMatchObject({
        address: 'Via Roma 10, Francia',
        addressLine: 'Via Roma',
      });
      await save({ addressLine: 'Via Nuova', expected: { addressLine: 'Via Roma' } });
      expect(await read()).toMatchObject({
        address: 'Via Nuova 10, Francia',
        addressLine: 'Via Nuova',
      });
      await save({
        contacts: [{ fullName: 'Test' }],
        contactName: 'Test',
        email: null,
        phone: null,
        expected: { contacts: [], contactName: null, email: null, phone: null },
      });
      await expect(
        save({
          contacts: [],
          contactName: null,
          email: null,
          phone: null,
          expected: { contacts: [], contactName: null, email: null, phone: null },
        }),
      ).rejects.toThrow('Client changed');
      expect(await read()).toMatchObject({ contacts: [{ fullName: 'Test' }], contactName: 'Test' });
    } finally {
      await db.delete(clients).where(eq(clients.id, id));
    }
  },
);
