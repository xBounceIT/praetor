import { expect, test } from 'bun:test';
import pg from 'pg';
import { readMigrations } from '../../db/migrationLedger.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('RUN_CLIENT_CLASSIFICATIONS_TEST'))(
  'client classification upgrade preserves all existing rows and protects references',
  async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      await client.query(`BEGIN;
    CREATE SCHEMA classification_upgrade;
    SET LOCAL search_path TO classification_upgrade;
    CREATE TABLE clients(id text primary key, name text, is_disabled boolean, contacts jsonb);
    INSERT INTO clients VALUES ('a','A',false,'[{"name":"One"}]'),('b','B',true,'[]');`);
      const before = await client.query('SELECT * FROM clients ORDER BY id');
      for (const statement of readMigrations()[2].sql) await client.query(statement);
      expect((await client.query('SELECT * FROM clients ORDER BY id')).rows).toEqual(
        before.rows.map((row) => ({ ...row, classification_id: 'lead' })),
      );
      expect(
        (await client.query('SELECT name FROM client_classifications ORDER BY name')).rows.map(
          (row) => row.name,
        ),
      ).toEqual(['Black List', 'Cliente', 'Cliente Mediato', 'Contatto', 'Lead', 'Partner']);
      await client.query("UPDATE client_classifications SET name='Prospect' WHERE id='lead'");
      expect(
        (
          await client.query(
            "INSERT INTO clients(id,name) VALUES ('c','C') RETURNING classification_id",
          )
        ).rows,
      ).toEqual([{ classification_id: 'lead' }]);
      await client.query("UPDATE clients SET classification_id='partner' WHERE id='b'");
      await expect(
        client.query("DELETE FROM client_classifications WHERE id='partner'"),
      ).rejects.toMatchObject({
        code: expect.stringMatching(/^(23503|23001)$/),
        constraint: 'clients_classification_id_client_classifications_id_fk',
      });
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  },
);
