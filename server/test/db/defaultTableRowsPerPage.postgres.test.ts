import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

const migration = Bun.file(
  new URL('../../db/initial/0002_add_default_table_rows_per_page.sql', import.meta.url),
);

describe.skipIf(skipPostgresTest('RUN_DEFAULT_TABLE_ROWS_MIGRATION_TEST'))(
  'default table rows migration',
  () => {
    test('keeps existing settings and allows the old insert shape', async () => {
      const pool = new pg.Pool(getPostgresTestConfig());
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`
          CREATE TEMP TABLE settings (user_id text PRIMARY KEY, language text NOT NULL);
          INSERT INTO settings (user_id, language) VALUES ('existing', 'it');
        `);
        for (const statement of (await migration.text()).split('--> statement-breakpoint')) {
          await client.query(statement);
        }
        await client.query(`INSERT INTO settings (user_id, language) VALUES ('new', 'en')`);
        await client.query(`
          UPDATE settings SET default_table_rows_per_page = 20 WHERE user_id = 'new'
        `);
        await client.query(`INSERT INTO settings (user_id, language) VALUES ('other', 'auto')`);
        const { rows } = await client.query(`
          SELECT user_id, language, default_table_rows_per_page FROM settings ORDER BY user_id
        `);
        expect(rows).toEqual([
          { user_id: 'existing', language: 'it', default_table_rows_per_page: null },
          { user_id: 'new', language: 'en', default_table_rows_per_page: 20 },
          { user_id: 'other', language: 'auto', default_table_rows_per_page: null },
        ]);
        await expect(
          client.query(
            `UPDATE settings SET default_table_rows_per_page = 25 WHERE user_id = 'new'`,
          ),
        ).rejects.toMatchObject({ code: '23514' });
      } finally {
        await client.query('ROLLBACK');
        client.release();
        await pool.end();
      }
    });
  },
);
