import type { TFunction } from 'i18next';
import type { User } from '../../types';
import { formatDateOnlyForLocale } from '../../utils/date';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import type { Column } from '../shared/StandardTable';

export function employeeProfileColumns(
  t: TFunction<['hr', 'common']>,
  language: string,
): Column<User>[] {
  const formatDate = (value: unknown) =>
    typeof value === 'string' && value ? formatDateOnlyForLocale(value, language) : '—';

  return [
    optionalTextColumn<User>(t('hr:employeeProfile.firstName'), 'firstName'),
    optionalTextColumn<User>(t('hr:employeeProfile.lastName'), 'lastName'),
    ...(['hireDate', 'terminationDate'] as const).map(
      (field): Column<User> => ({
        header: t(`hr:employeeProfile.${field}`),
        accessorKey: field,
        defaultHidden: true,
        className: 'whitespace-nowrap',
        filterFormat: formatDate,
        cell: ({ value }) => formatDate(value),
      }),
    ),
    {
      header: t('hr:employeeProfile.contractType'),
      id: 'contractType',
      accessorFn: (row) =>
        row.contractType ? t(`hr:employeeProfile.contractTypes.${row.contractType}`) : null,
      defaultHidden: true,
    },
    {
      header: t('hr:employeeProfile.workLocation'),
      id: 'workLocation',
      accessorFn: (row) =>
        row.workLocation ? t(`hr:employeeProfile.workLocations.${row.workLocation}`) : null,
      defaultHidden: true,
    },
    optionalTextColumn<User>(t('hr:employeeProfile.emergencyContactName'), 'emergencyContactName'),
    optionalTextColumn<User>(
      t('hr:employeeProfile.emergencyContactPhone'),
      'emergencyContactPhone',
    ),
    optionalTextColumn<User>(t('hr:employeeProfile.address'), 'address'),
    optionalTextColumn<User>(t('hr:employeeProfile.notes'), 'notes'),
  ];
}
