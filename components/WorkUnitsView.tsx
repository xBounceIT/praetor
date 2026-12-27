import { Building2, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import type React from 'react';
import { useMemo, useReducer, useRef, useEffect } from 'react';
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
import type { WorkUnitRefreshOptions } from '../hooks/handlers/userHandlers';
import { ApiError } from '../services/api/client';
import { workUnitsApi } from '../services/api/workUnits';
import type { User, WorkUnit, WorkUnitMutationPayload } from '../types';
import { createBrowserUuid } from '../utils/browserUuid';
import { hasPermission, hasScopedActionPermission } from '../utils/permissions';
import { toastError, toastWarning } from '../utils/toast';
import WorkUnitPeopleColumn from './HR/WorkUnitPeopleColumn';
import HeaderAddButton from './shared/HeaderAddButton';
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
  onAddWorkUnit: (data: WorkUnitPayload, key: string) => Promise<string | void>;
  onUpdateWorkUnit: (id: string, updates: WorkUnitMutationPayload, key: string) => Promise<void>;
  onDeleteWorkUnit: (id: string, version: string | undefined, key: string) => Promise<void>;
  refreshWorkUnits: (options?: WorkUnitRefreshOptions) => Promise<WorkUnit[] | void>;
}

type WorkUnitsState = {
  selectedId?: string;
  snapshot?: WorkUnit;
  memberFallbacks?: WorkUnit['members'];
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
  | { type: 'loadMembers'; id: string; members: WorkUnit['members'] }
  | {
      type: 'openCreate' | 'openAssignments' | 'close';
    }
  | {
      type: 'openEdit' | 'confirmDelete' | 'openManagerAssignments' | 'refreshManagers';
      unit: WorkUnit;
    }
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
        snapshot: action.unit,
        name: action.unit.name,
        description: action.unit.description || '',
        errors: {},
      };
    case 'openManagerAssignments':
      return { ...state, dialog: 'managers', snapshot: action.unit };
    case 'refreshManagers':
      return state.dialog === 'managers' && state.selectedId === action.unit.id
        ? { ...state, snapshot: action.unit }
        : state;
    case 'openAssignments':
      return { ...state, dialog: 'members', memberFallbacks: undefined };
    case 'loadMembers':
      return state.dialog === 'members' && state.selectedId === action.id
        ? { ...state, memberFallbacks: action.members }
        : state;
    case 'confirmDelete':
      return { ...state, dialog: 'delete', snapshot: action.unit };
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

function WorkUnitsEmptyState({ canCreate }: { canCreate: boolean }) {
  const { t } = useTranslation('hr');
  return (
    <Empty className="min-h-72">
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
  const canCreate = hasScopedActionPermission(permissions, 'hr.work_units', 'create');
  const managesUnit = unit?.managers.some((manager) => manager.id === currentUserId) ?? false;
  const canChange = (action: 'update' | 'delete') =>
    hasPermission(permissions, `hr.work_units_all.${action}`) ||
    (managesUnit && hasPermission(permissions, `hr.work_units.${action}`));
  const canUpdate = canChange('update');
  const canDelete = canChange('delete');
  const canAssign = canUpdate && hasPermission(permissions, 'hr.work_units.assign');

  // Keep the same intent when the response was lost and the dialog stays open.
  const intent = useRef<{ input: string; key: string; started: number } | null>(null);
  useEffect(() => {
    intent.current = null;
  }, [dialog, selectedId, currentUserId]);
  const intentKey = (payload: unknown) => {
    const input = JSON.stringify([currentUserId, dialog, selectedId, payload]);
    if (intent.current?.input !== input)
      intent.current = { input, key: createBrowserUuid(), started: Date.now() };
    if (Date.now() - intent.current.started >= 86400000)
      throw new Error(t('hr:competenceCenters.intentExpired'));
    return intent.current.key;
  };
  const showError = async (error: unknown) => {
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
      toastError(t('hr:competenceCenters.changed'));
      await refreshWorkUnits();
    } else
      toastError(error instanceof Error ? error.message : t('hr:competenceCenters.failedToSave'));
  };
  const closeDialog = () => {
    if (!isSubmitting && !isDeleting) dispatch({ type: 'close' });
  };

  const validateName = (): Record<string, string> => {
    if (!name.trim()) return { name: t('common:validation.unitNameRequired') };
    if (Array.from(name).length > 255)
      return { name: t('common:validation.maxLength', { max: 255 }) };
    return {};
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const newErrors = validateName();
    if (selectedManagerIds.length === 0)
      newErrors.managers = t('common:validation.managersRequired');

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'setErrors', errors: newErrors });
      return;
    }

    dispatch({ type: 'setSubmitting', isSubmitting: true });
    try {
      const payload = { name, managerIds: selectedManagerIds, description };
      const id = await onAddWorkUnit(payload, intentKey(payload));
      dispatch({ type: 'select', id: id || selectedId });
    } catch (error) {
      await showError(error);
    } finally {
      dispatch({ type: 'setSubmitting', isSubmitting: false });
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const newErrors = validateName();

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'setErrors', errors: newErrors });
      return;
    }

    if (!unit || !name) return;
    dispatch({ type: 'setSubmitting', isSubmitting: true });
    try {
      const payload = { name, description, expectedDetailsVersion: state.snapshot?.detailsVersion };
      await onUpdateWorkUnit(unit.id, payload, intentKey(payload));
      dispatch({ type: 'close' });
    } catch (error) {
      await showError(error);
    } finally {
      dispatch({ type: 'setSubmitting', isSubmitting: false });
    }
  };

  const handleDelete = async () => {
    if (!unit) return;
    if (isDeleting) return;
    dispatch({ type: 'setDeleting', isDeleting: true });
    try {
      const version = state.snapshot?.version;
      await onDeleteWorkUnit(unit.id, version, intentKey(version));
      dispatch({ type: 'close' });
    } catch (error) {
      await showError(error);
    } finally {
      dispatch({ type: 'setDeleting', isDeleting: false });
    }
  };

  const loadAssignedUnitUserIds = async (signal?: AbortSignal) => {
    if (!unit) return [];
    const ids = await workUnitsApi.getUsers(unit.id, signal);
    if (signal?.aborted) return [];

    // The directory and the roster load independently. Only supplement current assignments.
    const missing = new Set(ids);
    for (const user of users) missing.delete(user.id);
    let members = unit.members?.filter((member) => missing.has(member.id)) ?? [];
    if (members.length !== missing.size) {
      // A concurrent edit may have introduced members absent from both local lists.
      const current = (await refreshWorkUnits({ signal }))?.find((item) => item.id === unit.id);
      if (signal?.aborted) return [];
      members = current?.members?.filter((member) => missing.has(member.id)) ?? [];
      if (members.length !== missing.size) throw new Error('Work unit members unavailable');
    }
    dispatch({ type: 'loadMembers', id: unit.id, members });
    return ids;
  };

  const saveAssignedUnitUserIds = async (userIds: string[], expectedUserIds: string[]) => {
    if (!unit) return;
    await workUnitsApi.updateUsers(
      unit.id,
      userIds,
      expectedUserIds,
      intentKey({ userIds, expectedUserIds }),
    );
    const removed = new Set(expectedUserIds);
    for (const id of userIds) removed.delete(id);
    const removedUserIds = users
      .filter((user) => user.department && removed.has(user.id))
      .map((user) => user.id);
    if (!(await refreshWorkUnits({ removedUserIds }))) {
      toastWarning(t('hr:competenceCenters.assignmentsRefreshFailed'));
    }
  };

  const assignmentOptions = useMemo(() => {
    if (dialog === 'create') return users.map(({ id, name }) => ({ id, name }));
    const assigned = dialog === 'members' ? state.memberFallbacks : unit?.managers;
    if (dialog !== 'members' && dialog !== 'managers') return EMPTY_MANAGER_OPTIONS;
    if (!assigned?.length) return users;
    const knownIds = new Set(users.map((user) => user.id));
    return [...users, ...assigned.filter((person) => !knownIds.has(person.id))];
  }, [dialog, state.memberFallbacks, unit, users]);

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
                title={unit.name}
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
                  onClick={() => dispatch({ type: 'confirmDelete', unit })}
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
        <div key={unit.id} className="grid grid-cols-2 gap-8">
          <WorkUnitPeopleColumn
            unit={unit}
            kind="managers"
            onManage={
              canUpdate ? () => dispatch({ type: 'openManagerAssignments', unit }) : undefined
            }
          />
          <WorkUnitPeopleColumn
            unit={unit}
            kind="members"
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
        managerOptions={assignmentOptions}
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

      <UserAssignmentModal
        key={`managers-${unit?.id}`}
        isOpen={dialog === 'managers' && !!unit && canUpdate}
        onClose={closeDialog}
        users={assignmentOptions}
        loadAssignedUserIds={async () =>
          state.snapshot?.managers.map((manager) => manager.id) ?? []
        }
        conflictReload={{
          message: t('hr:competenceCenters.assignmentConflict'),
          load: async () => {
            const current = (await refreshWorkUnits())?.find((item) => item.id === unit?.id);
            if (!current) throw new Error('Work unit unavailable');
            dispatch({ type: 'refreshManagers', unit: current });
            return current.managers.map((manager) => manager.id);
          },
        }}
        saveAssignedUserIds={async (managerIds, expectedManagerIds) => {
          if (!unit) return;
          const payload = {
            managerIds,
            expectedManagerIds,
            expectedUserIds: state.snapshot?.members?.map((member) => member.id),
          };
          await onUpdateWorkUnit(unit.id, payload, intentKey(payload));
        }}
        entityLabel={t('hr:competenceCenters.title')}
        entityName={unit?.name || ''}
        title={t('hr:competenceCenters.manageManagers')}
        description={t('hr:competenceCenters.manageManagersDescription', { name: unit?.name })}
        saveErrorMessage={t('hr:competenceCenters.failedToSaveManagers')}
        saveButtonLabel={t('hr:competenceCenters.saveManagers')}
        disabled={!canUpdate}
      />

      <UserAssignmentModal
        key={`members-${unit?.id}`}
        isOpen={dialog === 'members' && !!unit && canAssign}
        onClose={closeDialog}
        users={assignmentOptions}
        loadAssignedUserIds={loadAssignedUnitUserIds}
        saveAssignedUserIds={saveAssignedUnitUserIds}
        conflictReload={{
          load: loadAssignedUnitUserIds,
          message: t('hr:competenceCenters.assignmentConflict'),
        }}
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
        unit={state.snapshot ?? null}
        isDeleting={isDeleting}
        onClose={closeDialog}
        onDelete={handleDelete}
      />
    </div>
  );
};

export default WorkUnitsView;
