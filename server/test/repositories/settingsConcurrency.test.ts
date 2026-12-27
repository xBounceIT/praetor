import { expect, test } from 'bun:test';
import * as documents from '../../repositories/documentCodeTemplatesRepo.ts';
import * as revisions from '../../repositories/revisionCodeTemplateRepo.ts';
import * as settings from '../../repositories/settingsRepo.ts';
import { setupTestDb } from '../helpers/fakeExecutor.ts';

test('RIL removes only the edited day and preserves a concurrent addition', async () => {
  const { exec, testDb } = setupTestDb();
  exec.enqueue({ rows: [[null, null, 'en', { monday: 'Office', friday: 'Remote' }, null]] });
  exec.enqueue({ rows: [[null, null, 'en', { friday: 'Remote' }, null]] });
  const result = await settings.updateRilDefaults('u1', {}, { monday: 'Office' }, testDb);
  expect(exec.calls[0].sql).toContain('for update');
  expect(exec.calls[1].params).toContain(JSON.stringify({ friday: 'Remote' }));
  expect(result?.rilWeekdayTransferDefaults).toEqual({ friday: 'Remote' });
});

test('RIL rejects conflicting edits to the same weekday before writing', async () => {
  const { exec, testDb } = setupTestDb();
  exec.enqueue({ rows: [[null, null, 'en', { monday: 'Remote' }, null]] });
  expect(await settings.updateRilDefaults('u1', { monday: 'Office' }, {}, testDb)).toBeUndefined();
  expect(exec.calls).toHaveLength(1);
});

const quote = {
  moduleId: 'client_quote' as const,
  prefix: 'Q',
  template: '{PREFIX}_{YY}_{SEQ}',
  sequencePadding: 4,
};
const revision = { prefix: 'REV', template: '{PREFIX}{SEQ}', sequencePadding: 1 };

test('document edits retain a different padding saved by another tab', async () => {
  const { exec, testDb } = setupTestDb();
  exec.enqueueEmptyN(1);
  exec.enqueue({ rows: [[quote.moduleId, quote.prefix, quote.template, 7, null, null]] });
  await documents.updateExpected(
    [{ submitted: { ...quote, prefix: 'NEW' }, expected: quote }],
    testDb,
  );
  expect(exec.calls[0].sql).toContain('LOCK TABLE "document_code_templates"');
  expect(exec.calls[2].params).toEqual([quote.moduleId, 'NEW', quote.template, 7]);
});

test('one stale document prefix cancels the entire batch before writing', async () => {
  const { exec, testDb } = setupTestDb();
  const invoice = { ...quote, moduleId: 'client_invoice' as const };
  exec.enqueueEmptyN(1);
  exec.enqueue({
    rows: [
      [quote.moduleId, quote.prefix, quote.template, 4, null, null],
      [invoice.moduleId, 'OTHER', invoice.template, 4, null, null],
    ],
  });
  expect(
    await documents.updateExpected(
      [quote, invoice].map((expected) => ({ expected, submitted: { ...expected, prefix: 'NEW' } })),
      testDb,
    ),
  ).toBeUndefined();
  expect(exec.calls).toHaveLength(2);
});

test('revision prefix edits retain concurrent template changes', async () => {
  const { exec, testDb } = setupTestDb();
  exec.enqueueEmptyN(1);
  exec.enqueue({ rows: [['default', 'REV', '{PREFIX}-{SEQ}', 1, null, null]] });
  await revisions.updateExpected({ ...revision, prefix: 'NEXT' }, revision, testDb);
  expect(exec.calls[0].sql).toContain('LOCK TABLE "revision_code_template"');
  expect(exec.calls[2].params.slice(0, 4)).toEqual(['default', 'NEXT', '{PREFIX}-{SEQ}', 1]);
});

test('revision merge rejects a conflicting prefix or an oversized combined code', async () => {
  for (const [prefix, template] of [
    ['OTHER', '{PREFIX}{SEQ}'],
    ['REV', '{PREFIX}'.repeat(4) + '{SEQ}'],
  ]) {
    const { exec, testDb } = setupTestDb();
    exec.enqueueEmptyN(1);
    exec.enqueue({ rows: [['default', prefix, template, 1, null, null]] });
    expect(
      await revisions.updateExpected({ ...revision, prefix: 'LONGERPREFIX' }, revision, testDb),
    ).toBeUndefined();
    expect(exec.calls).toHaveLength(2);
  }
});
