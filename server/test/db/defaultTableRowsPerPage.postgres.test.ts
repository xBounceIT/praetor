import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_DEFAULT_TABLE_ROWS_MIGRATION_TEST'))(
  'default table rows per page',
  () => {
    test('accepts null or a supported page size and rejects other values', async () => {
      const pool = new pg.Pool(getPostgresTestConfig());
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`
          INSERT INTO users(id, name, username, role, avatar_initials)
          VALUES ('page1','Page One','page1','user','PO'), ('page2','Page Two','page2','user','PT');
          INSERT INTO settings (user_id, language) VALUES ('page1','it'), ('page2','en');
          UPDATE settings SET default_table_rows_per_page = 20 WHERE user_id = 'page2';
        `);
        const { rows } = await client.query(`
          SELECT user_id, language, default_table_rows_per_page FROM settings
          WHERE user_id IN ('page1','page2') ORDER BY user_id
        `);
        expect(rows).toEqual([
          { user_id: 'page1', language: 'it', default_table_rows_per_page: null },
          { user_id: 'page2', language: 'en', default_table_rows_per_page: 20 },
        ]);
        await expect(
          client.query(
            `UPDATE settings SET default_table_rows_per_page = 25 WHERE user_id = 'page2'`,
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
