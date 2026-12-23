import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../../db/schema/index.ts';
import * as chats from '../../repositories/reportsAiChatRepo.ts';
import { isAction } from '../../utils/actionCatalog.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

describe.skipIf(skipPostgresTest('RUN_ACTION_GRANTS_TEST'))(
  'Action grants on existing data',
  () => {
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
    test('maps legacy grants once without inventing global, financial or administrative access', async () => {
      await client.query(`INSERT INTO roles(id,name) VALUES ('limited','Limited role'),('finance','Finance role'),('inactive','Empty role'),('catalogs','Catalog editor'),('legacy','Existing account manager');
 INSERT INTO role_permissions(role_id,permission) VALUES ('limited','projects.manage.update'),('limited','crm.clients.create'),('finance','reports.cost.view'),('finance','projects.tasks_all.update'),
 ('catalogs','inventory.assets.view'),('catalogs','inventory.catalog.update'),('catalogs','crm.clients.view'),('catalogs','crm.clients_all.update'),
 ('legacy','configuration.logs.update'),('legacy','configuration.user_management.update'),('legacy','administration.user_management.create'),('legacy','administration.authentication.update')`);
      const sql = await Bun.file(
        new URL('../../db/initial/0003_granular_actions.sql', import.meta.url),
      ).text();
      await client.query(sql);
      const replay = await client.query(sql);
      expect(replay.rowCount).toBe(0);
      const grants = async (role: string) =>
        (
          await client.query<{ permission: string }>(
            'SELECT permission FROM role_permissions WHERE role_id=$1',
            [role],
          )
        ).rows.map((row) => row.permission);
      const limited = await grants('limited');
      expect(limited).toEqual(
        expect.arrayContaining([
          'projects.manage.update',
          'projects.manage.transition',
          'crm.clients.import',
        ]),
      );
      expect(limited).not.toContain('crm.clients_all.create');
      expect(limited).toContain('crm.clients.classify');
      expect(limited).not.toContain('crm.clients.add_classification');
      expect(await grants('catalogs')).toEqual(
        expect.arrayContaining([
          'inventory.assets.add_type',
          'inventory.assets.edit_type',
          'inventory.assets.remove_type',
          'crm.clients.classify',
          'crm.clients.add_classification',
          'crm.clients.rename_classification',
          'crm.clients.remove_classification',
        ]),
      );
      expect(await grants('legacy')).toEqual(
        expect.arrayContaining([
          'configuration.user_management.update',
          'administration.logs.forward',
          'administration.logs.test',
          'administration.user_management.assign',
          'administration.user_management.sso',
        ]),
      );
      expect(await grants('legacy')).not.toContain('administration.user_management_all.view');
      expect(await grants('legacy')).not.toContain('administration.roles.grant');
      for (const role of ['user', 'limited', 'inactive']) {
        const allowed = await grants(role);
        expect(
          allowed.some(
            (p) => p.startsWith('projects.economics.') || p.startsWith('administration.'),
          ),
        ).toBe(false);
        expect(allowed.every(isAction)).toBe(true);
      }
      for (const role of ['manager', 'top_manager', 'finance']) {
        expect(await grants(role)).toEqual(
          expect.arrayContaining(['projects.economics.view', 'projects.economics.edit']),
        );
      }
      expect(await grants('admin')).not.toContain('projects.manage.view');
    });
    test('AI history, content access, rename and archive stay in the current user and permission scope', async () => {
      const exec = drizzle(client, { schema });
      const elevated = { key: 'high', allowLegacy: true },
        limited = { key: 'low', allowLegacy: false };
      const uid = 'rbac-chat-owner';
      await client.query(
        "INSERT INTO users(id,name,username,role,avatar_initials) VALUES ('rbac-chat-owner','Fixture','rbac-chat-owner','user','BU')",
      );
      await chats.createSession('scope-test', uid, 'Private financial data', elevated, exec);
      expect(await chats.listSessionsForUser(uid, limited, exec)).toEqual([]);
      expect(await chats.listSessionsForUser('someone-else', elevated, exec)).toEqual([]);
      expect(await chats.sessionExistsForUser('scope-test', uid, limited, exec)).toBe(false);
      await chats.renameSession('scope-test', uid, 'Changed', limited, exec);
      await chats.archiveSession('scope-test', uid, limited, exec);
      expect(await chats.listSessionsForUser(uid, elevated, exec)).toMatchObject([
        { title: 'Private financial data' },
      ]);
      await client.query("UPDATE report_chat_sessions SET access_scope=NULL WHERE id='scope-test'");
      expect(await chats.listSessionsForUser(uid, limited, exec)).toEqual([]);
      expect(await chats.listSessionsForUser(uid, elevated, exec)).toHaveLength(1);
    });
  },
);
