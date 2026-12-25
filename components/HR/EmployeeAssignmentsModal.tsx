import { ChevronLeft, ChevronRight, LoaderCircle, Search, TriangleAlert, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Pagination, PaginationContent, PaginationItem } from '@/components/ui/pagination';
import { useAction } from '@/contexts/actionContext';
import { cn } from '@/lib/utils';
import { ApiError } from '@/services/api/client';
import { useLatestRef } from '../../hooks/useLatestRef';
import { type UserAssignments, usersApi } from '../../services/api/users';
import type { Client, Project, ProjectTask, User } from '../../types';
import { toastError } from '../../utils/toast';
import Modal from '../shared/Modal';
import SelectControl from '../shared/SelectControl';

interface EmployeeAssignmentsModalProps {
  user: User | null;
  clients: Client[];
  projects: Project[];
  tasks: ProjectTask[];
  isOpen: boolean;
  onClose: () => void;
}

type AssignmentsState = Pick<UserAssignments, 'clientIds' | 'projectIds' | 'taskIds'>;
type SaveStatus = 'idle' | 'saving' | 'stale';

const EMPTY_ASSIGNMENTS: AssignmentsState = {
  clientIds: [],
  projectIds: [],
  taskIds: [],
};

type AssignmentKind = 'client' | 'project' | 'task';

const ASSIGNMENTS_PAGE_SIZE = 7;
const EMPTY_ASSIGNMENT_PAGES: Record<AssignmentKind, number> = {
  client: 0,
  project: 0,
  task: 0,
};

type EmployeeAssignmentsState = {
  assignments: AssignmentsState;
  initialAssignments: AssignmentsState;
  cascadeClientIds: string[];
  clientSearch: string;
  projectSearch: string;
  taskSearch: string;
  filterClientId: string;
  filterProjectId: string;
  pages: Record<AssignmentKind, number>;
  isLoadingAssignments: boolean;
  loadFailed: boolean;
};

type EmployeeAssignmentsAction =
  | { type: 'resetSession' }
  | { type: 'loadSuccess'; assignments: UserAssignments }
  | { type: 'loadFailed' }
  | { type: 'setClientSearch'; value: string }
  | { type: 'setProjectSearch'; value: string }
  | { type: 'setTaskSearch'; value: string }
  | { type: 'setFilterClient'; value: string }
  | { type: 'setFilterProject'; value: string }
  | { type: 'setPage'; assignmentType: AssignmentKind; value: number }
  | {
      type: 'toggleAssignment';
      assignmentType: AssignmentKind;
      id: string;
    };

const initialState: EmployeeAssignmentsState = {
  assignments: EMPTY_ASSIGNMENTS,
  initialAssignments: EMPTY_ASSIGNMENTS,
  cascadeClientIds: [],
  clientSearch: '',
  projectSearch: '',
  taskSearch: '',
  filterClientId: 'all',
  filterProjectId: 'all',
  pages: { ...EMPTY_ASSIGNMENT_PAGES },
  isLoadingAssignments: true,
  loadFailed: false,
};

const changedIds = (ids: string[], initial: string[]) => {
  if (ids === initial) return undefined;
  const saved = new Set(initial);
  return ids.length === saved.size && ids.every((id) => saved.has(id)) ? undefined : ids;
};

const employeeAssignmentsReducer = (
  state: EmployeeAssignmentsState,
  action: EmployeeAssignmentsAction,
): EmployeeAssignmentsState => {
  switch (action.type) {
    case 'resetSession':
      return initialState;
    case 'loadSuccess': {
      const { clientIds, projectIds, taskIds, cascadeClientIds = [] } = action.assignments;
      const assignments = { clientIds, projectIds, taskIds };
      return {
        ...state,
        assignments,
        initialAssignments: assignments,
        cascadeClientIds,
        isLoadingAssignments: false,
        loadFailed: false,
      };
    }
    case 'loadFailed':
      return { ...state, isLoadingAssignments: false, loadFailed: true };
    case 'setClientSearch':
      return { ...state, clientSearch: action.value, pages: { ...EMPTY_ASSIGNMENT_PAGES } };
    case 'setProjectSearch':
      return { ...state, projectSearch: action.value, pages: { ...EMPTY_ASSIGNMENT_PAGES } };
    case 'setTaskSearch':
      return { ...state, taskSearch: action.value, pages: { ...EMPTY_ASSIGNMENT_PAGES } };
    case 'setFilterClient':
      return { ...state, filterClientId: action.value, pages: { ...EMPTY_ASSIGNMENT_PAGES } };
    case 'setFilterProject':
      return { ...state, filterProjectId: action.value, pages: { ...EMPTY_ASSIGNMENT_PAGES } };
    case 'setPage':
      return {
        ...state,
        pages: { ...state.pages, [action.assignmentType]: action.value },
      };
    case 'toggleAssignment': {
      const key = `${action.assignmentType}Ids` as const;
      const ids = state.assignments[key];
      const next = ids.includes(action.id)
        ? ids.filter((id) => id !== action.id)
        : [...ids, action.id];
      return { ...state, assignments: { ...state.assignments, [key]: next } };
    }
    default:
      return state;
  }
};

type AssignmentColumnItem = {
  id: string;
  name: string;
  subtitle?: string;
};

const AssignmentColumn: React.FC<{
  title: string;
  searchLabel: string;
  searchValue: string;
  items: AssignmentColumnItem[];
  selectedIds: string[];
  requiredIds?: Set<string>;
  emptyMessage: string;
  previousLabel: string;
  nextLabel: string;
  paginationLabel: string;
  page: number;
  formatSelectedCountLabel: (count: number) => string;
  formatShowingLabel: (start: number, end: number, total: number) => string;
  onSearchChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onToggle: (id: string) => void;
}> = ({
  title,
  searchLabel,
  searchValue,
  items,
  selectedIds,
  requiredIds,
  emptyMessage,
  previousLabel,
  nextLabel,
  paginationLabel,
  page,
  formatSelectedCountLabel,
  formatShowingLabel,
  onSearchChange,
  onPageChange,
  onToggle,
}) => {
  const selectedIdSet = new Set(selectedIds);
  const pageCount = Math.max(1, Math.ceil(items.length / ASSIGNMENTS_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const firstItemIndex = safePage * ASSIGNMENTS_PAGE_SIZE;
  const pageItems = items.slice(firstItemIndex, firstItemIndex + ASSIGNMENTS_PAGE_SIZE);
  const visibleStart = items.length === 0 ? 0 : firstItemIndex + 1;
  const visibleEnd = Math.min(firstItemIndex + ASSIGNMENTS_PAGE_SIZE, items.length);

  return (
    <section className="flex min-h-[31rem] min-w-0 flex-col rounded-lg border border-border bg-card p-3 shadow-xs">
      <div className="border-b border-border pb-3">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <h4 className="truncate text-sm font-semibold text-foreground">{title}</h4>
          <Badge variant="secondary" className="h-6 shrink-0 rounded-md px-2 font-medium">
            {formatSelectedCountLabel(selectedIds.length)}
          </Badge>
        </div>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            className="h-9 bg-background pl-8"
          />
        </div>
      </div>
      <div className="flex-1 space-y-2 py-3">
        {pageItems.map((item) => {
          const selected = selectedIdSet.has(item.id);
          return (
            <label
              key={item.id}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 transition-[color,background-color,border-color,box-shadow]',
                'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
                selected
                  ? 'border-primary/40 bg-primary/5 text-foreground shadow-xs'
                  : 'border-border bg-background text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground',
              )}
            >
              <Checkbox
                checked={selected}
                disabled={requiredIds?.has(item.id)}
                onCheckedChange={() => onToggle(item.id)}
                aria-label={item.name}
              />
              <span className="min-w-0 text-sm font-medium">
                <span className="block truncate">{item.name}</span>
                {item.subtitle && (
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {item.subtitle}
                  </span>
                )}
              </span>
            </label>
          );
        })}
        {pageItems.length === 0 && (
          <div className="flex min-h-32 items-center justify-center rounded-md border border-dashed border-border px-4 text-center">
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
          </div>
        )}
      </div>
      <Pagination
        aria-label={`${title}: ${paginationLabel}`}
        className="border-t border-border pt-3"
      >
        <PaginationContent className="w-full justify-between gap-2">
          <PaginationItem>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={`${previousLabel}: ${title}`}
              disabled={safePage === 0}
              onClick={() => onPageChange(safePage - 1)}
            >
              <ChevronLeft />
            </Button>
          </PaginationItem>
          <li className="min-w-0 truncate text-center text-xs tabular-nums text-muted-foreground">
            {formatShowingLabel(visibleStart, visibleEnd, items.length)}
          </li>
          <PaginationItem>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={`${nextLabel}: ${title}`}
              disabled={safePage >= pageCount - 1}
              onClick={() => onPageChange(safePage + 1)}
            >
              <ChevronRight />
            </Button>
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </section>
  );
};

const EmployeeAssignmentsHeader: React.FC<{
  title: string;
  closeLabel: string;
  onClose: () => void;
}> = ({ title, closeLabel, onClose }) => (
  <div className="flex items-center justify-between gap-4 border-b border-border bg-muted/30 px-5 py-4 sm:px-6">
    <h3 className="truncate text-lg font-semibold text-foreground">{title}</h3>
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={onClose}
      aria-label={closeLabel}
      data-skip-initial-focus
    >
      <X />
    </Button>
  </div>
);

const EmployeeAssignmentsFooter: React.FC<{
  isDirty: boolean;
  status: SaveStatus;
  onClose: () => void;
  onSave: () => void;
  onReload: () => void;
}> = ({ isDirty, status, onClose, onSave, onReload }) => {
  const { t } = useTranslation(['hr', 'common']);
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/30 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
      {status === 'stale' && (
        <p role="alert" className="mr-auto text-sm text-destructive">
          {t('hr:workforce.staleAssignments')}
        </p>
      )}
      <Button type="button" variant="ghost" disabled={status === 'saving'} onClick={onClose}>
        {t('common:buttons.cancel')}
      </Button>
      {status === 'stale' ? (
        <Button type="button" onClick={onReload}>
          {t('hr:workforce.reloadAssignments')}
        </Button>
      ) : (
        <Button type="button" onClick={onSave} disabled={!isDirty || status === 'saving'}>
          {status === 'saving' ? t('common:states.saving') : t('hr:workforce.saveAssignments')}
        </Button>
      )}
    </div>
  );
};

const AssignmentsLoadingState: React.FC = () => (
  <div className="flex items-center justify-center py-12">
    <LoaderCircle className="size-8 animate-spin text-primary" />
  </div>
);

const AssignmentsLoadError: React.FC<{ message: string }> = ({ message }) => (
  <div className="flex flex-col items-center justify-center py-12 text-center px-4">
    <TriangleAlert className="mb-3 size-8 text-destructive" />
    <p className="text-sm text-muted-foreground max-w-sm">{message}</p>
  </div>
);

const AssignmentFilters: React.FC<{
  clientOptions: { id: string; name: string }[];
  projectOptions: { id: string; name: string }[];
  filterClientId: string;
  filterProjectId: string;
  clientPlaceholder: string;
  projectPlaceholder: string;
  onClientChange: (value: string) => void;
  onProjectChange: (value: string) => void;
}> = ({
  clientOptions,
  projectOptions,
  filterClientId,
  filterProjectId,
  clientPlaceholder,
  projectPlaceholder,
  onClientChange,
  onProjectChange,
}) => (
  <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
    <SelectControl
      options={clientOptions}
      value={filterClientId}
      onChange={(value) => onClientChange(value as string)}
      placeholder={clientPlaceholder}
      searchable={true}
      buttonClassName="w-full px-3 py-2 bg-background border border-border rounded-md text-sm font-medium text-foreground shadow-xs"
    />
    <SelectControl
      options={projectOptions}
      value={filterProjectId}
      onChange={(value) => onProjectChange(value as string)}
      placeholder={projectPlaceholder}
      searchable={true}
      buttonClassName="w-full px-3 py-2 bg-background border border-border rounded-md text-sm font-medium text-foreground shadow-xs"
      disabled={projectOptions.length === 1}
    />
  </div>
);

type EmployeeAssignmentOptionsInput = {
  clients: Client[];
  projects: Project[];
  tasks: ProjectTask[];
  clientSearch: string;
  projectSearch: string;
  taskSearch: string;
  filterClientId: string;
  filterProjectId: string;
};

const useEmployeeAssignmentOptions = ({
  clients,
  projects,
  tasks,
  clientSearch,
  projectSearch,
  taskSearch,
  filterClientId,
  filterProjectId,
}: EmployeeAssignmentOptionsInput) => {
  const { t } = useTranslation(['hr']);
  const filteredProjectsForFilter = useMemo(
    () =>
      filterClientId === 'all'
        ? projects
        : projects.filter((project) => project.clientId === filterClientId),
    [filterClientId, projects],
  );

  const clientFilterOptions = useMemo(
    () => [
      { id: 'all', name: t('hr:workforce.allClients') },
      ...clients.map((client) => ({ id: client.id, name: client.name })),
    ],
    [clients, t],
  );

  const projectFilterOptions = useMemo(
    () => [
      { id: 'all', name: t('hr:workforce.allProjects') },
      ...filteredProjectsForFilter.map((project) => ({ id: project.id, name: project.name })),
    ],
    [filteredProjectsForFilter, t],
  );

  const { visibleClients, visibleProjects, visibleTasks } = useMemo(() => {
    const searchClient = clientSearch.trim().toLocaleLowerCase();
    const searchProject = projectSearch.trim().toLocaleLowerCase();
    const searchTask = taskSearch.trim().toLocaleLowerCase();
    const selectedClientFilter = filterClientId !== 'all' ? filterClientId : null;
    const selectedProjectFilter = filterProjectId !== 'all' ? filterProjectId : null;

    const nextVisibleTasks = tasks.filter((task) => {
      if (selectedProjectFilter && task.projectId !== selectedProjectFilter) return false;
      if (searchTask && !task.name.toLocaleLowerCase().includes(searchTask)) return false;

      const project = projects.find((item) => item.id === task.projectId);
      if (!project) return false;

      if (selectedClientFilter && project.clientId !== selectedClientFilter) return false;
      if (searchProject && !project.name.toLocaleLowerCase().includes(searchProject)) return false;

      const client = clients.find((item) => item.id === project.clientId);
      if (!client) return false;

      if (searchClient && !client.name.toLocaleLowerCase().includes(searchClient)) return false;
      return true;
    });

    const nextVisibleProjects = projects.filter((project) => {
      if (selectedProjectFilter && project.id !== selectedProjectFilter) return false;
      if (selectedClientFilter && project.clientId !== selectedClientFilter) return false;
      if (searchProject && !project.name.toLocaleLowerCase().includes(searchProject)) return false;

      const client = clients.find((item) => item.id === project.clientId);
      if (!client) return false;

      if (searchClient && !client.name.toLocaleLowerCase().includes(searchClient)) return false;

      if (searchTask) {
        const hasMatchingTask = tasks.some(
          (task) =>
            task.projectId === project.id && task.name.toLocaleLowerCase().includes(searchTask),
        );
        if (!hasMatchingTask) return false;
      }

      return true;
    });

    const nextVisibleClients = clients.filter((client) => {
      if (selectedClientFilter && client.id !== selectedClientFilter) return false;

      if (selectedProjectFilter) {
        const selectedProject = projects.find((project) => project.id === selectedProjectFilter);
        if (!selectedProject || selectedProject.clientId !== client.id) return false;
      }

      if (searchClient && !client.name.toLocaleLowerCase().includes(searchClient)) return false;

      if (searchProject || searchTask) {
        const hasMatchingPath = projects.some((project) => {
          if (project.clientId !== client.id) return false;
          if (selectedProjectFilter && project.id !== selectedProjectFilter) return false;
          if (searchProject && !project.name.toLocaleLowerCase().includes(searchProject)) {
            return false;
          }

          if (searchTask) {
            return tasks.some(
              (task) =>
                task.projectId === project.id && task.name.toLocaleLowerCase().includes(searchTask),
            );
          }

          return true;
        });

        if (!hasMatchingPath) return false;
      }

      return true;
    });

    return {
      visibleClients: nextVisibleClients,
      visibleProjects: nextVisibleProjects,
      visibleTasks: nextVisibleTasks,
    };
  }, [
    clientSearch,
    clients,
    filterClientId,
    filterProjectId,
    projectSearch,
    projects,
    taskSearch,
    tasks,
  ]);

  const visibleClientItems = useMemo(
    () => visibleClients.map((client) => ({ id: client.id, name: client.name })),
    [visibleClients],
  );
  const visibleProjectItems = useMemo(
    () =>
      visibleProjects.map((project) => ({
        id: project.id,
        name: project.name,
        subtitle:
          clients.find((client) => client.id === project.clientId)?.name ||
          t('hr:workforce.unknownClient'),
      })),
    [clients, visibleProjects, t],
  );
  const visibleTaskItems = useMemo(
    () =>
      visibleTasks.map((task) => ({
        id: task.id,
        name: task.name,
        subtitle:
          projects.find((project) => project.id === task.projectId)?.name ||
          t('hr:workforce.unknownProject'),
      })),
    [projects, visibleTasks, t],
  );

  return {
    clientFilterOptions,
    projectFilterOptions,
    visibleClientItems,
    visibleProjectItems,
    visibleTaskItems,
  };
};

const EmployeeAssignmentsModal: React.FC<EmployeeAssignmentsModalProps> = (props) =>
  props.isOpen && props.user ? (
    <AssignmentSession key={props.user.id} {...props} user={props.user} />
  ) : null;

const AssignmentSession: React.FC<EmployeeAssignmentsModalProps & { user: User }> = ({
  user,
  clients,
  projects,
  tasks,
  onClose,
}) => {
  const canAssignProjects = useAction('projects.assignments.projects');
  const canAssignTasks = useAction('projects.assignments.tasks');
  const { t } = useTranslation(['hr', 'common']);
  const [state, dispatch] = useReducer(employeeAssignmentsReducer, initialState);
  const {
    assignments,
    initialAssignments,
    cascadeClientIds,
    clientSearch,
    projectSearch,
    taskSearch,
    filterClientId,
    filterProjectId,
    pages,
    isLoadingAssignments,
    loadFailed,
  } = state;
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [reload, setReload] = useState(0);
  const translationRef = useLatestRef(t);
  const assignmentUserId = user.id;
  const mounted = useRef(false);

  useEffect(() => {
    if (!assignmentUserId) return;

    let isCancelled = false;
    mounted.current = true;

    const loadAssignments = async () => {
      try {
        const data = await usersApi.getAssignments(assignmentUserId, 'clientSources');
        if (isCancelled) return;
        dispatch({ type: 'loadSuccess', assignments: data });
      } catch (err) {
        if (isCancelled) return;
        console.error('Failed to load assignments', err);
        dispatch({ type: 'loadFailed' });
        toastError(translationRef.current('hr:workforce.failedToLoadAssignments'));
      }
    };

    loadAssignments();

    return () => {
      isCancelled = true;
      mounted.current = false;
    };
  }, [assignmentUserId, translationRef, reload]);

  const {
    clientFilterOptions,
    projectFilterOptions,
    visibleClientItems,
    visibleProjectItems,
    visibleTaskItems,
  } = useEmployeeAssignmentOptions({
    clientSearch,
    clients,
    filterClientId,
    filterProjectId,
    projectSearch,
    projects,
    taskSearch,
    tasks,
  });

  const toggleAssignment = (assignmentType: AssignmentKind, id: string) => {
    dispatch({ type: 'toggleAssignment', assignmentType, id });
  };

  const handleClientFilterChange = (value: string) => {
    dispatch({ type: 'setFilterClient', value });
    if (value === 'all' || filterProjectId === 'all') return;

    const selectedProject = projects.find((project) => project.id === filterProjectId);
    if (!selectedProject || selectedProject.clientId !== value) {
      dispatch({ type: 'setFilterProject', value: 'all' });
    }
  };

  // Keep implied parents separate so undoing a new selection cannot revoke saved
  // assignments or leave a new grant behind. The server cascades projects to clients.
  const { requiredProjects, requiredClients, projectIds, clientIds } = useMemo(() => {
    const savedTasks = new Set(initialAssignments.taskIds);
    const addedTasks = new Set(assignments.taskIds.filter((id) => !savedTasks.has(id)));
    const requiredProjects = new Set(
      tasks
        .filter((task) => canAssignTasks && canAssignProjects && addedTasks.has(task.id))
        .map((task) => task.projectId),
    );
    const selectedProjects = new Set([...assignments.projectIds, ...requiredProjects]);
    const savedProjects = new Set(initialAssignments.projectIds);
    const remainingClients = new Set<string>();
    const removedClients = new Set<string>();
    for (const project of projects) {
      if (selectedProjects.has(project.id)) remainingClients.add(project.clientId);
      else if (savedProjects.has(project.id)) removedClients.add(project.clientId);
    }
    // The server rebuilds cascade rows after a project edit. A direct client survives.
    const cascaded = new Set(cascadeClientIds);
    const clientIds = new Set(assignments.clientIds);
    for (const id of removedClients) if (cascaded.has(id)) clientIds.delete(id);
    for (const id of remainingClients) clientIds.add(id);
    const requiredClients = new Set([...remainingClients, ...cascaded]);
    return {
      requiredProjects,
      requiredClients,
      projectIds: [...selectedProjects],
      clientIds: [...clientIds],
    };
  }, [
    assignments,
    initialAssignments,
    cascadeClientIds,
    tasks,
    projects,
    canAssignTasks,
    canAssignProjects,
  ]);

  const clientsUpdate = changedIds(assignments.clientIds, initialAssignments.clientIds);
  const projectsUpdate = canAssignProjects
    ? changedIds(projectIds, initialAssignments.projectIds)
    : undefined;
  const tasksUpdate = canAssignTasks
    ? changedIds(assignments.taskIds, initialAssignments.taskIds)
    : undefined;
  const isDirty = Boolean(clientsUpdate || projectsUpdate || tasksUpdate);
  const close = () => {
    if (status !== 'saving') onClose();
  };
  const saveAssignments = async () => {
    if (!isDirty || status !== 'idle' || isLoadingAssignments || loadFailed) return;
    setStatus('saving');
    try {
      await usersApi.updateAssignments(
        user.id,
        clientsUpdate,
        projectsUpdate,
        tasksUpdate,
        initialAssignments,
      );
      if (mounted.current) onClose();
    } catch (err) {
      if (!mounted.current) return;
      if (err instanceof ApiError && err.errorCode === 'stale_assignments') {
        setStatus('stale');
        return;
      }
      setStatus('idle');
      toastError((err as Error).message || t('hr:competenceCenters.failedToSaveAssignments'));
    }
  };

  const formatShowingLabel = (start: number, end: number, total: number) =>
    t('common:pagination.showing', { start, end, total });
  const formatSelectedCountLabel = (count: number) => t('hr:workforce.selectedCount', { count });
  const previousLabel = t('common:buttons.previous');
  const nextLabel = t('common:buttons.next');
  const paginationLabel = t('common:pagination.page');

  return (
    <Modal
      isOpen
      onClose={close}
      ariaLabel={t('hr:workforce.manageAccess', { name: user.name })}
      zIndex={50}
      backdropClass="bg-black/50 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-border bg-background shadow-xl animate-in fade-in zoom-in-95 animation-duration-200">
        <EmployeeAssignmentsHeader
          title={t('hr:workforce.manageAccess', { name: user.name })}
          closeLabel={t('common:buttons.close')}
          onClose={close}
        />

        <div inert={status !== 'idle'} className="flex-1 overflow-y-auto p-4 sm:p-6">
          {isLoadingAssignments ? (
            <AssignmentsLoadingState />
          ) : loadFailed ? (
            <AssignmentsLoadError message={t('hr:workforce.failedToLoadAssignments')} />
          ) : (
            <>
              <AssignmentFilters
                clientOptions={clientFilterOptions}
                projectOptions={projectFilterOptions}
                filterClientId={filterClientId}
                filterProjectId={filterProjectId}
                clientPlaceholder={t('hr:workforce.filterByClient')}
                projectPlaceholder={t('hr:workforce.filterByProject')}
                onClientChange={handleClientFilterChange}
                onProjectChange={(value) => dispatch({ type: 'setFilterProject', value })}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <AssignmentColumn
                  title={t('hr:workforce.clients')}
                  searchLabel={t('hr:workforce.searchClients')}
                  searchValue={clientSearch}
                  items={visibleClientItems}
                  selectedIds={clientIds}
                  requiredIds={requiredClients}
                  emptyMessage={t('hr:workforce.noClientsFound')}
                  previousLabel={previousLabel}
                  nextLabel={nextLabel}
                  paginationLabel={paginationLabel}
                  page={pages.client}
                  formatSelectedCountLabel={formatSelectedCountLabel}
                  formatShowingLabel={formatShowingLabel}
                  onSearchChange={(value) => dispatch({ type: 'setClientSearch', value })}
                  onPageChange={(value) =>
                    dispatch({ type: 'setPage', assignmentType: 'client', value })
                  }
                  onToggle={(id) => toggleAssignment('client', id)}
                />
                {canAssignProjects && (
                  <AssignmentColumn
                    title={t('hr:workforce.projects')}
                    searchLabel={t('hr:workforce.searchProjects')}
                    searchValue={projectSearch}
                    items={visibleProjectItems}
                    selectedIds={projectIds}
                    requiredIds={requiredProjects}
                    emptyMessage={t('hr:workforce.noProjectsFound')}
                    previousLabel={previousLabel}
                    nextLabel={nextLabel}
                    paginationLabel={paginationLabel}
                    page={pages.project}
                    formatSelectedCountLabel={formatSelectedCountLabel}
                    formatShowingLabel={formatShowingLabel}
                    onSearchChange={(value) => dispatch({ type: 'setProjectSearch', value })}
                    onPageChange={(value) =>
                      dispatch({ type: 'setPage', assignmentType: 'project', value })
                    }
                    onToggle={(id) => toggleAssignment('project', id)}
                  />
                )}
                {canAssignTasks && (
                  <AssignmentColumn
                    title={t('hr:workforce.tasks')}
                    searchLabel={t('hr:workforce.searchTasks')}
                    searchValue={taskSearch}
                    items={visibleTaskItems}
                    selectedIds={assignments.taskIds}
                    emptyMessage={t('hr:workforce.noTasksFound')}
                    previousLabel={previousLabel}
                    nextLabel={nextLabel}
                    paginationLabel={paginationLabel}
                    page={pages.task}
                    formatSelectedCountLabel={formatSelectedCountLabel}
                    formatShowingLabel={formatShowingLabel}
                    onSearchChange={(value) => dispatch({ type: 'setTaskSearch', value })}
                    onPageChange={(value) =>
                      dispatch({ type: 'setPage', assignmentType: 'task', value })
                    }
                    onToggle={(id) => toggleAssignment('task', id)}
                  />
                )}
              </div>
            </>
          )}
        </div>

        <EmployeeAssignmentsFooter
          isDirty={isDirty}
          status={status}
          onReload={() => {
            dispatch({ type: 'resetSession' });
            setStatus('idle');
            setReload((value) => value + 1);
          }}
          onClose={close}
          onSave={saveAssignments}
        />
      </div>
    </Modal>
  );
};

export default EmployeeAssignmentsModal;
