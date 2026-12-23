import { Unlink2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import HeaderAddButton from '@/components/shared/HeaderAddButton';
import { PageActionRow } from '@/components/shared/PageActionRow';
import SelectControl from '@/components/shared/SelectControl';
import StandardTable, { type Column } from '@/components/shared/StandardTable';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Translate } from '@/i18n';
import { ApiError } from '@/services/api/client';
import { type UserTaskAssignmentDetail, usersApi } from '@/services/api/users';
import type { Client, Project, ProjectTask, User } from '@/types';
import { formatDateOnlyForLocale } from '@/utils/date';
import { formatNumber } from '@/utils/numbers';
import { hasPermission } from '@/utils/permissions';
import { toastSuccess } from '@/utils/toast';
import type { TrackerCatalogs } from '@/utils/trackerCatalogs';

interface UserTaskAssignmentsDialogProps {
  user: User;
  clients: Client[];
  projects: Project[];
  tasks: ProjectTask[];
  permissions: string[];
  onClose: () => void;
  onRestoreFocus: () => void;
}

interface AssignmentDraft {
  catalogs: TrackerCatalogs;
  projectIds: string[];
  savedIds: string[];
  taskIds: string[];
  taskDetails?: UserTaskAssignmentDetail[];
}

interface TaskRow {
  id: string;
  name: string;
  project: string;
  client: string;
  loggedHours: number | null;
  lastEntryDate: string | null;
  entryCount: number | null;
  assignmentSource: string | null;
  taskStatus: string | null;
}

export default function UserTaskAssignmentsDialog({
  user,
  clients,
  projects,
  tasks,
  permissions,
  onClose,
  onRestoreFocus,
}: UserTaskAssignmentsDialogProps) {
  const { t, i18n } = useTranslation(['hr', 'common']);
  const [draft, setDraft] = useState<AssignmentDraft>();
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [isAdding, setIsAdding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<'failed' | 'stale'>();
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (loadState !== 'loading') return;
    let active = true;
    Promise.all([usersApi.getAssignments(user.id, true), usersApi.getTrackerCatalogs(user.id)])
      .then(([assignments, catalogs]) => {
        if (!active) return;
        const ids = [...new Set(assignments.taskIds)];
        setDraft({
          catalogs,
          projectIds: assignments.projectIds,
          savedIds: ids,
          taskIds: ids,
          taskDetails: assignments.taskDetails,
        });
        setLoadState('ready');
      })
      .catch(() => {
        if (active) setLoadState('failed');
      });
    return () => {
      active = false;
    };
  }, [user.id, loadState]);

  const {
    canManageAllUsers,
    assignedIds,
    getTaskContext,
    dirty,
    canChange,
    savedIds,
    taskById,
    canRemove,
    rows,
    eligibleIds,
    canEdit,
    hasOutOfScopeTasks,
  } = getAssignmentRowsAndAccess({ tasks, draft, projects, clients, permissions, t });

  const { assignedProjectIds, options } = getAvailableTaskOptions({
    projects,
    clients,
    draft,
    canManageAllUsers,
    permissions,
    tasks,
    assignedIds,
    getTaskContext,
  });

  const changeTasks = (update: (current: string[]) => string[]) => {
    if (!draft || isSaving) return;
    if (saveError === 'failed') setSaveError(undefined);
    setDraft((current) => current && { ...current, taskIds: update(current.taskIds) });
  };

  const save = async () => {
    if (!draft || !dirty || !canChange || isSaving || saveError === 'stale') return;
    setSaveError(undefined);
    setIsSaving(true);
    try {
      const projectIds = new Set(draft.projectIds);
      const newTaskIds = draft.taskIds.filter((id) => !savedIds.has(id));
      for (const id of newTaskIds) {
        const task = taskById.get(id);
        if (task) projectIds.add(task.projectId);
      }
      const newProjectIds = projectIds.size > assignedProjectIds.size ? [...projectIds] : undefined;
      // The assignments endpoint grants the parent client through the project cascade.
      await usersApi.updateAssignments(user.id, undefined, newProjectIds, draft.taskIds, {
        taskIds: draft.savedIds,
        projectIds: newTaskIds.length ? draft.projectIds : undefined,
      });
      const saved = await usersApi.getAssignments(user.id, true).catch(() => undefined);
      const taskIds = saved?.taskIds ?? draft.taskIds;
      setDraft(
        (current) =>
          current && {
            ...current,
            projectIds: saved?.projectIds ?? [...projectIds],
            savedIds: taskIds,
            taskIds,
            taskDetails: saved?.taskDetails,
          },
      );
      toastSuccess(t('hr:workforce.assignmentsSaved'));
      requestAnimationFrame(() => addButton.current?.focus());
    } catch (error) {
      setSaveError(
        error instanceof ApiError && error.errorCode === 'stale_assignments' ? 'stale' : 'failed',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const columns: Column<TaskRow>[] = getAssignmentColumns(i18n.language, t);
  if (canRemove && rows.some((row) => eligibleIds.has(row.id))) {
    columns.push({
      header: t('hr:workforce.actions'),
      id: 'actions',
      align: 'right',
      sticky: 'right',
      disableSorting: true,
      disableFiltering: true,
      cell: ({ row }) =>
        eligibleIds.has(row.id) ? (
          <Button
            type="button"
            disabled={isSaving}
            aria-label={t('hr:workforce.removeTaskAssociation')}
            onClick={() => {
              changeTasks((current) => current.filter((id) => id !== row.id));
              requestAnimationFrame(() => addButton.current?.focus());
            }}
          >
            <Unlink2 aria-hidden="true" className="size-3.5" />
          </Button>
        ) : (
          '—'
        ),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-4 sm:max-w-5xl sm:p-6"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <div className="shrink-0 space-y-3">
          <DialogHeader className="relative min-w-0 pr-10 text-left">
            <DialogTitle ref={heading} tabIndex={-1} className="text-xl md:text-2xl">
              {t('hr:workforce.assignedTasks')}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {[user.name, user.username].filter(Boolean).join(' · ')}
            </DialogDescription>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute top-0 right-0"
                aria-label={t('common:buttons.close')}
                disabled={isSaving}
              >
                <X aria-hidden="true" />
              </Button>
            </DialogClose>
          </DialogHeader>
          {canChange && (
            <PageActionRow
              action={
                <HeaderAddButton
                  ref={addButton}
                  disabled={isSaving}
                  onClick={() => setIsAdding(true)}
                >
                  {t('hr:workforce.addTaskAssociation')}
                </HeaderAddButton>
              }
            />
          )}
        </div>
        <div className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain">
          {loadState === 'failed' ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-destructive">
                {t('hr:workforce.failedToLoadAssignments')}
              </p>
              <Button variant="outline" onClick={() => setLoadState('loading')}>
                {t('common:buttons.retry')}
              </Button>
            </div>
          ) : (
            <StandardTable<TaskRow>
              title={t('hr:workforce.taskAssignmentsDirectory')}
              viewKey="admin.users.task-assignments"
              data={rows}
              getRowId={(row) => row.id}
              columns={columns}
              defaultRowsPerPage={10}
              isLoading={loadState === 'loading'}
              emptyState={rows.length === 0 ? t('hr:workforce.noAssignedTasks') : undefined}
              popupZIndex={90}
            />
          )}
          {canEdit && hasOutOfScopeTasks && (
            <p className="text-sm text-muted-foreground">
              {t('hr:workforce.taskAssignmentsOutOfScope')}
            </p>
          )}
        </div>
        {(dirty || saveError === 'stale') && (
          <TaskAssignmentFooter
            saveError={saveError}
            isSaving={isSaving}
            canChange={canChange}
            onSave={save}
            onCancel={() => {
              if (draft) changeTasks(() => draft.savedIds);
              addButton.current?.focus();
            }}
            onReload={() => {
              setSaveError(undefined);
              setDraft(undefined);
              setLoadState('loading');
              heading.current?.focus();
            }}
          />
        )}
        {isAdding && canChange && (
          <AddTaskAssociationDialog
            options={options}
            onClose={() => setIsAdding(false)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              addButton.current?.focus();
            }}
            onConfirm={(id) => {
              if (!options.some((option) => option.id === id)) return;
              changeTasks((current) => (current.includes(id) ? current : [...current, id]));
              setIsAdding(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function getAvailableTaskOptions({
  projects,
  clients,
  draft,
  canManageAllUsers,
  permissions,
  tasks,
  assignedIds,
  getTaskContext,
}: {
  projects: Project[];
  clients: Client[];
  draft: AssignmentDraft | undefined;
  canManageAllUsers: boolean;
  permissions: string[];
  tasks: ProjectTask[];
  assignedIds: Set<string>;
  getTaskContext: (task: ProjectTask | undefined) => {
    project: string | undefined;
    client: string | undefined;
  };
}) {
  const availableProjectById = new Map(projects.map((project) => [project.id, project]));
  const availableClientIds = new Set(clients.map((client) => client.id));
  const assignedProjectIds = new Set(draft?.projectIds);
  const canAddProject =
    hasPermission(permissions, 'projects.assignments.projects') &&
    (canManageAllUsers ||
      hasPermission(permissions, 'projects.manage_all.view') ||
      [...assignedProjectIds].every((id) => availableProjectById.has(id)));
  const options = [];
  for (const task of tasks) {
    if (assignedIds.has(task.id)) continue;
    if (!assignedProjectIds.has(task.projectId)) {
      const project = availableProjectById.get(task.projectId);
      if (!canAddProject || !project || !availableClientIds.has(project.clientId)) continue;
    }
    const { project, client } = getTaskContext(task);
    options.push({ id: task.id, name: [task.name, project, client].filter(Boolean).join(' · ') });
  }
  return { assignedProjectIds, options };
}

function getAssignmentRowsAndAccess({
  tasks,
  draft,
  projects,
  clients,
  permissions,
  t,
}: {
  tasks: ProjectTask[];
  draft: AssignmentDraft | undefined;
  projects: Project[];
  clients: Client[];
  permissions: string[];
  t: Translate;
}) {
  const taskById = new Map(
    [...tasks, ...(draft?.catalogs.projectTasks ?? [])].map((task) => [task.id, task]),
  );
  const projectById = new Map(
    [...projects, ...(draft?.catalogs.projects ?? [])].map((project) => [project.id, project]),
  );
  const clientById = new Map(
    [...clients, ...(draft?.catalogs.clients ?? [])].map((client) => [client.id, client]),
  );
  const assignedIds = new Set(draft?.taskIds);
  const eligibleIds = new Set(tasks.map((task) => task.id));
  const canEdit =
    hasPermission(permissions, 'hr.employee_assignments.update') &&
    hasPermission(permissions, 'projects.assignments.tasks');
  const canManageAllUsers = hasPermission(permissions, 'administration.user_management_all.view');
  const canReplaceOutOfScope =
    canManageAllUsers || hasPermission(permissions, 'projects.tasks_all.view');
  const hasOutOfScopeTasks =
    !canReplaceOutOfScope && draft?.savedIds.some((id) => !eligibleIds.has(id));
  const canChange = Boolean(draft && canEdit && !hasOutOfScopeTasks);
  const canRemove =
    canChange && (canReplaceOutOfScope || assignedIds.size > 1 || draft?.savedIds.length === 0);
  const savedIds = new Set(draft?.savedIds);
  const dirty =
    assignedIds.size !== savedIds.size || [...assignedIds].some((id) => !savedIds.has(id));

  const getTaskContext = (task: ProjectTask | undefined) => {
    const project = task && projectById.get(task.projectId);
    const client = project && clientById.get(project.clientId);
    return { project: project?.name, client: client?.name };
  };

  const taskDetailsById = new Map(draft?.taskDetails?.map((detail) => [detail.taskId, detail]));
  const assignmentSourceLabels = {
    manual: t('hr:workforce.taskAssignmentManual'),
    top_manager_auto: t('hr:workforce.taskAssignmentAutomatic'),
    project_cascade: t('hr:workforce.taskAssignmentProjectCascade'),
  };
  const rows: TaskRow[] = [...assignedIds].map((id) => {
    const task = taskById.get(id);
    const detail = taskDetailsById.get(id);
    const { project, client } = getTaskContext(task);
    return {
      id,
      name: task?.name ?? t('hr:workforce.unavailableTask'),
      project: project ?? t('hr:workforce.unknownProject'),
      client: client ?? t('hr:workforce.unknownClient'),
      loggedHours: detail?.time?.loggedHours ?? null,
      lastEntryDate: detail?.time?.lastEntryDate ?? null,
      entryCount: detail?.time?.entryCount ?? null,
      assignmentSource: detail ? assignmentSourceLabels[detail.assignmentSource] : null,
      taskStatus:
        task?.isDisabled == null
          ? null
          : t(task.isDisabled ? 'hr:workforce.taskDisabled' : 'hr:workforce.taskEnabled'),
    };
  });
  return {
    canManageAllUsers,
    assignedIds,
    getTaskContext,
    dirty,
    canChange,
    savedIds,
    taskById,
    canRemove,
    rows,
    eligibleIds,
    canEdit,
    hasOutOfScopeTasks,
  };
}

function getAssignmentColumns(language: string, t: Translate) {
  const formatTimeNumber = (value: unknown) =>
    typeof value === 'number' ? formatNumber(value, { maximumFractionDigits: 2 }) : '—';
  const formatWorkDate = (value: unknown) =>
    typeof value === 'string' ? formatDateOnlyForLocale(value, language) : '—';

  const columns: Column<TaskRow>[] = [
    { header: t('common:labels.task'), accessorKey: 'name' },
    {
      header: t('hr:workforce.taskLoggedHours'),
      accessorKey: 'loggedHours',
      align: 'right',
      disableFiltering: true,
      cell: ({ value }) => formatTimeNumber(value),
      filterFormat: formatTimeNumber,
    },
    { header: t('common:labels.project'), accessorKey: 'project', align: 'left' },
    { header: t('common:labels.client'), accessorKey: 'client', align: 'left' },
    {
      header: t('hr:workforce.taskLastEntryDate'),
      accessorKey: 'lastEntryDate',
      minWidth: 170,
      defaultHidden: true,
      disableFiltering: true,
      cell: ({ value }) => formatWorkDate(value),
      filterFormat: formatWorkDate,
    },
    {
      header: t('hr:workforce.taskEntryCount'),
      accessorKey: 'entryCount',
      align: 'right',
      defaultHidden: true,
      disableFiltering: true,
      cell: ({ value }) => formatTimeNumber(value),
      filterFormat: formatTimeNumber,
    },
    {
      header: t('hr:workforce.taskAssignmentSource'),
      accessorKey: 'assignmentSource',
      minWidth: 190,
      defaultHidden: true,
      cell: ({ value }) => value ?? '—',
    },
    {
      header: t('hr:workforce.taskStatus'),
      accessorKey: 'taskStatus',
      defaultHidden: true,
      cell: ({ value }) => value ?? '—',
    },
  ];
  return columns;
}

function AddTaskAssociationDialog({
  options,
  onClose,
  onCloseAutoFocus,
  onConfirm,
}: {
  options: { id: string; name: string }[];
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onConfirm: (taskId: string) => void;
}) {
  const { t } = useTranslation(['hr', 'common']);
  const [taskId, setTaskId] = useState('');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        aria-describedby={options.length > 0 ? undefined : 'add-task-empty'}
      >
        <DialogHeader>
          <DialogTitle>{t('hr:workforce.addTaskAssociation')}</DialogTitle>
        </DialogHeader>
        {options.length > 0 ? (
          <SelectControl
            id="user-assignment-task"
            label={t('common:labels.task')}
            placeholder={t('hr:workforce.searchTasks')}
            searchable
            options={options}
            value={taskId}
            onChange={(value) => setTaskId(value as string)}
          />
        ) : (
          <DialogDescription id="add-task-empty">
            {t('hr:workforce.noAvailableTasks')}
          </DialogDescription>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('common:buttons.cancel')}</Button>
          </DialogClose>
          <Button
            disabled={!options.some((option) => option.id === taskId)}
            onClick={() => onConfirm(taskId)}
          >
            {t('common:buttons.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TaskAssignmentFooter({
  saveError,
  isSaving,
  canChange,
  onSave,
  onCancel,
  onReload,
}: {
  saveError?: 'stale' | 'failed';
  isSaving: boolean;
  canChange: boolean;
  onSave: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const { t } = useTranslation(['hr', 'common']);
  return (
    <DialogFooter className="shrink-0 border-t border-border pt-3 sm:flex-wrap sm:items-center">
      {saveError && (
        <p role="alert" className="mr-auto text-sm text-destructive">
          {t(
            saveError === 'stale'
              ? 'hr:workforce.staleAssignments'
              : 'hr:competenceCenters.failedToSaveAssignments',
          )}
        </p>
      )}
      <Button variant="outline" disabled={isSaving} onClick={onCancel}>
        {t('common:buttons.cancel')}
      </Button>
      {saveError === 'stale' ? (
        <Button onClick={onReload}>{t('hr:workforce.reloadAssignments')}</Button>
      ) : (
        <Button disabled={isSaving || !canChange} onClick={onSave}>
          {isSaving ? t('common:states.saving') : t('hr:workforce.saveAssignments')}
        </Button>
      )}
    </DialogFooter>
  );
}
