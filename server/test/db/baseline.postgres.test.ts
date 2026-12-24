import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import pg from 'pg';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_BASELINE_TEST'))('Praetor database baseline', () => {
  let client: pg.Client;

  beforeEach(async () => {
    client = new pg.Client(getPostgresTestConfig());
    await client.connect();
    await client.query('BEGIN');
  });

  afterEach(async () => {
    try {
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });

  test('ships the built-in roles, scoped grants and safe business defaults', async () => {
    const roles = await client.query('SELECT id, is_admin FROM roles WHERE is_system ORDER BY id');
    expect(roles.rows).toEqual([
      { id: 'admin', is_admin: true },
      { id: 'manager', is_admin: false },
      { id: 'top_manager', is_admin: false },
      { id: 'user', is_admin: false },
    ]);
    const grants = await client.query(`
      SELECT permission, array_agg(role_id ORDER BY role_id) AS assigned
      FROM role_permissions GROUP BY permission
    `);
    const assigned = new Map(grants.rows.map(({ permission, assigned }) => [permission, assigned]));
    for (const permission of [
      'reports.cost.view',
      'timesheets.expired_projects.create',
      'hr.internal.update',
    ]) {
      expect(assigned.get(permission), permission).toEqual(['manager', 'top_manager']);
    }
    for (const action of ['create', 'update', 'view', 'delete']) {
      expect(assigned.get('timesheets.tracker_all.' + action)).toEqual(['top_manager']);
      expect(assigned.get('hr.work_units_all.' + action)).toEqual(['top_manager']);
    }
    expect(assigned.has('hr.internal.create')).toBe(false);
    expect(assigned.has('hr.internal.delete')).toBe(false);
    expect(assigned.get('timesheets.ril.view')).toEqual(['manager', 'top_manager', 'user']);
    expect((await client.query('SELECT enabled FROM siem_config')).rows).toEqual([
      { enabled: false },
    ]);
    expect((await client.query('SELECT id FROM clients WHERE is_own_company')).rows).toHaveLength(
      1,
    );
  });

  test('maintains hourly cost periods and refuses tokens for unknown roles', async () => {
    await client.query(`
      INSERT INTO users(id, name, username, role, avatar_initials)
      VALUES ('base-user','Fixture','base-user','user','BU')
    `);
    const periods = async () => {
      const { rows } = await client.query(`
        SELECT effective_from, cost_per_hour::int AS cost
        FROM user_hourly_cost_periods WHERE user_id='base-user'
      `);
      return rows;
    };
    expect(await periods()).toEqual([{ effective_from: null, cost: 0 }]);
    await client.query("UPDATE users SET cost_per_hour=42 WHERE id='base-user'");
    expect(await periods()).toEqual([{ effective_from: null, cost: 42 }]);
    await expect(
      client.query(`
      INSERT INTO mcp_tokens (id,user_id,role_id,name,token_prefix,token_hash)
      VALUES ('base-token','base-user','missing-role','Fixture','prefix','hash')
    `),
    ).rejects.toMatchObject({ code: '23503', constraint: 'mcp_tokens_role_id_roles_id_fk' });
  });

  test('links quote lines and offers without explicit candidates and protects the client', async () => {
    await client.query(`
      INSERT INTO clients(id,name) VALUES ('base-client','Fixture');
      INSERT INTO quotes(id,client_id,client_name,expiration_date,communication_channel_id)
      VALUES ('base-quote','base-client','Fixture',CURRENT_DATE,'qcc_email');
      INSERT INTO quote_items(id,quote_id,product_name) VALUES ('base-item','base-quote','Services');
      INSERT INTO customer_offers(id,linked_quote_id,client_id,client_name,expiration_date)
      VALUES ('base-offer','base-quote','base-client','Fixture',CURRENT_DATE);
    `);
    const result = await client.query(`
      SELECT candidate.state FROM quote_candidates candidate
      JOIN quote_items item ON item.candidate_id=candidate.id
      JOIN customer_offers offer ON offer.linked_quote_candidate_id=candidate.id
      WHERE candidate.quote_id='base-quote'
    `);
    expect(result.rows).toEqual([{ state: 'selected' }]);
    await expect(client.query("DELETE FROM clients WHERE id='base-client'")).rejects.toMatchObject({
      constraint: expect.stringMatching(/^(customer_offers|quotes)_client_id_clients_id_fk$/),
    });
  });

  test('versions rule configuration changes and clears stale evaluation state', async () => {
    await client.query(`
      INSERT INTO clients(id,name) VALUES ('base-client','Fixture');
      INSERT INTO projects(id,name,client_id,status) VALUES ('base-project','Fixture','base-client','perpetuo');
      INSERT INTO project_rules(id,project_id,name,field,operator,value)
      VALUES ('base-rule','base-project','Fixture','hours','gte',repeat('x',10000));
      UPDATE project_rules SET condition_met=true, last_triggered_at=now(), last_evaluated_period='monthly' WHERE id='base-rule'
    `);
    const rename = await client.query(`
      UPDATE project_rules SET name='Renamed' WHERE id='base-rule' RETURNING config_version,condition_met,evaluation_mode
    `);
    expect(rename.rows).toEqual([
      { config_version: 1, condition_met: true, evaluation_mode: 'continuous' },
    ]);
    const change = await client.query(`
      UPDATE project_rules SET operator='lte' WHERE id='base-rule'
      RETURNING config_version,condition_met,last_triggered_at,last_evaluated_period
    `);
    expect(change.rows).toEqual([
      {
        config_version: 2,
        condition_met: false,
        last_triggered_at: null,
        last_evaluated_period: null,
      },
    ]);
  });

  test('allows multiple entries for one task but enforces the 24 hour cap', async () => {
    await client.query(`
      INSERT INTO users(id,name,username,role,avatar_initials) VALUES ('base-user','Fixture','base-user','user','BU');
      INSERT INTO clients(id,name) VALUES ('base-client','Fixture');
      INSERT INTO projects(id,name,client_id) VALUES ('base-project','Fixture','base-client');
      INSERT INTO time_entries(id,user_id,date,client_id,client_name,project_id,project_name,task,duration)
      VALUES ('base-a','base-user',CURRENT_DATE,'base-client','Fixture','base-project','Fixture','Dev',2),
             ('base-b','base-user',CURRENT_DATE,'base-client','Fixture','base-project','Fixture','Dev',3)
    `);
    await expect(
      client.query("UPDATE time_entries SET duration=25 WHERE id='base-a'"),
    ).rejects.toMatchObject({ code: '23514', constraint: 'time_entries_duration_max_check' });
  });

  test.each([
    [
      "INSERT INTO product_types(id,name) VALUES ('base','CONSULTING')",
      'product_types_name_unique',
    ],
    [
      "INSERT INTO internal_product_categories(id,name,type) VALUES ('base','GOVERNANCE','consulting')",
      'internal_product_categories_name_type_key',
    ],
    [
      "INSERT INTO resale_categories(id,name) VALUES ('base','HARDWARE')",
      'idx_resale_categories_name_unique',
    ],
    [
      "INSERT INTO quote_communication_channels(id,name) VALUES ('base','EMAIL')",
      'quote_communication_channels_name_unique',
    ],
    [
      "INSERT INTO suppliers(id,name,supplier_code) VALUES ('base-a','A','fixture'),('base-b','B','FIXTURE')",
      'idx_suppliers_supplier_code_unique',
    ],
  ])('rejects case-only duplicates for %s', async (statement, constraint) => {
    await expect(client.query(statement)).rejects.toMatchObject({ code: '23505', constraint });
  });

  test('keeps new supplier details null on minimal inserts and unpopulated demo records', async () => {
    const { rows } = await client.query(
      "INSERT INTO suppliers(id,name) VALUES ('minimal','Minimal') RETURNING pec, iban, website",
    );
    expect(rows).toEqual([{ pec: null, iban: null, website: null }]);
    const seed = await Bun.file(new URL('../../db/seed.sql', import.meta.url)).text();
    const insert = seed.match(/INSERT INTO suppliers\s*\([^;]+;/)?.[0];
    if (!insert) throw new Error('Supplier seed missing');
    const demo = await client.query(insert.slice(0, -1) + ' RETURNING pec, iban, website');
    expect(demo.rows.length).toBeGreaterThan(0);
    for (const row of demo.rows) expect(row).toEqual({ pec: null, iban: null, website: null });
  });

  test('keeps revision titles optional and bounded', async () => {
    const columns = await client.query(`
      SELECT table_name FROM information_schema.columns WHERE table_schema='public'
        AND table_name IN ('offer_revisions','quote_revisions','supplier_quote_revisions')
        AND column_name='title' AND character_maximum_length=200 AND is_nullable='YES'
    `);
    expect(columns.rows).toHaveLength(3);
  });
});
