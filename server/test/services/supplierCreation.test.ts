import { expect, test } from 'bun:test';
import { validateBulkSupplierCreateInput } from '../../services/supplierCreation.ts';

test('supplier import counts the trimmed name in PostgreSQL characters', () => {
  const validate = (name: string) =>
    validateBulkSupplierCreateInput({ supplierCode: 'SUP-1', name, vatNumber: 'IT001' });
  const name = 'A'.repeat(254) + '🧪';
  expect(validate(`  ${name}  `)).toMatchObject({ ok: true, value: { name } });
  expect(validate(name + 'B')).toMatchObject({
    ok: false,
    errors: [{ field: 'name', code: 'too_long' }],
  });
});
