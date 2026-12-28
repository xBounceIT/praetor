import { Save } from 'lucide-react';
import type React from 'react';
import { useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Client, Project, ProjectTask, TimeEntryDraft, TimeEntryLocation } from '../../types';
import { formatDateOnlyForLocale, getLocalDateString } from '../../utils/date';
import { EntryIntents } from '../../utils/entryIntents';
import { hasScopedActionPermission } from '../../utils/permissions';
import { formatRecurrencePattern } from '../../utils/recurrence';
import { toastWarning } from '../../utils/toast';
import { filterTrackerEntrySelectableCatalogs } from '../../utils/trackerCatalogs';
import TaskFormModal, {
  type RecurringConfig,
  type TaskFormDetails,
} from '../projects/TaskFormModal';
import CustomRepeatModal from '../shared/CustomRepeatModal';
import DateField from '../shared/DateField';
import SelectControl from '../shared/SelectControl';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { Button } from '../ui/button';
import { Field, FieldError, FieldLabel, RequiredMark } from '../ui/field';
import { Textarea } from '../ui/textarea';
import EntryCatalogSelector from './EntryCatalogSelector';
import { CUSTOM_TASK_SENTINEL, useCatalogSelection } from './useCatalogSelection';

type DailyEntryErrors = {
  clientId?: string;
  projectId?: string;
  task?: string;
  notes?: string;
  recurrenceEndDate?: string;
};

type DailyEntryFormState = {
  date: string;
  notes: string;
  duration: string;
  errors: DailyEntryErrors;
  makeRecurring: boolean;
  recurrencePattern: 'daily' | 'weekly' | 'monthly' | string;
  recurrenceEndDate: string;
  isCustomRepeatModalOpen: boolean;
  isAddTaskModalOpen: boolean;
};

type DailyEntryFormAction =
  | { type: 'setDate'; date: string }
  | { type: 'setNotes'; notes: string }
  | { type: 'setDuration'; duration: string }
  | { type: 'setErrors'; errors: DailyEntryErrors }
  | { type: 'clearError'; field: keyof DailyEntryErrors }
  | { type: 'setMakeRecurring'; makeRecurring: boolean }
  | { type: 'setRecurrencePattern'; recurrencePattern: DailyEntryFormState['recurrencePattern'] }
  | { type: 'setRecurrenceEndDate'; recurrenceEndDate: string }
  | { type: 'setCustomRepeatModalOpen'; isOpen: boolean }
  | { type: 'setAddTaskModalOpen'; isOpen: boolean }
  | { type: 'resetRecurrence' }
  | { type: 'resetAfterSubmit' };

const initialDailyEntryFormState: DailyEntryFormState = {
  date: '',
  notes: '',
  duration: '',
  errors: {},
  makeRecurring: false,
  recurrencePattern: 'weekly',
  recurrenceEndDate: '',
  isCustomRepeatModalOpen: false,
  isAddTaskModalOpen: false,
};

const dailyEntryFormReducer = (
  state: DailyEntryFormState,
  action: DailyEntryFormAction,
): DailyEntryFormState => {
  switch (action.type) {
    case 'setDate':
      return { ...state, date: action.date };
    case 'setNotes':
      return { ...state, notes: action.notes };
    case 'setDuration':
      return { ...state, duration: action.duration };
    case 'setErrors':
      return { ...state, errors: action.errors };
    case 'clearError':
      if (!state.errors[action.field]) return state;
      return { ...state, errors: { ...state.errors, [action.field]: '' } };
    case 'setMakeRecurring':
      return { ...state, makeRecurring: action.makeRecurring };
    case 'setRecurrencePattern':
      return { ...state, recurrencePattern: action.recurrencePattern };
    case 'setRecurrenceEndDate':
      return { ...state, recurrenceEndDate: action.recurrenceEndDate };
    case 'setCustomRepeatModalOpen':
      return { ...state, isCustomRepeatModalOpen: action.isOpen };
    case 'setAddTaskModalOpen':
      return { ...state, isAddTaskModalOpen: action.isOpen };
    case 'resetRecurrence':
      return {
        ...state,
        makeRecurring: false,
        recurrenceEndDate: '',
        recurrencePattern: 'weekly',
      };
    case 'resetAfterSubmit':
      return {
        ...state,
        notes: '',
        duration: '',
        errors: {},
        makeRecurring: false,
        recurrenceEndDate: '',
        recurrencePattern: 'weekly',
      };
  }
};

export interface DailyViewProps {
  clients: Client[];
  projects: Project[];
  projectTasks: ProjectTask[];
  onAdd: (entry: TimeEntryDraft, key?: string) => Promise<boolean> | void;
  selectedDate: string;
  onMakeRecurring?: (
    taskId: string,
    pattern: 'daily' | 'weekly' | 'monthly' | string,
    startDate?: string,
    endDate?: string,
    duration?: number,
  ) => Promise<boolean>;
  permissions: string[];
  dailyGoal: number;
  currentDayTotal: number;
  defaultLocation?: TimeEntryLocation;
  onAddCustomTask: (
    name: string,
    projectId: string,
    recurringConfig?: RecurringConfig,
    description?: string,
    details?: TaskFormDetails,
    key?: string,
  ) => Promise<ProjectTask>;
  currency: string;
}

const DailyEntryHeader: React.FC<{
  date: string;
  isExceedingGoal: boolean;
  dailyGoal: number;
}> = ({ date, isExceedingGoal, dailyGoal }) => {
  const { t } = useTranslation('timesheets');

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex flex-col">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground leading-none mb-1">
            {t('entry.loggingFor')}
          </span>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 leading-none">
            <span className="text-base sm:text-lg font-black text-praetor uppercase">
              {formatDateOnlyForLocale(date, undefined, { weekday: 'long' })}
            </span>
            <span className="text-sm sm:text-base font-medium text-muted-foreground">
              {formatDateOnlyForLocale(date, undefined, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      </div>
      {isExceedingGoal && (
        <div className="min-w-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 animate-in fade-in slide-in-from-right-4">
          <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider leading-tight">
            {t('entry.warningExceedGoal', { goal: dailyGoal })}
          </p>
        </div>
      )}
    </div>
  );
};

const DailyRepeatControls: React.FC<{
  makeRecurring: boolean;
  recurrencePattern: string;
  recurrenceEndDate: string;
  recurrenceEndDateError?: string;
  onToggleRecurring: () => void;
  onRecurrenceChange: (value: string) => void;
  onRecurrenceEndDateChange: (value: string) => void;
}> = ({
  makeRecurring,
  recurrencePattern,
  recurrenceEndDate,
  recurrenceEndDateError,
  onToggleRecurring,
  onRecurrenceChange,
  onRecurrenceEndDateChange,
}) => {
  const { t } = useTranslation('timesheets');

  return (
    <div
      className={`transition-colors duration-300 border rounded-xl px-2 py-1 ${makeRecurring ? 'bg-muted/40 border-border' : 'bg-transparent border-transparent'}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onToggleRecurring}
          className={`text-xs font-bold uppercase tracking-wide ${makeRecurring ? 'text-praetor hover:text-praetor' : 'text-muted-foreground'}`}
        >
          <i className={`fa-solid fa-repeat ${makeRecurring ? 'fa-spin' : ''}`}></i>
          {t('entry.repeatTask')}
        </Button>

        {makeRecurring && (
          <div className="flex flex-wrap items-center gap-2 animate-in fade-in slide-in-from-left-2 animation-duration-200">
            <SelectControl
              options={[
                { id: 'daily', name: t('entry.recurrencePatterns.daily') },
                { id: 'weekly', name: t('entry.recurrencePatterns.weekly') },
                { id: 'monthly', name: t('entry.recurrencePatterns.monthly') },
                {
                  id: 'custom',
                  name: recurrencePattern.startsWith('monthly:')
                    ? formatRecurrencePattern(recurrencePattern, t)
                    : t('entry.recurrencePatterns.custom'),
                },
              ]}
              value={recurrencePattern.startsWith('monthly:') ? 'custom' : recurrencePattern}
              onChange={(value) => onRecurrenceChange(value as string)}
              className="text-xs min-w-[120px]"
              placeholder="Pattern..."
              buttonClassName="text-xs whitespace-nowrap"
            />
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
              {t('entry.until')}
            </span>
            <DateField
              value={recurrenceEndDate}
              onChange={onRecurrenceEndDateChange}
              aria-invalid={!!recurrenceEndDateError}
              className="text-xs font-medium shrink-0 w-auto"
            />
            {recurrenceEndDateError && (
              <p className="text-destructive text-[10px] font-bold">{recurrenceEndDateError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const DailyView: React.FC<DailyViewProps> = ({
  clients,
  projects,
  projectTasks,
  onAdd,
  selectedDate,
  onMakeRecurring,
  permissions,
  dailyGoal,
  currentDayTotal,
  defaultLocation = 'remote',
  onAddCustomTask,
  currency,
}) => {
  const { t } = useTranslation('timesheets');
  const canCreateCustomTask = hasScopedActionPermission(permissions, 'projects.tasks', 'create');
  const selectableCatalogs = useMemo(
    () => filterTrackerEntrySelectableCatalogs({ clients, projects, projectTasks, permissions }),
    [clients, projects, projectTasks, permissions],
  );

  const [loadedSelectedDate, setLoadedSelectedDate] = useState<string | null>(null);
  const [form, dispatchForm] = useReducer(dailyEntryFormReducer, initialDailyEntryFormState);
  const {
    date,
    notes,
    duration,
    errors,
    makeRecurring,
    recurrencePattern,
    recurrenceEndDate,
    isCustomRepeatModalOpen,
    isAddTaskModalOpen,
  } = form;

  const selection = useCatalogSelection({
    clients: selectableCatalogs.clients,
    projects: selectableCatalogs.projects,
    projectTasks: selectableCatalogs.projectTasks,
    defaultLocation,
  });

  const hasValidDuration = parseFloat(duration) > 0;
  const trimmedNotes = notes.trim();
  const [submitting, setSubmitting] = useState(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  const canRepeat =
    hasScopedActionPermission(permissions, 'projects.tasks', 'update') && !!onMakeRecurring;
  const canSubmit = !submitting && hasValidDuration && trimmedNotes.length > 0;

  if (loadedSelectedDate !== selectedDate) {
    // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- React-supported prop snapshot adjustment; no updater callback is involved.
    setLoadedSelectedDate(selectedDate);
    dispatchForm({ type: 'setDate', date: selectedDate || getLocalDateString() });
  }

  const clearTaskError = () => {
    dispatchForm({ type: 'clearError', field: 'task' });
  };

  const [intents] = useState(() => new EntryIntents());
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    dispatchForm({ type: 'setErrors', errors: {} });

    const newErrors: DailyEntryErrors = {};
    const durationVal = parseFloat(duration);

    if (!selection.clientId) newErrors.clientId = t('entry.clientRequired');
    if (!selection.projectId) newErrors.projectId = t('entry.projectRequired');
    if (!selection.taskName) {
      newErrors.task = t('entry.taskRequired');
    }
    if (!trimmedNotes) newErrors.notes = t('entry.notesRequired');

    if (canRepeat && makeRecurring && recurrenceEndDate && date && recurrenceEndDate < date) {
      newErrors.recurrenceEndDate = t('entry.endDateAfterStart');
    }

    if (Object.keys(newErrors).length > 0) {
      dispatchForm({ type: 'setErrors', errors: newErrors });
      return;
    }

    const project = selectableCatalogs.projects.find((p) => p.id === selection.projectId);
    const client = selectableCatalogs.clients.find((c) => c.id === selection.clientId);

    setSubmitting(true);
    try {
      const draft: TimeEntryDraft = {
        date,
        clientId: selection.clientId,
        clientName: client?.name || 'Unknown Client',
        projectId: selection.projectId,
        projectName: project?.name || 'General',
        task: selection.taskName,
        taskId: selection.taskId,
        notes: trimmedNotes,
        duration: durationVal,
        location: selection.location,
      };
      const key = intents.key('daily', draft);
      const saved = await onAdd(draft, key);
      if (saved === false) return;
      intents.acknowledge('daily', key);
      selection.resetLocation();
      dispatchForm({ type: 'resetAfterSubmit' });
      if (canRepeat && makeRecurring && onMakeRecurring && selection.taskId) {
        const completed = await onMakeRecurring(
          selection.taskId,
          recurrencePattern,
          date,
          recurrenceEndDate || undefined,
          durationVal,
        );
        if (!completed) toastWarning(t('entry.repeatIncomplete'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecurrenceChange = (val: string) => {
    if (val === 'custom') {
      dispatchForm({ type: 'setCustomRepeatModalOpen', isOpen: true });
    } else {
      dispatchForm({ type: 'setRecurrencePattern', recurrencePattern: val });
    }
  };

  const handleAddCustomTaskSubmit = async (
    taskName: string,
    taskProjectId: string,
    _recurringConfig: RecurringConfig | undefined,
    description: string,
    details: TaskFormDetails,
    key?: string,
  ): Promise<ProjectTask> => {
    // If `onAddCustomTask` rejects, the throw propagates to TaskFormModal's submit handler,
    // which keeps the modal open and resets `isSubmitting` via its `finally`. No silent failure.
    const created = await onAddCustomTask(
      taskName,
      taskProjectId,
      undefined,
      description,
      details,
      key,
    );
    // The fresh task may not be in `filteredTasks` yet (parent re-render hasn't flowed back),
    // so pass the name explicitly so the hook doesn't fall back to a stale lookup.
    selection.setTask(created.id, created.name);
    dispatchForm({ type: 'resetRecurrence' });
    clearTaskError();
    return created;
  };

  const isExceedingGoal = useMemo(() => {
    const val = parseFloat(duration);
    if (Number.isNaN(val) || val <= 0) return false;
    return currentDayTotal + val > dailyGoal;
  }, [duration, currentDayTotal, dailyGoal]);

  // The "+ Custom Task..." option is only useful when a project is selected,
  // since the modal locks the project to the current selection.
  const allowCustomTask = canCreateCustomTask && selection.projectId !== '';
  const durationField = useMemo(
    () => (
      <Field className="min-w-0">
        <FieldLabel htmlFor="daily-entry-hours">
          {t('entry.hours')} <RequiredMark />
        </FieldLabel>
        <ValidatedNumberInput
          id="daily-entry-hours"
          value={duration}
          onValueChange={(value) => dispatchForm({ type: 'setDuration', duration: value })}
          placeholder="0,0"
          className="h-9 min-h-9 max-h-9 rounded-lg py-2"
        />
      </Field>
    ),
    [duration, t],
  );

  return (
    <div className="rounded-lg border border-border bg-background shadow-sm p-4">
      <DailyEntryHeader date={date} isExceedingGoal={isExceedingGoal} dailyGoal={dailyGoal} />

      <form onSubmit={handleSubmit} noValidate>
        <fieldset className="space-y-3 min-w-0" disabled={submitting}>
          <EntryCatalogSelector
            clients={selectableCatalogs.clients}
            filteredProjects={selection.filteredProjects}
            filteredTasks={selection.filteredTasks}
            selectedClientId={selection.clientId}
            selectedProjectId={selection.projectId}
            selectedTaskId={selection.taskId}
            location={selection.location}
            onClientChange={(id) => {
              selection.setClient(id);
              dispatchForm({ type: 'clearError', field: 'clientId' });
            }}
            onProjectChange={(id) => {
              selection.setProject(id);
              dispatchForm({ type: 'clearError', field: 'projectId' });
            }}
            onTaskChange={(taskId) => {
              if (taskId === CUSTOM_TASK_SENTINEL) {
                dispatchForm({ type: 'setAddTaskModalOpen', isOpen: true });
                return;
              }
              selection.setTask(taskId);
              clearTaskError();
            }}
            onLocationChange={selection.setLocation}
            allowCustomTask={allowCustomTask}
            errors={errors}
            className="gap-3 md:grid-cols-1 xl:grid-cols-1 [&_[data-slot=field]]:grid [&_[data-slot=field]]:grid-cols-[5rem_minmax(0,1fr)] [&_[data-slot=field]]:items-center"
          />

          <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-2">
            {durationField}
            <Field className="min-w-0" data-invalid={Boolean(errors.notes)}>
              <FieldLabel htmlFor="daily-entry-notes">
                {t('entry.notesDescription')} <RequiredMark />
              </FieldLabel>
              <Textarea
                id="daily-entry-notes"
                value={notes}
                // Wrap long notes visually while keeping the single-line input's Enter and paste behavior.
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  if (!e.altKey && !e.ctrlKey && !e.metaKey) submitButton.current?.click();
                }}
                onChange={(e) => {
                  dispatchForm({ type: 'setNotes', notes: e.target.value.replace(/\n/g, ' ') });
                  dispatchForm({ type: 'clearError', field: 'notes' });
                }}
                placeholder={t('entry.notesPlaceholder')}
                className="h-20 min-w-0 resize-none rounded-lg"
                required
                aria-invalid={Boolean(errors.notes)}
                // Kept in sync with server MAX_NOTES_LENGTH (server/services/timeEntries.ts).
                maxLength={2000}
              />
              <FieldError className="text-xs">{errors.notes}</FieldError>
            </Field>
          </div>

          <Button
            ref={submitButton}
            type="submit"
            disabled={!canSubmit}
            className="h-10 w-full rounded-lg"
          >
            <Save className="size-4" aria-hidden="true" />
            {t('entry.logTime')}
          </Button>

          {canRepeat && selection.taskId && (
            <DailyRepeatControls
              makeRecurring={makeRecurring}
              recurrencePattern={recurrencePattern}
              recurrenceEndDate={recurrenceEndDate}
              recurrenceEndDateError={errors.recurrenceEndDate}
              onToggleRecurring={() =>
                dispatchForm({ type: 'setMakeRecurring', makeRecurring: !makeRecurring })
              }
              onRecurrenceChange={handleRecurrenceChange}
              onRecurrenceEndDateChange={(value) => {
                dispatchForm({ type: 'setRecurrenceEndDate', recurrenceEndDate: value });
                dispatchForm({ type: 'clearError', field: 'recurrenceEndDate' });
              }}
            />
          )}
        </fieldset>
      </form>
      <CustomRepeatModal
        isOpen={isCustomRepeatModalOpen}
        onClose={() => dispatchForm({ type: 'setCustomRepeatModalOpen', isOpen: false })}
        onSave={(pattern) => {
          dispatchForm({ type: 'setRecurrencePattern', recurrencePattern: pattern });
          dispatchForm({ type: 'setCustomRepeatModalOpen', isOpen: false });
        }}
      />
      <TaskFormModal
        isOpen={isAddTaskModalOpen}
        onClose={() => dispatchForm({ type: 'setAddTaskModalOpen', isOpen: false })}
        mode="add"
        projects={selectableCatalogs.projects}
        clients={selectableCatalogs.clients}
        currency={currency}
        permissions={{
          canCreate: canCreateCustomTask,
          canUpdate: false,
          canDelete: false,
        }}
        onAdd={handleAddCustomTaskSubmit}
        onUpdate={() => {}}
        initialProjectId={selection.projectId}
        projectLocked={true}
      />
    </div>
  );
};

export default DailyView;
