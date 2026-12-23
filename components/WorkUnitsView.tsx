import {
  Building2,
  type LucideIcon,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  UserRoundCog,
  UsersRound,
} from 'lucide-react';
import type React from 'react';
import { useMemo, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCurrentUserId } from '../contexts/useCurrentUserId';
import { workUnitsApi } from '../services/api/workUnits';
import type { User, WorkUnit, WorkUnitMutationPayload } from '../types';
import { hasPermission, hasScopedActionPermission } from '../utils/permissions';
import { toastError } from '../utils/toast';
import HeaderAddButton from './shared/HeaderAddButton';
import MemberAvatarGroup from './shared/MemberAvatarGroup';
import Modal from './shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from './shared/ModalLayout';
import SelectControl, { type Option } from './shared/SelectControl';
import UserAssignmentModal from './shared/UserAssignmentModal';

export interface WorkUnitPayload {
  name: string;
  managerIds: string[];
  description: string;
}

export interface WorkUnitsViewProps {
  workUnits: WorkUnit[];
  users: User[];
  permissions: string[];
  onAddWorkUnit: (data: WorkUnitPayload) => Promise<string | void>;
  onUpdateWorkUnit: (id: string, updates: WorkUnitMutationPayload) => Promise<void>;
  onDeleteWorkUnit: (id: string) => Promise<void>;
  refreshWorkUnits: () => Promise<void>;
}

type WorkUnitsState = {
  selectedId?: string;
  dialog: 'create' | 'edit' | 'managers' | 'members' | 'delete' | null;
  name: string;
  selectedManagerIds: string[];
  description: string;
  errors: Record<string, string>;
  isSubmitting: boolean;
  isDeleting: boolean;
};

type WorkUnitsAction =
  | { type: 'select'; id?: string }
  | { type: 'openCreate' | 'openAssignments' | 'confirmDelete' | 'close' }
  | { type: 'openEdit' | 'openManagerAssignments'; unit: WorkUnit }
  | { type: 'setName'; name: string }
  | { type: 'setSelectedManagerIds'; selectedManagerIds: string[] }
  | { type: 'setDescription'; description: string }
  | { type: 'setErrors'; errors: Record<string, string> }
  | { type: 'clearError'; field: string }
  | { type: 'setSubmitting'; isSubmitting: boolean }
  | { type: 'setDeleting'; isDeleting: boolean };

interface WorkUnitFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => Promise<void>;
  title: React.ReactNode;
  descriptionText: React.ReactNode;
  titleIcon: React.ReactNode;
  submitLabel: React.ReactNode;
  submitDisabled?: boolean;
  showManagers?: boolean;
  managersRequired?: boolean;
  nameInputId: string;
  managersInputId?: string;
  descriptionInputId: string;
  name: string;
  selectedManagerIds?: string[];
  description: string;
  errors: Record<string, string>;
  isSubmitting: boolean;
  managerOptions?: Option[];
  t: (key: string) => string;
  onNameChange: (name: string) => void;
  onSelectedManagerIdsChange?: (managerIds: string[]) => void;
  onDescriptionChange: (description: string) => void;
  onClearError: (field: string) => void;
}

const EMPTY_MANAGER_IDS: string[] = [];
const EMPTY_MANAGER_OPTIONS: Option[] = [];

const WorkUnitFormModal = ({
  isOpen,
  onClose,
  onSubmit,
  title,
  descriptionText,
  titleIcon,
  submitLabel,
  submitDisabled = false,
  showManagers = false,
  managersRequired = false,
  nameInputId,
  managersInputId,
  descriptionInputId,
  name,
  selectedManagerIds = EMPTY_MANAGER_IDS,
  description,
  errors,
  isSubmitting,
  managerOptions = EMPTY_MANAGER_OPTIONS,
  t,
  onNameChange,
  onSelectedManagerIdsChange,
  onDescriptionChange,
  onClearError,
}: WorkUnitFormModalProps) => (
  <Modal isOpen={isOpen} onClose={onClose} ariaLabel={null}>
    {() => (
      <ModalContent size="lg">
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <ModalHeader>
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                {titleIcon}
              </span>
              <div className="min-w-0 space-y-1">
                <ModalTitle>{title}</ModalTitle>
                <ModalDescription>{descriptionText}</ModalDescription>
              </div>
            </div>
            <ModalCloseButton onClick={onClose} disabled={isSubmitting} />
          </ModalHeader>

          <ModalBody className="space-y-5">
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor={nameInputId} required>
                {t('hr:competenceCenters.unitName')}
              </FieldLabel>
              <Input
                id={nameInputId}
                type="text"
                value={name}
                onChange={(e) => {
                  onNameChange(e.target.value);
                  if (errors.name) onClearError('name');
                }}
                aria-invalid={Boolean(errors.name)}
                aria-label={t('hr:competenceCenters.unitName')}
                className="font-semibold"
                required
                disabled={isSubmitting}
              />
              <FieldError className="text-xs">{errors.name}</FieldError>
            </Field>

            {showManagers && managersInputId && onSelectedManagerIdsChange && (
              <div className="space-y-2">
                <SelectControl
                  id={managersInputId}
                  label={t('hr:competenceCenters.managers')}
                  required={managersRequired}
                  options={managerOptions}
                  value={selectedManagerIds}
                  onChange={(val) => {
                    onSelectedManagerIdsChange(val as string[]);
                    if (errors.managers) onClearError('managers');
                  }}
                  isMulti={true}
                  searchable={true}
                  placeholder={t('hr:competenceCenters.selectManagers')}
                  disabled={isSubmitting}
                  buttonClassName={
                    errors.managers
                      ? 'border-destructive focus-visible:ring-destructive/20'
                      : undefined
                  }
                />
                <FieldError className="text-xs">{errors.managers}</FieldError>
              </div>
            )}

            <Field>
              <FieldLabel htmlFor={descriptionInputId}>
                {t('hr:competenceCenters.description')}
              </FieldLabel>
              <Textarea
                id={descriptionInputId}
                value={description}
                onChange={(e) => onDescriptionChange(e.target.value)}
                aria-label={t('hr:competenceCenters.description')}
                className="min-h-24 resize-y"
                disabled={isSubmitting}
              />
            </Field>
          </ModalBody>

          <ModalFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              {t('common:buttons.cancel')}
            </Button>
            <Button type="submit" disabled={submitDisabled || isSubmitting}>
              {isSubmitting ? t('common:buttons.saving') : submitLabel}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    )}
  </Modal>
);

const createWorkUnitsState = (selectedId?: string): WorkUnitsState => ({
  selectedId,
  dialog: null,
  name: '',
  selectedManagerIds: [],
  description: '',
  errors: {},
  isSubmitting: false,
  isDeleting: false,
});

const workUnitsReducer = (state: WorkUnitsState, action: WorkUnitsAction): WorkUnitsState => {
  switch (action.type) {
    case 'select':
      return createWorkUnitsState(action.id);
    case 'openCreate':
      return { ...createWorkUnitsState(state.selectedId), dialog: 'create' };
    case 'openEdit':
      return {
        ...state,
        dialog: 'edit',
        name: action.unit.name,
        description: action.unit.description || '',
        errors: {},
      };
    case 'openManagerAssignments':
      return {
        ...state,
        selectedManagerIds: action.unit.managers.map((manager) => manager.id),
        dialog: 'managers',
      };
    case 'openAssignments':
      return { ...state, dialog: 'members' };
    case 'confirmDelete':
      return { ...state, dialog: 'delete' };
    case 'close':
      return { ...state, dialog: null };
    case 'setName':
      return { ...state, name: action.name };
    case 'setSelectedManagerIds':
      return { ...state, selectedManagerIds: action.selectedManagerIds };
    case 'setDescription':
      return { ...state, description: action.description };
    case 'setErrors':
      return { ...state, errors: action.errors };
    case 'clearError':
      return { ...state, errors: { ...state.errors, [action.field]: '' } };
    case 'setSubmitting':
      return { ...state, isSubmitting: action.isSubmitting };
    case 'setDeleting':
      return { ...state, isDeleting: action.isDeleting };
  }
};

function AssignmentRow({
  unitName,
  label,
  icon: Icon,
  people,
  fallback,
  action,
  onManage,
}: {
  unitName: string;
  label: string;
  icon: LucideIcon;
  people?: WorkUnit['members'];
  fallback: string;
  action: string;
  onManage?: () => void;
}) {
  return (
    <section aria-label={`${label}: ${unitName}`} className="flex items-stretch border-t text-sm">
      <h3 className="flex w-44 shrink-0 items-center gap-2 border-r bg-muted/30 px-4 py-3 font-medium whitespace-nowrap">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        {label}
      </h3>
      <div className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
        {people?.length ? (
          <>
            <MemberAvatarGroup members={people} className="shrink-0" />
            <span className="truncate" aria-hidden="true">
              {people.map((person) => person.name).join(', ')}
            </span>
          </>
        ) : (
          <span className="truncate text-muted-foreground">{fallback}</span>
        )}
        {onManage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto min-w-36"
            onClick={onManage}
            aria-label={`${action}: ${unitName}`}
          >
            {action}
          </Button>
        )}
      </div>
    </section>
  );
}

function WorkUnitsEmptyState({ canCreate }: { canCreate: boolean }) {
  const { t } = useTranslation('hr');
  return (
    <Empty className="min-h-72 border border-border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Building2 aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>
          <h2>
            {canCreate
              ? t('competenceCenters.noCompetenceCentersCreated')
              : t('competenceCenters.noCompetenceCentersAssigned')}
          </h2>
        </EmptyTitle>
        <EmptyDescription>
          {canCreate
            ? t('competenceCenters.noCompetenceCentersCreatedDescription')
            : t('competenceCenters.noCompetenceCentersAssignedDescription')}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

const WorkUnitManagerAssignmentModal: React.FC<{
  isOpen: boolean;
  unit: WorkUnit | null;
  managerOptions: Option[];
  selectedManagerIds: string[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (event: React.FormEvent) => Promise<void>;
  onSelectedManagerIdsChange: (managerIds: string[]) => void;
}> = ({
  isOpen,
  unit,
  managerOptions,
  selectedManagerIds,
  isSubmitting,
  onClose,
  onSubmit,
  onSelectedManagerIdsChange,
}) => {
  const { t } = useTranslation(['hr', 'common']);

  return (
    <Modal isOpen={isOpen} onClose={onClose} ariaLabel={null}>
      {() => (
        <ModalContent size="lg">
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            <ModalHeader>
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <UserRoundCog className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1">
                  <ModalTitle>{t('hr:competenceCenters.manageManagers')}</ModalTitle>
                  <ModalDescription>
                    {t('hr:competenceCenters.manageManagersDescription', { name: unit?.name })}
                  </ModalDescription>
                </div>
              </div>
              <ModalCloseButton onClick={onClose} disabled={isSubmitting} />
            </ModalHeader>

            <ModalBody className="space-y-5">
              <SelectControl
                id="work-unit-manager-assignments"
                label={t('hr:competenceCenters.managers')}
                options={managerOptions}
                value={selectedManagerIds}
                onChange={(value) => onSelectedManagerIdsChange(value as string[])}
                isMulti={true}
                searchable={true}
                placeholder={t('hr:competenceCenters.selectManagers')}
                disabled={isSubmitting}
              />
            </ModalBody>

            <ModalFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                {t('common:buttons.cancel')}
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? t('common:buttons.saving') : t('hr:competenceCenters.saveManagers')}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      )}
    </Modal>
  );
};

const WorkUnitDeleteConfirmModal: React.FC<{
  isOpen: boolean;
  unit: WorkUnit | null;
  isDeleting: boolean;
  onClose: () => void;
  onDelete: () => void;
}> = ({ isOpen, unit, isDeleting, onClose, onDelete }) => {
  const { t } = useTranslation(['hr', 'common']);

  return (
    <Modal isOpen={isOpen} onClose={onClose} ariaLabel={null}>
      {() => (
        <ModalContent size="sm">
          <ModalHeader className="justify-center text-center">
            <div className="space-y-3">
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <TriangleAlert className="size-5" aria-hidden="true" />
              </div>
              <ModalTitle className="justify-center">
                {t('hr:competenceCenters.deleteCompetenceCenter')}
              </ModalTitle>
            </div>
          </ModalHeader>
          <ModalBody className="text-center text-muted-foreground text-sm leading-relaxed">
            {t('hr:competenceCenters.deleteConfirmMessage', { name: unit?.name })}
          </ModalBody>
          <ModalFooter className="grid grid-cols-2 sm:flex">
            <Button type="button" variant="outline" onClick={onClose} disabled={isDeleting}>
              {t('common:buttons.cancel')}
            </Button>
            <Button type="button" variant="destructive" onClick={onDelete} disabled={isDeleting}>
              {isDeleting ? t('common:buttons.saving') : t('hr:competenceCenters.yesDelete')}
            </Button>
          </ModalFooter>
        </ModalContent>
      )}
    </Modal>
  );
};

const WorkUnitsView: React.FC<WorkUnitsViewProps> = ({
  workUnits,
  users,
  permissions,
  onAddWorkUnit,
  onUpdateWorkUnit,
  onDeleteWorkUnit,
  refreshWorkUnits,
}) => {
  const { t } = useTranslation(['hr', 'common', 'form']);
  const currentUserId = useCurrentUserId();
  const [state, dispatch] = useReducer(workUnitsReducer, workUnits[0]?.id, createWorkUnitsState);
  const {
    selectedId,
    dialog,
    name,
    selectedManagerIds,
    description,
    errors,
    isSubmitting,
    isDeleting,
  } = state;

  const unit = workUnits.find((item) => item.id === selectedId) ?? workUnits[0];
  // An external refresh can remove the open center. Never move a pending dialog to its replacement.
  if (dialog !== 'create' && selectedId !== unit?.id) {
    dispatch({ type: 'select', id: unit?.id });
  }
  const memberCount = unit?.userCount ?? unit?.members?.length ?? 0;
  const canCreate = hasScopedActionPermission(permissions, 'hr.work_units', 'create');
  const managesUnit = unit?.managers.some((manager) => manager.id === currentUserId) ?? false;
  const canChange = (action: 'update' | 'delete') =>
    hasPermission(permissions, `hr.work_units_all.${action}`) ||
    (managesUnit && hasPermission(permissions, `hr.work_units.${action}`));
  const canUpdate = canChange('update');
  const canDelete = canChange('delete');
  const canAssign = canUpdate && hasPermission(permissions, 'hr.work_units.assign');

  const closeDialog = () => {
    if (!isSubmitting && !isDeleting) dispatch({ type: 'close' });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const newErrors: Record<string, string> = {};
    if (!name?.trim()) newErrors.name = t('common:validation.unitNameRequired');
    if (selectedManagerIds.length === 0)
      newErrors.managers = t('common:validation.managersRequired');

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'setErrors', errors: newErrors });
      return;
    }

    dispatch({ type: 'setSubmitting', isSubmitting: true });
    try {
      const id = await onAddWorkUnit({ name, managerIds: selectedManagerIds, description });
      dispatch({ type: 'select', id: id || selectedId });
    } finally {
      dispatch({ type: 'setSubmitting', isSubmitting: false });
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const newErrors: Record<string, string> = {};
    if (!name?.trim()) newErrors.name = t('common:validation.unitNameRequired');

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'setErrors', errors: newErrors });
      return;
    }

    if (!unit || !name) return;
    dispatch({ type: 'setSubmitting', isSubmitting: true });
    try {
      await onUpdateWorkUnit(unit.id, { name, description });
      dispatch({ type: 'close' });
    } finally {
      dispatch({ type: 'setSubmitting', isSubmitting: false });
    }
  };

  const handleDelete = async () => {
    if (!unit) return;
    if (isDeleting) return;
    dispatch({ type: 'setDeleting', isDeleting: true });
    try {
      await onDeleteWorkUnit(unit.id);
      dispatch({ type: 'close' });
    } finally {
      dispatch({ type: 'setDeleting', isDeleting: false });
    }
  };

  const handleManagerUpdate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!unit || isSubmitting) return;

    dispatch({ type: 'setSubmitting', isSubmitting: true });
    try {
      await onUpdateWorkUnit(unit.id, { managerIds: selectedManagerIds });
      dispatch({ type: 'close' });
    } catch (error) {
      console.error('Failed to update competence center managers', error);
      toastError(t('hr:competenceCenters.failedToSaveManagers'));
    } finally {
      dispatch({ type: 'setSubmitting', isSubmitting: false });
    }
  };

  const loadAssignedUnitUserIds = (signal?: AbortSignal) => {
    if (!unit) return Promise.resolve([]);
    return workUnitsApi.getUsers(unit.id, signal);
  };

  const saveAssignedUnitUserIds = async (userIds: string[]) => {
    if (!unit) return;
    await workUnitsApi.updateUsers(unit.id, userIds);
    await refreshWorkUnits();
  };

  const managerOptions = useMemo(() => {
    if (dialog !== 'create' && dialog !== 'managers') return EMPTY_MANAGER_OPTIONS;
    const options = users.map((user) => ({ id: user.id, name: user.name }));
    if (dialog === 'create' || !unit) return options;
    const knownManagerIds = new Set(options.map((option) => option.id));
    for (const manager of unit.managers) {
      if (knownManagerIds.has(manager.id)) continue;
      knownManagerIds.add(manager.id);
      options.push(manager);
    }
    return options;
  }, [dialog, unit, users]);

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            {t('hr:competenceCenters.title')}
            {workUnits.length > 0 && (
              <Badge
                variant="secondary"
                className="tabular-nums"
                aria-label={`${workUnits.length} ${t('hr:competenceCenters.title')}`}
              >
                {workUnits.length}
              </Badge>
            )}
          </span>
        }
      />
      {(unit || canCreate) && (
        <div className="flex items-center justify-between gap-3">
          {unit && (
            <Select value={unit.id} onValueChange={(id) => dispatch({ type: 'select', id })}>
              <SelectTrigger
                className="h-10 min-w-0 flex-1 sm:max-w-xs"
                aria-label={t('hr:competenceCenters.select')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {workUnits.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    <span className="max-w-md truncate" title={item.name}>
                      {item.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {(canCreate || canUpdate || canDelete) && (
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {unit && canUpdate && (
                <Button
                  variant="outline"
                  aria-label={`${t('common:buttons.edit')}: ${unit.name}`}
                  onClick={() => dispatch({ type: 'openEdit', unit })}
                >
                  <Pencil /> {t('common:buttons.edit')}
                </Button>
              )}
              {unit && canDelete && (
                <Button
                  variant="outline"
                  aria-label={`${t('common:buttons.delete')}: ${unit.name}`}
                  onClick={() => dispatch({ type: 'confirmDelete' })}
                >
                  <Trash2 /> {t('common:buttons.delete')}
                </Button>
              )}
              {canCreate && (
                <HeaderAddButton onClick={() => dispatch({ type: 'openCreate' })}>
                  {t('hr:competenceCenters.newCompetenceCenter')}
                </HeaderAddButton>
              )}
            </div>
          )}
        </div>
      )}
      {unit ? (
        <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
          <div className="space-y-1 p-4">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-base font-semibold" title={unit.name}>
                {unit.name}
              </h2>
              <Badge variant="secondary">
                {t('hr:competenceCenters.memberCount', { count: memberCount })}
              </Badge>
            </div>
            {unit.description && (
              <p className="text-sm wrap-anywhere text-muted-foreground">{unit.description}</p>
            )}
          </div>
          <AssignmentRow
            unitName={unit.name}
            label={t('hr:competenceCenters.managers')}
            icon={UserRoundCog}
            people={unit.managers}
            fallback={t('hr:competenceCenters.noManagersAssigned')}
            action={t('hr:competenceCenters.manageManagers')}
            onManage={
              canUpdate ? () => dispatch({ type: 'openManagerAssignments', unit }) : undefined
            }
          />
          <AssignmentRow
            unitName={unit.name}
            label={t('hr:competenceCenters.members')}
            icon={UsersRound}
            people={unit.members}
            fallback={
              memberCount
                ? t('hr:competenceCenters.memberCount', { count: memberCount })
                : t('hr:competenceCenters.noMembersAssigned')
            }
            action={t('hr:competenceCenters.manageMembers')}
            onManage={canAssign ? () => dispatch({ type: 'openAssignments' }) : undefined}
          />
        </div>
      ) : (
        <WorkUnitsEmptyState canCreate={canCreate} />
      )}
      <WorkUnitFormModal
        isOpen={dialog === 'create' && canCreate}
        onClose={closeDialog}
        onSubmit={handleCreate}
        title={t('hr:competenceCenters.newCompetenceCenter')}
        descriptionText={t('hr:competenceCenters.createDescription')}
        titleIcon={<Plus className="size-5" aria-hidden="true" />}
        submitLabel={t('hr:competenceCenters.createUnit')}
        submitDisabled={selectedManagerIds.length === 0}
        showManagers
        managersRequired
        nameInputId="work-unit-create-name"
        managersInputId="work-unit-create-managers"
        descriptionInputId="work-unit-create-description"
        name={name}
        selectedManagerIds={selectedManagerIds}
        description={description}
        errors={errors}
        isSubmitting={isSubmitting}
        managerOptions={managerOptions}
        t={t}
        onNameChange={(nextName) => dispatch({ type: 'setName', name: nextName })}
        onSelectedManagerIdsChange={(managerIds) =>
          dispatch({ type: 'setSelectedManagerIds', selectedManagerIds: managerIds })
        }
        onDescriptionChange={(nextDescription) =>
          dispatch({ type: 'setDescription', description: nextDescription })
        }
        onClearError={(field) => dispatch({ type: 'clearError', field })}
      />

      <WorkUnitFormModal
        isOpen={dialog === 'edit' && !!unit && canUpdate}
        onClose={closeDialog}
        onSubmit={handleUpdate}
        title={t('hr:competenceCenters.editCompetenceCenter')}
        descriptionText={t('hr:competenceCenters.editDescription')}
        titleIcon={<Pencil className="size-5" aria-hidden="true" />}
        submitLabel={t('hr:competenceCenters.saveChanges')}
        nameInputId="work-unit-edit-name"
        descriptionInputId="work-unit-edit-description"
        name={name}
        description={description}
        errors={errors}
        isSubmitting={isSubmitting}
        t={t}
        onNameChange={(nextName) => dispatch({ type: 'setName', name: nextName })}
        onDescriptionChange={(nextDescription) =>
          dispatch({ type: 'setDescription', description: nextDescription })
        }
        onClearError={(field) => dispatch({ type: 'clearError', field })}
      />

      <WorkUnitManagerAssignmentModal
        isOpen={dialog === 'managers' && !!unit && canUpdate}
        unit={unit ?? null}
        managerOptions={managerOptions}
        selectedManagerIds={selectedManagerIds}
        isSubmitting={isSubmitting}
        onClose={closeDialog}
        onSubmit={handleManagerUpdate}
        onSelectedManagerIdsChange={(managerIds) =>
          dispatch({ type: 'setSelectedManagerIds', selectedManagerIds: managerIds })
        }
      />

      <UserAssignmentModal
        isOpen={dialog === 'members' && !!unit && canAssign}
        onClose={closeDialog}
        users={users}
        loadAssignedUserIds={loadAssignedUnitUserIds}
        saveAssignedUserIds={saveAssignedUnitUserIds}
        entityLabel={t('hr:competenceCenters.title')}
        entityName={unit?.name || ''}
        title={t('hr:competenceCenters.manageMembers')}
        description={t('hr:competenceCenters.addRemoveUsers', { name: unit?.name })}
        loadErrorMessage={t('hr:competenceCenters.failedToLoadUnitUsers')}
        saveErrorMessage={t('hr:competenceCenters.failedToSaveAssignments')}
        saveButtonLabel={t('hr:competenceCenters.saveAssignments')}
        disabled={!canAssign}
      />

      <WorkUnitDeleteConfirmModal
        isOpen={dialog === 'delete' && !!unit && canDelete}
        unit={unit ?? null}
        isDeleting={isDeleting}
        onClose={closeDialog}
        onDelete={handleDelete}
      />
    </div>
  );
};

export default WorkUnitsView;
