import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { schema } from '../../db/drizzle.ts';
import { list } from '../../repositories/clientsRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('CLIENT_TOTALS_POSTGRES'))(
  'client directory applies duration and fixed discounts per sent quote and confirmed order',
  async () => {
    const client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    try {
      await client.query(`BEGIN;
        INSERT INTO clients (id, name) VALUES
          ('crm-a', 'A'), ('crm-b', 'B'), ('crm-mixed', 'Mixed'), ('crm-empty', 'Empty'),
          ('crm-legacy', 'Legacy');
        INSERT INTO quotes (id, client_id, client_name, status, discount_type, discount,
                            expiration_date, communication_channel_id) VALUES
          ('qa', 'crm-a', 'A', 'sent', 'percentage', 0, '2030-01-01', 'qcc_email'),
          ('qb', 'crm-b', 'B', 'sent', 'currency', 10, '2030-01-01', 'qcc_email'),
          ('qd', 'crm-empty', 'Empty', 'draft', 'percentage', 0, '2030-01-01', 'qcc_email');
        INSERT INTO quote_items (id, quote_id, product_name, quantity, unit_price, duration_months) VALUES
          ('iqa', 'qa', 'A', 2, 100, 3),
          ('iqb', 'qb', 'B', 3, 80, 1),
          ('iqd', 'qd', 'D', 1, 20, 1);
        INSERT INTO sales (id, client_id, client_name, status, discount_type, discount) VALUES
          ('sa', 'crm-a', 'A', 'confirmed', 'currency', 20),
          ('sb', 'crm-b', 'B', 'confirmed', 'percentage', 0),
          ('sd', 'crm-empty', 'Empty', 'draft', 'percentage', 0),
          ('sl1', 'crm-legacy', 'Legacy', 'confirmed', 'percentage', 10),
          ('sl2', 'crm-legacy', 'Legacy', 'confirmed', 'percentage', 10),
          ('sm1', 'crm-mixed', 'Mixed', 'confirmed', 'percentage', 10),
          ('sm2', 'crm-mixed', 'Mixed', 'confirmed', 'currency', 5);
        INSERT INTO sale_items (id, sale_id, product_name, quantity, unit_price, discount,
                                duration_months, duration_unit, pricing_semantics_version) VALUES
          ('isa', 'sa', 'A', 2, 100, 0, 1, 'months', 2),
          ('isb', 'sb', 'B', 3, 80, 0, 2, 'months', 2),
          ('isd', 'sd', 'D', 1, 20, 0, 1, 'months', 2),
          ('isl1', 'sl1', 'L', 1, 15.55, 0, 1, 'months', 1),
          ('isl2', 'sl2', 'L', 1, 15.55, 0, 1, 'months', 1),
          ('ism1', 'sm1', 'M', 1, 10, 10, 24, 'years', 2),
          ('ism2', 'sm2', 'M', 1, 2, 0, 12, 'years', 1),
          ('ism3', 'sm2', 'M', 1, 4, 0, 12, 'na', 2);
      `);
      const rows = await list(
        { canViewAllClients: true, classificationId: 'lead' },
        drizzle(client, { schema }),
      );
      const totals = (id: string) => {
        const row = rows.find((entry) => entry.id === id);
        return [row?.totalSentQuotes, row?.totalAcceptedOrders];
      };
      expect([totals('crm-a'), totals('crm-b')]).toEqual([
        [600, 180],
        [230, 480],
      ]);
      expect(totals('crm-empty')).toEqual([0, 0]);
      // Keep both 13.995 amounts at full precision when adding historical orders.
      expect(totals('crm-legacy')).toEqual([0, 27.99]);
      // (10 × 2 years × 90% × 90%) + (2 × 12 legacy months + 4 one-off − 5).
      expect(totals('crm-mixed')).toEqual([0, 39.2]);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  },
);
