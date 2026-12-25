import type { ProjectTask, TimeEntry, TimeEntryDraft } from '../types';

export type TimeEntryDuplicateDraft = TimeEntryDraft;

/** Build create payloads that copy catalog fields onto new dates (never placeholders). */
export const buildDuplicateTimeEntryDrafts = (
  entry: Pick<
    TimeEntry,
    | 'clientId'
    | 'clientName'
    | 'projectId'
    | 'projectName'
    | 'task'
    | 'taskId'
    | 'duration'
    | 'location'
  > & { notes?: string | null },
  dates: string[],
  tasks: readonly Pick<ProjectTask, 'id' | 'projectId' | 'name'>[] = [],
): TimeEntryDuplicateDraft[] => {
  const notes = entry.notes?.trim();
  if (!notes) throw new Error('notes is required');

  const currentTask = entry.taskId
    ? tasks.find((task) => task.id === entry.taskId && task.projectId === entry.projectId)
    : undefined;
  return dates.map((date) => ({
    date,
    clientId: entry.clientId,
    clientName: entry.clientName,
    projectId: entry.projectId,
    projectName: entry.projectName,
    task: currentTask?.name ?? entry.task,
    taskId: entry.taskId,
    notes,
    duration: entry.duration,
    location: entry.location,
    isPlaceholder: false,
  }));
};

/** Dates that already have the same project+task key as the source entry (excluding source). */
export const collectDuplicateConflictDates = (
  entries: Array<Pick<TimeEntry, 'id' | 'date' | 'projectId' | 'task' | 'taskId'>>,
  source: Pick<TimeEntry, 'id' | 'date' | 'projectId' | 'task' | 'taskId'>,
): string[] => {
  const dates = new Set<string>();
  for (const entry of entries) {
    if (entry.id === source.id) continue;
    if (entry.date === source.date) continue;
    const sameTask =
      entry.taskId && source.taskId ? entry.taskId === source.taskId : entry.task === source.task;
    if (entry.projectId === source.projectId && sameTask) {
      dates.add(entry.date);
    }
  }
  return [...dates].sort();
};

/** How many selected dates already hold the same project+task (warning/toast only). */
export const countSelectedConflictDates = (
  selectedDates: string[],
  conflictDates: Iterable<string>,
): number => {
  const conflicts = new Set(conflictDates);
  return selectedDates.filter((date) => conflicts.has(date)).length;
};
