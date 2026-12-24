import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { withDbTransaction } from '../../db/drizzle.ts';
import * as views from '../../repositories/viewsRepo.ts';
import { getPostgresTestConfig, skipPostgresTest } from '../helpers/postgresTestConfig.ts';

test.skipIf(skipPostgresTest('RUN_TABLE_DEFAULT_TEST'))(
  'a default is personal, scoped, and expires on revocation or deletion',
  async () => {
    getPostgresTestConfig();
    await withDbTransaction(async (tx) => {
      await tx.execute(sql`
      INSERT INTO users(id,name,username,role,avatar_initials)
        VALUES ('dv1','First','dv1','user','F'),('dv2','Second','dv2','user','S');
      INSERT INTO saved_views(id,owner_id,kind,scope_key,name,config)
        VALUES ('dvA','dv1','table','clients.directory','A','{}'),
          ('dvB','dv1','table','clients.directory','B','{}'),
          ('dvC','dv1','table','suppliers.directory','C','{}'),
          ('dvD','dv1','dashboard','clients.directory','D','{}');
    `);
      const selected = async (user = 'dv1', scope = 'clients.directory') =>
        (await views.listForUser(user, 'table', scope, tx))
          .filter((v) => v.isDefault)
          .map((v) => v.id);
      const pin = (user: string, id: string) => views.setTableDefault(user, id, true, tx);
      const share = (permission?: 'read' | 'write') =>
        views.replaceShares('dvA', permission ? [{ userId: 'dv2', permission }] : [], tx);
      expect(await selected()).toEqual([]);
      expect(await pin('dv1', 'dvD')).toBe(false);
      expect(await pin('dv2', 'dvA')).toBe(false);
      await share('read');
      expect(await pin('dv2', 'dvA')).toBe(true);
      expect(await selected()).toEqual([]);
      await pin('dv1', 'dvA');
      await pin('dv1', 'dvC');
      await share('write');
      expect(await selected('dv2')).toEqual(['dvA']);
      await views.update('dvA', { name: 'Rename', config: { hiddenColIds: ['phone'] } }, tx);
      await share();
      expect(await selected()).toEqual(['dvA']);
      expect(await views.listForUser('dv2', 'table', 'clients.directory', tx)).toEqual([]);
      await share('read');
      expect(await selected('dv2')).toEqual([]);
      await pin('dv1', 'dvB');
      await views.setTableDefault('dv1', 'dvA', false, tx);
      expect(await selected()).toEqual(['dvB']);
      await views.deleteById('dvB', tx);
      expect(await selected()).toEqual([]);
      expect(await selected('dv1', 'suppliers.directory')).toEqual(['dvC']);
      await views.setTableDefault('dv1', 'dvC', false, tx);
      expect(await selected('dv1', 'suppliers.directory')).toEqual([]);
      await tx.execute(sql`DELETE FROM users WHERE id IN ('dv1','dv2')`);
    });
  },
);
