import { describe, test } from 'bun:test';
import {
  expectSourceContainsAll,
  expectSourceOmitsAll,
  readComponentSource,
} from '../modalStylingTestUtils';

const EMPLOYEE_VIEW_SOURCES = [
  ['internal employees', 'HR/InternalEmployeesView.tsx'],
  ['external employees', 'HR/ExternalEmployeesView.tsx'],
] as const;

describe('HR employee table preferences', () => {
  test.each(EMPLOYEE_VIEW_SOURCES)(
    '%s table contact columns preserve legacy view aliases',
    async (_name, path) => {
      const source = await readComponentSource(path);

      expectSourceContainsAll(source, [
        "accessorKey: 'email'",
        "accessorKey: 'phone'",
        'legacyHiddenColumnIds: [LEGACY_CONTACT_COLUMN_ID]',
        'legacySortColumnIds: [LEGACY_CONTACT_COLUMN_ID]',
        'legacyFilterColumnIds: [LEGACY_CONTACT_COLUMN_ID]',
        'legacySortAccessorFn: getEmployeeContactValue',
        'legacyFilterAccessorFn: getEmployeeContactValue',
        'mapLegacyFilterValue: mapLegacyContactFilterValue',
        "id: 'roleTitle'",
        "id: 'hrStatus'",
      ]);
      expectSourceOmitsAll(source, [
        "id: 'contact'",
        "accessorFn: (row) => [row.email, row.phone].filter(Boolean).join(' ')",
        'hidden: true',
      ]);
    },
  );
});
