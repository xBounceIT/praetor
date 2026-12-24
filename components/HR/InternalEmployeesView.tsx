import type React from 'react';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usersApi } from '../../services/api/users';
import type {
  Client,
  Project,
  ProjectTask,
  ResponsibleUserOption,
  User,
  WorkUnit,
} from '../../types';
import { formatDecimal } from '../../utils/numbers';
import { buildPermission, hasPermission, TOP_MANAGER_ROLE_ID } from '../../utils/permissions';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import HeaderAddButton from '../shared/HeaderAddButton';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge from '../shared/StatusBadge';
import { TableActionTooltip } from '../shared/TableActionTooltip';
import { TABLE_ROW_AVATAR_CLASSNAME } from '../shared/tableControlStyles';
import {
  getEmployeeContactValue,
  LEGACY_CONTACT_COLUMN_ID,
  mapLegacyContactFilterValue,
} from './employeeContactViewAliases';
import EmployeeEditorModal from './EmployeeEditorModal';
import {
  buildEmployeeCreatePayload,
  buildEmployeeHrPayload,
  buildHourlyCostPeriodInputs,
  type EmployeeCreatePayload,
  getEmployeeDepartmentDisplay,
  getEmployeeHrStatusBadgeType,
  getResponsibleUserDisplay,
  validateEmployeeHrForm,
  validateHourlyCostPeriods,
} from './employeeHrProfile';
import { employeeProfileColumns } from './employeeProfileColumns';
import { useEmployeeViewState } from './useEmployeeViewState';
import UserTaskAssignmentsDialog from './UserTaskAssignmentsDialog';

export interface InternalEmployeesViewProps {
  users: User[];
  clients: Client[];
  projects: Project[];
  tasks: ProjectTask[];
  workUnits: WorkUnit[];
  responsibleUserOptions: ResponsibleUserOption[];
  onAddEmployee: (employee: EmployeeCreatePayload) => Promise<{ success: boolean; error?: string }>;
  onUpdateEmployee: (
    id: string,
    updates: Partial<User>,
  ) => Promise<{ success: boolean; error?: string }>;
  onDeleteEmployee: (id: string) => Promise<{ success: boolean; error?: string }>;
  currency: string;
  permissions: string[];
}

// Prefer the structured surname (populated from the directory / HR profile); fall back to the
// last whitespace-separated token of the display name for users without a stored last name.
const getSurname = (user: User): string => {
  const explicit = user.lastName?.trim();
  if (explicit) return explicit;
  const parts = user.name.trim().split(' ');
  return parts.length > 1 ? parts[parts.length - 1] : user.name;
};

const getVisibleInternalEmployees = (users: User[]) =>
  users
    .filter(
      (user) =>
        !user.isDisabled &&
        !user.isAdminOnly &&
        (user.employeeType === 'internal' ||
          user.employeeType === 'app_user' ||
          !user.employeeType),
    )
    .sort((first, second) =>
      getSurname(first).toLowerCase().localeCompare(getSurname(second).toLowerCase()),
    );

interface EmptyStateProps {
  title: string;
  description: string;
}

const EmptyState: React.FC<EmptyStateProps> = ({ title, description }) => (
  <div className="p-8 text-center">
    <i className="fa-solid fa-users text-4xl mb-3 text-muted-foreground/50"></i>
    <p className="text-muted-foreground font-medium">{title}</p>
    <p className="text-sm text-muted-foreground mt-1">{description}</p>
  </div>
);

const formatOptionalText = (value: unknown): string => {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
};

const OptionalText: React.FC<{
  value: unknown;
  fallback: string;
  className?: string;
}> = ({ value, fallback, className = 'text-muted-foreground' }) => {
  const text = formatOptionalText(value);
  return <span className={text ? className : 'text-muted-foreground'}>{text || fallback}</span>;
};

interface InternalEmployeesTableProps {
  employees: User[];
  workUnits: WorkUnit[];
  responsibleUserOptions: ResponsibleUserOption[];
  currency: string;
  permissions: {
    canViewCosts: boolean;
    canEditCosts: boolean;
    canManageEmployeeAssignments: boolean;
    canUpdateEmployees: boolean;
    canDeleteEmployees: boolean;
  };
  onManageEmployee: (employee: User) => void;
  onEditEmployee: (employee: User) => void;
  onDeleteEmployee: (employee: User) => void;
}

const InternalEmployeesTable: React.FC<InternalEmployeesTableProps> = ({
  employees,
  workUnits,
  responsibleUserOptions,
  currency,
  permissions,
  onManageEmployee,
  onEditEmployee,
  onDeleteEmployee,
}) => {
  const { t, i18n } = useTranslation(['hr', 'common']);
  const notSetLabel = t('employeeProfile.notSet');
  const displayEmployees = useMemo(
    () =>
      employees.map((employee) => ({
        ...employee,
        department: getEmployeeDepartmentDisplay(employee, workUnits) || undefined,
        responsibleUserName:
          getResponsibleUserDisplay(employee, responsibleUserOptions) || undefined,
      })),
    [employees, responsibleUserOptions, workUnits],
  );
  const {
    canViewCosts,
    canEditCosts,
    canManageEmployeeAssignments,
    canUpdateEmployees,
    canDeleteEmployees,
  } = permissions;
  const canOpenEmployee = canUpdateEmployees || canViewCosts;
  const canEditEmployee = canUpdateEmployees || canEditCosts;
  const columns = useMemo<Column<User>[]>(
    () => [
      {
        header: t('internalEmployees.name'),
        accessorKey: 'name',
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className={`${TABLE_ROW_AVATAR_CLASSNAME} bg-praetor/10 text-praetor`}>
              {row.avatarInitials}
            </div>
            <span className="font-semibold text-foreground">{row.name}</span>
          </div>
        ),
      },
      {
        header: t('employeeProfile.employeeCode'),
        accessorKey: 'employeeCode',
        cell: ({ value }) => (
          <OptionalText
            value={value}
            fallback={notSetLabel}
            className="font-medium text-muted-foreground"
          />
        ),
      },
      {
        header: t('common:labels.email'),
        accessorKey: 'email',
        legacyHiddenColumnIds: [LEGACY_CONTACT_COLUMN_ID],
        legacySortColumnIds: [LEGACY_CONTACT_COLUMN_ID],
        legacyFilterColumnIds: [LEGACY_CONTACT_COLUMN_ID],
        legacySortAccessorFn: getEmployeeContactValue,
        legacyFilterAccessorFn: getEmployeeContactValue,
        mapLegacyFilterValue: mapLegacyContactFilterValue,
        cell: ({ value }) => (
          <OptionalText value={value} fallback={notSetLabel} className="text-foreground" />
        ),
      },
      {
        header: t('employeeProfile.phone'),
        accessorKey: 'phone',
        legacyHiddenColumnIds: [LEGACY_CONTACT_COLUMN_ID],
        cell: ({ value }) => <OptionalText value={value} fallback={notSetLabel} />,
      },
      {
        header: t('employeeProfile.jobTitle'),
        id: 'roleTitle',
        accessorFn: (row) => row.jobTitle || '',
        cell: ({ row }) => (
          <OptionalText
            value={row.jobTitle}
            fallback={notSetLabel}
            className="font-medium text-foreground"
          />
        ),
      },
      {
        header: t('employeeProfile.department'),
        accessorKey: 'department',
        cell: ({ value }) => <OptionalText value={value} fallback={notSetLabel} />,
      },
      {
        header: t('employeeProfile.responsible'),
        accessorKey: 'responsibleUserName',
        cell: ({ value }) => <OptionalText value={value} fallback={notSetLabel} />,
      },
      {
        header: t('internalEmployees.type'),
        accessorKey: 'employeeType',
        filterFormat: (value) =>
          value === 'internal'
            ? t('internalEmployees.internalBadge')
            : t('internalEmployees.appUserBadge'),
        cell: ({ row }) => (
          <StatusBadge
            type={row.employeeType === 'internal' ? 'internal' : 'app_user'}
            label={
              row.employeeType === 'internal'
                ? t('internalEmployees.internalBadge')
                : t('internalEmployees.appUserBadge')
            }
          />
        ),
      },
      ...(canViewCosts
        ? [
            {
              header: t('internalEmployees.costPerHour'),
              accessorKey: 'costPerHour' as keyof User,
              align: 'right' as const,
              cell: ({ value }: { value: unknown }) => (
                <span className="font-medium text-muted-foreground">
                  {currency}
                  {formatDecimal(Number(value ?? 0))}
                </span>
              ),
            },
          ]
        : []),
      ...employeeProfileColumns(t, i18n.language),
      {
        header: t('employeeProfile.hrStatus'),
        id: 'hrStatus',
        accessorFn: (row) => row.employmentStatus || '',
        filterFormat: (value) =>
          value ? t(`employeeProfile.employmentStatuses.${String(value)}`) : notSetLabel,
        cell: ({ row }) => {
          const status = row.employmentStatus;
          if (!status) {
            return <span className="text-muted-foreground">{notSetLabel}</span>;
          }
          return (
            <StatusBadge
              type={getEmployeeHrStatusBadgeType(status)}
              label={t(`employeeProfile.employmentStatuses.${status}`)}
            />
          );
        },
      },
      {
        header: t('internalEmployees.actions'),
        id: 'actions',
        align: 'right' as const,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-2">
            {canManageEmployeeAssignments && hasEditableAssignments(row) && (
              <TableActionTooltip label={t('workforce.manageAssignments')}>
                {() => (
                  <button
                    type="button"
                    onClick={() => onManageEmployee(row)}
                    aria-label={t('workforce.manageAssignments')}
                    className="p-2 text-muted-foreground hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
                  >
                    <i className="fa-solid fa-link"></i>
                  </button>
                )}
              </TableActionTooltip>
            )}
            {canOpenEmployee && (
              <TableActionTooltip
                label={t(
                  canEditEmployee ? 'internalEmployees.editEmployee' : 'common:buttons.view',
                )}
              >
                {() => (
                  <button
                    type="button"
                    onClick={() => onEditEmployee(row)}
                    aria-label={t(
                      canEditEmployee ? 'internalEmployees.editEmployee' : 'common:buttons.view',
                    )}
                    className="p-2 text-muted-foreground hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
                  >
                    <i
                      className={`fa-solid ${canEditEmployee ? 'fa-pen-to-square' : 'fa-eye'}`}
                    ></i>
                  </button>
                )}
              </TableActionTooltip>
            )}
            {row.employeeType === 'internal'
              ? canDeleteEmployees && (
                  <TableActionTooltip label={t('common:buttons.delete')}>
                    {() => (
                      <button
                        type="button"
                        onClick={() => onDeleteEmployee(row)}
                        aria-label={t('common:buttons.delete')}
                        className="p-2 text-red-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <i className="fa-solid fa-trash"></i>
                      </button>
                    )}
                  </TableActionTooltip>
                )
              : canDeleteEmployees && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <span className="p-2 text-muted-foreground/50 cursor-not-allowed">
                          <i className="fa-solid fa-lock"></i>
                        </span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{t('internalEmployees.cannotDeleteAppUser')}</TooltipContent>
                  </Tooltip>
                )}
          </div>
        ),
        disableSorting: true,
        disableFiltering: true,
      },
    ],
    [
      canDeleteEmployees,
      canEditEmployee,
      canManageEmployeeAssignments,
      canOpenEmployee,
      canViewCosts,
      currency,
      i18n.language,
      notSetLabel,
      onDeleteEmployee,
      onEditEmployee,
      onManageEmployee,
      t,
    ],
  );

  return (
    <StandardTable<User>
      title={t('internalEmployees.allEmployees')}
      data={displayEmployees}
      getRowProps={(employee) => ({ id: employeeRowId(employee.id) })}
      columns={columns}
      onRowClick={canOpenEmployee ? onEditEmployee : undefined}
      emptyState={
        <EmptyState
          title={t('internalEmployees.noEmployees')}
          description={t('internalEmployees.createFirst')}
        />
      }
    />
  );
};

const hasEditableAssignments = (user: User) =>
  !user.hasTopManagerRole && user.role !== TOP_MANAGER_ROLE_ID;
const employeeRowId = (id: string) => `internal-employee-${id}`;

const InternalEmployeesView: React.FC<InternalEmployeesViewProps> = ({
  users,
  clients,
  projects,
  tasks,
  workUnits,
  responsibleUserOptions,
  onAddEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  currency,
  permissions,
}) => {
  const { t } = useTranslation(['hr', 'common']);
  const canCreateEmployees = hasPermission(
    permissions,
    buildPermission('administration.user_management', 'create'),
  );
  const canUpdateEmployees = hasPermission(permissions, buildPermission('hr.internal', 'update'));
  const canDeleteEmployees = hasPermission(
    permissions,
    buildPermission('administration.user_management', 'delete'),
  );
  const canViewCosts = hasPermission(permissions, buildPermission('hr.costs_all', 'view'));
  const canUpdateCosts = hasPermission(permissions, buildPermission('hr.costs_all', 'update'));
  const canEditCosts = canViewCosts && canUpdateCosts;
  const canOpenEmployee = canUpdateEmployees || canViewCosts;
  const canManageEmployeeAssignments = hasPermission(
    permissions,
    buildPermission('hr.employee_assignments', 'update'),
  );
  const {
    state,
    setFormData,
    setHourlyCostPeriods,
    openAddEmployeeModal,
    openEditEmployeeModal,
    closeEmployeeModal,
    setManagingEmployee,
    confirmEmployeeDelete,
    startEmployeeDelete,
    failEmployeeDelete,
    completeEmployeeDelete,
    setEmployeeErrors,
    startEmployeeSubmit,
    finishEmployeeSubmit,
    completeEmployeeSubmit,
    startHourlyCostPeriodsLoad,
    completeHourlyCostPeriodsLoad,
    failHourlyCostPeriodsLoad,
  } = useEmployeeViewState();
  const {
    isModalOpen,
    editingEmployee,
    managingEmployee,
    isDeleteConfirmOpen,
    employeeToDelete,
    isDeleting,
    deleteError,
    errors,
    isSubmitting,
    formData,
    hourlyCostPeriods,
    isHourlyCostPeriodsLoading,
    hourlyCostPeriodsLoadError,
  } = state;
  const identityReadOnly = Boolean(editingEmployee && editingEmployee.authMethod !== 'local');

  const allEmployees = useMemo(() => getVisibleInternalEmployees(users), [users]);

  const heading = useRef<HTMLSpanElement>(null);
  const target =
    canManageEmployeeAssignments && managingEmployee
      ? allEmployees.find(
          (employee) => employee.id === managingEmployee.id && hasEditableAssignments(employee),
        )
      : undefined;

  const openAddModal = () => {
    if (!canCreateEmployees) return;
    openAddEmployeeModal();
  };

  const openEditModal = (employee: User) => {
    if (!canOpenEmployee) return;
    openEditEmployeeModal(employee);
    if (!canViewCosts) return;

    startHourlyCostPeriodsLoad(employee.id);
    void usersApi
      .getHourlyCostPeriods(employee.id)
      .then((periods) => completeHourlyCostPeriodsLoad(employee.id, periods))
      .catch(() =>
        failHourlyCostPeriodsLoad(employee.id, t('employeeProfile.costPeriods.loadError')),
      );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (editingEmployee && !canUpdateEmployees && !canEditCosts) return;
    if (!editingEmployee && !canCreateEmployees) return;

    const newErrors =
      editingEmployee && !canUpdateEmployees
        ? {}
        : validateEmployeeHrForm(formData, {
            identityReadOnly,
            requiredMessage: t('common:validation.required'),
            invalidEmailMessage: t('common:validation.invalidEmail'),
            dateRangeMessage: t('employeeProfile.dateRangeInvalid'),
          });

    if (canEditCosts) {
      Object.assign(
        newErrors,
        validateHourlyCostPeriods(hourlyCostPeriods, {
          required: t('common:validation.required'),
          duplicateDate: t('employeeProfile.costPeriods.duplicateDate'),
          nonNegativeCost: t('employeeProfile.costPeriods.nonNegativeCost'),
        }),
      );
      if (isHourlyCostPeriodsLoading || hourlyCostPeriodsLoadError) {
        newErrors.hourlyCostPeriods = hourlyCostPeriodsLoadError || t('common:states.loading');
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setEmployeeErrors(newErrors);
      return;
    }

    startEmployeeSubmit();

    try {
      if (editingEmployee) {
        const updates: Partial<User> = canUpdateEmployees
          ? buildEmployeeHrPayload(formData, {
              includeIdentity: !identityReadOnly,
            })
          : {};
        if (canEditCosts) {
          updates.hourlyCostPeriods = buildHourlyCostPeriodInputs(hourlyCostPeriods);
        }
        const result = await onUpdateEmployee(editingEmployee.id, updates);
        if (result.success) {
          completeEmployeeSubmit();
        } else {
          setEmployeeErrors({ submit: result.error || 'Failed to update employee' });
        }
      } else {
        const payload = buildEmployeeCreatePayload(formData, {
          includeHrDetails: canUpdateEmployees,
        });
        if (canEditCosts) {
          payload.hourlyCostPeriods = buildHourlyCostPeriodInputs(hourlyCostPeriods);
        }
        const result = await onAddEmployee(payload);
        if (result.success) {
          completeEmployeeSubmit();
        } else {
          setEmployeeErrors({ submit: result.error || 'Failed to create employee' });
        }
      }
    } finally {
      finishEmployeeSubmit();
    }
  };

  const confirmDelete = (employee: User) => {
    confirmEmployeeDelete(employee);
  };

  const handleDelete = async () => {
    if (!employeeToDelete || isDeleting) return;
    startEmployeeDelete();
    try {
      const result = await onDeleteEmployee(employeeToDelete.id);
      if (result.success) {
        completeEmployeeDelete();
      } else {
        failEmployeeDelete(result.error || 'Failed to delete employee');
      }
    } catch (err) {
      failEmployeeDelete(err instanceof Error ? err.message : 'Failed to delete employee');
    }
  };

  return (
    <div className="space-y-8">
      <EmployeeEditorModal
        prefix="internal-employee"
        copy={{
          title: t(
            editingEmployee ? 'internalEmployees.editEmployee' : 'internalEmployees.addEmployee',
          ),
          cancel: t('common:buttons.cancel'),
          save: t('internalEmployees.saveChanges'),
        }}
        model={{
          isOpen: isModalOpen,
          editingEmployee,
          formData,
          errors,
          hourlyCostPeriods,
          hourlyCostStatus: {
            loading: isHourlyCostPeriodsLoading,
            error: hourlyCostPeriodsLoadError,
          },
          departmentValue: getEmployeeDepartmentDisplay(editingEmployee, workUnits),
          responsibleUserOptions,
          currency,
          isSubmitting,
        }}
        access={{
          showSave: !editingEmployee || canUpdateEmployees || canEditCosts,
          editCosts: canEditCosts,
          viewCosts: canViewCosts,
          updateCosts: canUpdateCosts,
          identityReadOnly,
          editHrDetails: canUpdateEmployees,
          editFullName: editingEmployee ? canUpdateEmployees : canCreateEmployees,
        }}
        actions={{
          close: closeEmployeeModal,
          submit: handleSubmit,
          setFormData,
          setHourlyCostPeriods,
        }}
      />

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={isDeleteConfirmOpen}
        onClose={() => {
          if (isDeleting) return;
          completeEmployeeDelete();
        }}
        onConfirm={() => {
          void handleDelete();
        }}
        isDeleting={isDeleting}
        title={t('internalEmployees.deleteEmployee')}
        description={
          <>
            <span>
              {t('internalEmployees.deleteConfirmMessage', { name: employeeToDelete?.name })}
            </span>
            {deleteError ? (
              <span className="mt-3 block text-destructive">{deleteError}</span>
            ) : null}
          </>
        }
      />

      {/* Header */}
      <PageHeader
        title={
          <span ref={heading} tabIndex={-1}>
            {t('internalEmployees.title')}
          </span>
        }
        primaryAction={
          canCreateEmployees && (
            <HeaderAddButton actionSize="tall" onClick={openAddModal}>
              {t('internalEmployees.addEmployee')}
            </HeaderAddButton>
          )
        }
      />

      <InternalEmployeesTable
        employees={allEmployees}
        workUnits={workUnits}
        responsibleUserOptions={responsibleUserOptions}
        currency={currency}
        permissions={{
          canViewCosts,
          canEditCosts,
          canManageEmployeeAssignments,
          canUpdateEmployees,
          canDeleteEmployees,
        }}
        onManageEmployee={setManagingEmployee}
        onEditEmployee={openEditModal}
        onDeleteEmployee={confirmDelete}
      />

      {target && (
        <UserTaskAssignmentsDialog
          key={target.id}
          user={target}
          clients={clients}
          projects={projects}
          tasks={tasks}
          permissions={permissions}
          onClose={() => setManagingEmployee(null)}
          onRestoreFocus={() => {
            const row = document.getElementById(employeeRowId(target.id));
            const actions = row?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
            (actions ?? heading.current)?.focus();
          }}
        />
      )}
    </div>
  );
};

export default InternalEmployeesView;
