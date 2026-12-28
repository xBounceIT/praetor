import { Repeat, Save } from 'lucide-react';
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
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '../ui/popover';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import EntryCatalogSelector from './EntryCatalogSelector';
import { CUSTOM_TASK_SENTINEL, useCatalogSelection } from './useCatalogSelection';

type DailyEntryErrors = {
  clientId?: string;
  projectId?: string;
  task?: string;
  notes?: string;
};

type DailyRecurrence = {
  makeRecurring: boolean;
  recurrencePattern: string;
  recurrenceEndDate: string;
};

const defaultRecurrence: DailyRecurrence = {
  makeRecurring: false,
  recurrencePattern: 'weekly',
  recurrenceEndDate: '',
};

const invalidEndDate = (start: string, end: string) => Boolean(start && end && end < start);

type DailyEntryFormState = {
  date: string;
  notes: string;
  duration: string;
  errors: DailyEntryErrors;
  recurrence: DailyRecurrence;
  isAddTaskModalOpen: boolean;
};

type DailyEntryFormAction =
  | { type: 'setDate'; date: string }
  | { type: 'setNotes'; notes: string }
  | { type: 'setDuration'; duration: string }
  | { type: 'setErrors'; errors: DailyEntryErrors }
  | { type: 'clearError'; field: keyof DailyEntryErrors }
  | { type: 'setRecurrence'; recurrence: DailyRecurrence }
  | { type: 'setAddTaskModalOpen'; isOpen: boolean }
  | { type: 'resetAfterSubmit' };

const initialDailyEntryFormState: DailyEntryFormState = {
  date: '',
  notes: '',
  duration: '',
  errors: {},
  recurrence: defaultRecurrence,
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
    case 'setRecurrence':
      return { ...state, recurrence: action.recurrence };
    case 'setAddTaskModalOpen':
      return { ...state, isAddTaskModalOpen: action.isOpen };
    case 'resetAfterSubmit':
      return {
        ...state,
        notes: '',
        duration: '',
        errors: {},
        recurrence: defaultRecurrence,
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
  children: React.ReactNode;
}> = ({ date, isExceedingGoal, dailyGoal, children }) => {
  const { t, i18n } = useTranslation('timesheets');

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex flex-col">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground leading-none mb-1">
            {t('entry.loggingFor')}
          </span>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 leading-none">
            <span className="text-base sm:text-lg font-black text-praetor uppercase">
              {formatDateOnlyForLocale(date, i18n.language, { weekday: 'long' })}
            </span>
            <span className="text-sm sm:text-base font-medium text-muted-foreground">
              {formatDateOnlyForLocale(date, i18n.language, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      </div>
      {children}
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
  date: string;
  recurrence: DailyRecurrence;
  onCancel: () => void;
  onApply: (value: DailyRecurrence) => void;
}> = ({ date, recurrence, onCancel, onApply }) => {
  const { t } = useTranslation('timesheets');
  const [pattern, setPattern] = useState(recurrence.recurrencePattern);
  const [endDate, setEndDate] = useState(recurrence.recurrenceEndDate);
  const [customOpen, setCustomOpen] = useState(false);
  const custom = pattern.startsWith('monthly:');
  const invalid = invalidEndDate(date, endDate);

  return (
    <>
      <PopoverHeader>
        <PopoverTitle id="daily-repeat-title">{t('entry.repeatTask')}</PopoverTitle>
        <PopoverDescription id="daily-repeat-description">
          {t('entry.repeatDescription')}
        </PopoverDescription>
      </PopoverHeader>
      <SelectControl
        id="daily-repeat-pattern"
        label={t('entry.repeatFrequency')}
        options={[
          { id: 'daily', name: t('entry.recurrencePatterns.daily') },
          { id: 'weekly', name: t('entry.recurrencePatterns.weekly') },
          { id: 'monthly', name: t('entry.recurrencePatterns.monthly') },
          {
            id: 'custom',
            name: custom
              ? formatRecurrencePattern(pattern, t)
              : t('entry.recurrencePatterns.custom'),
          },
        ]}
        value={custom ? 'custom' : pattern}
        onChange={(value) => {
          if (value === 'custom') setCustomOpen(true);
          else setPattern(value as string);
        }}
      />
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor="daily-repeat-end">{t('entry.until')}</FieldLabel>
        <DateField
          id="daily-repeat-end"
          value={endDate}
          onChange={setEndDate}
          placeholder={t('recurring.noExpiration')}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'daily-repeat-error' : undefined}
        />
        <FieldError id="daily-repeat-error" role="alert">
          {invalid && t('entry.endDateAfterStart')}
        </FieldError>
      </Field>
      <div className="flex justify-end gap-2">
        {recurrence.makeRecurring && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            onClick={() => onApply({ ...recurrence, makeRecurring: false })}
          >
            {t('entry.noRepeat')}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common:buttons.cancel')}
        </Button>
        <Button
          type="button"
          disabled={invalid}
          onClick={() =>
            onApply({ makeRecurring: true, recurrencePattern: pattern, recurrenceEndDate: endDate })
          }
        >
          {t('common:buttons.apply')}
        </Button>
      </div>
      {customOpen && (
        <CustomRepeatModal
          isOpen
          initialPattern={pattern}
          onClose={() => {
            setCustomOpen(false);
            requestAnimationFrame(() => document.getElementById('daily-repeat-pattern')?.focus());
          }}
          onSave={setPattern}
        />
      )}
    </>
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
  const { date, notes, duration, errors, recurrence, isAddTaskModalOpen } = form;
  const { makeRecurring, recurrencePattern, recurrenceEndDate } = recurrence;
  const [repeatOpen, setRepeatOpen] = useState(false);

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

    const invalidRepeat = canRepeat && makeRecurring && invalidEndDate(date, recurrenceEndDate);
    if (Object.keys(newErrors).length > 0 || invalidRepeat) {
      dispatchForm({ type: 'setErrors', errors: newErrors });
      if (invalidRepeat) setRepeatOpen(true);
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
    dispatchForm({ type: 'setRecurrence', recurrence: defaultRecurrence });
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
    <div
      data-slot="daily-entry"
      className="rounded-lg border border-border bg-background shadow-sm p-4"
    >
      <DailyEntryHeader date={date} isExceedingGoal={isExceedingGoal} dailyGoal={dailyGoal}>
        {canRepeat && selection.taskId && (
          <Popover open={repeatOpen} onOpenChange={setRepeatOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant={makeRecurring ? 'default' : 'outline'}
                    size="icon"
                    disabled={submitting}
                    aria-label={t('entry.repeatTask')}
                    aria-pressed={makeRecurring}
                  >
                    <Repeat aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>{t('entry.repeatTask')}</TooltipContent>
            </Tooltip>
            <PopoverContent
              side="right"
              align="start"
              sideOffset={24}
              collisionPadding={8}
              className="z-40 grid w-88 gap-4"
              aria-labelledby="daily-repeat-title"
              aria-describedby="daily-repeat-description"
            >
              <DailyRepeatControls
                date={date}
                recurrence={recurrence}
                onCancel={() => setRepeatOpen(false)}
                onApply={(value) => {
                  dispatchForm({ type: 'setRecurrence', recurrence: value });
                  setRepeatOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        )}
      </DailyEntryHeader>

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
            extraTrailing={durationField}
            className="gap-3 md:grid-cols-1 xl:grid-cols-1 [&_[data-slot=field]]:grid [&_[data-slot=field]]:grid-cols-[5rem_minmax(0,1fr)] [&_[data-slot=field]]:items-center"
          />

          <Field className="min-w-0" data-invalid={Boolean(errors.notes)}>
            <FieldLabel htmlFor="daily-entry-notes">
              {t('entry.notes')} <RequiredMark />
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

          <Button
            ref={submitButton}
            type="submit"
            disabled={!canSubmit}
            className="h-10 w-full rounded-lg"
          >
            <Save className="size-4" aria-hidden="true" />
            {t('entry.logTime')}
          </Button>
        </fieldset>
      </form>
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
