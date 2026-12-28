import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../../db/schema/index.ts';
import { getOrCreateForUser, upsertForUser } from '../../repositories/settingsRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('RUN_DENSITY_TEST'))(
  'density belongs to the account and survives unrelated updates and retries',
  async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    const exec = drizzle(client, { schema });
    try {
      await client.query(`BEGIN;
      INSERT INTO users(id,name,username,role,avatar_initials)
      VALUES ('dens1','First','dens1','user','F'), ('dens2','Second','dens2','user','S')`);
      const profile = { fullName: null, email: null };
      const read = (id: string) => getOrCreateForUser(id, profile, exec);
      expect((await read('dens1')).density).toBe('auto');
      const compact = () =>
        upsertForUser('dens1', { ...profile, language: null, density: 'compact' }, exec);
      await compact();
      await upsertForUser(
        'dens1',
        { ...profile, language: 'it', defaultTableRowsPerPage: 20 },
        exec,
      );
      expect(await read('dens1')).toMatchObject({
        density: 'compact',
        language: 'it',
        defaultTableRowsPerPage: 20,
      });
      expect(await compact()).toEqual(await read('dens1'));
      expect((await read('dens2')).density).toBe('auto');
      for (const density of ['standard', 'compact', 'auto'] as const) {
        await upsertForUser('dens2', { ...profile, language: null, density }, exec);
        await upsertForUser('dens2', { ...profile, language: 'en' }, exec);
        expect((await read('dens2')).density).toBe(density);
        expect((await read('dens1')).density).toBe('compact');
      }
      await expect(
        client.query("UPDATE settings SET density='tiny' WHERE user_id='dens1'"),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  },
);
