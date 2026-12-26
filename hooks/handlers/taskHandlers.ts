import i18next from 'i18next';
import type React from 'react';
import api, { ApiError } from '../../services/api';
import type { ProjectTask, TimeEntry } from '../../types';
import { createBrowserUuid } from '../../utils/browserUuid';
import { getLocalDateString } from '../../utils/date';
import { toastError } from '../../utils/toast';

export type TaskHandlersDeps = {
  projectTasks: ProjectTask[];
  setProjectTasks: React.Dispatch<React.SetStateAction<ProjectTask[]>>;
  setEntries: React.Dispatch<React.SetStateAction<TimeEntry[]>>;
  generateRecurringEntries: (refreshTaskId?: string) => Promise<void | boolean> | void;
  taskUpdateQueueState: TaskUpdateQueueState;
  reconcileLegacyEntries?: () => void;
};

type TaskWrite = { base?: string; version?: string } | undefined;
export type TaskUpdateQueueState = {
  generation: number;
  queuedSignatures: Map<string, string>;
  pending: Map<string, { key: string; signature: string }>;
  queuedTaskUpdates: Map<string, Promise<TaskWrite>>;
  latestTaskUpdateSeqByField: Map<string, number>;
  nextTaskUpdateSeq: number;
};

const taskUpdateFieldKey = (taskId: string, field: string): string => `${taskId}\u0000${field}`;

export const createTaskUpdateQueueState = (): TaskUpdateQueueState => ({
  generation: 0,
  queuedSignatures: new Map(),
  pending: new Map(),
  queuedTaskUpdates: new Map(),
  latestTaskUpdateSeqByField: new Map(),
  nextTaskUpdateSeq: 0,
});

export const makeTaskHandlers = (deps: TaskHandlersDeps) => {
  const {
    projectTasks,
    setProjectTasks,
    setEntries,
    generateRecurringEntries,
    taskUpdateQueueState,
  } = deps;

  const update = async (
    id: string,
    { version, ...updates }: Partial<ProjectTask>,
    formKey?: string,
  ) => {
    const base = version ?? projectTasks.find((task) => task.id === id)?.version;
    const { generation, pending, queuedTaskUpdates, latestTaskUpdateSeqByField, queuedSignatures } =
      taskUpdateQueueState;
    const priorUpdate = queuedTaskUpdates.get(id);
    const queuedSignature = JSON.stringify([base, updates, formKey]);
    if (!formKey && priorUpdate && queuedSignatures.get(id) === queuedSignature) {
      await priorUpdate.catch(() => undefined);
      return;
    }
    queuedSignatures.set(id, queuedSignature);
    const updateFields = Object.keys(updates);
    const updateSeq = ++taskUpdateQueueState.nextTaskUpdateSeq;
    for (const field of updateFields) {
      latestTaskUpdateSeqByField.set(taskUpdateFieldKey(id, field), updateSeq);
    }
    const runUpdate = async (previous?: TaskWrite): Promise<TaskWrite> => {
      if (taskUpdateQueueState.generation !== generation) return;
      const activeUpdates =
        formKey || updateFields.length === 0
          ? updates
          : (Object.fromEntries(
              Object.entries(updates).filter(
                ([field]) =>
                  latestTaskUpdateSeqByField.get(taskUpdateFieldKey(id, field)) === updateSeq,
              ),
            ) as Partial<ProjectTask>);
      if (updateFields.length > 0 && Object.keys(activeUpdates).length === 0) return previous;

      // Only chain inline edits issued against the same snapshot. A form owns its original version.
      const expected = !formKey && previous && previous.base === base ? previous.version : base;
      const signature = JSON.stringify([expected, activeUpdates]);
      const prior = pending.get(id);
      const retry = prior?.signature === signature && (!formKey || formKey === prior.key);
      const key = formKey ?? (retry ? prior.key : createBrowserUuid());
      pending.set(id, { key, signature });
      const updated = await api.tasks.update(
        id,
        expected ? { ...activeUpdates, version: expected } : activeUpdates,
        key,
      );
      if (taskUpdateQueueState.generation !== generation) return;
      pending.delete(id);
      setProjectTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
      // Replay returns current data which could include another editor's changes.
      if (!retry && !formKey) return { base, version: updated.version };
    };
    const updateRequest = priorUpdate
      ? priorUpdate.catch(() => undefined).then(runUpdate)
      : runUpdate();
    queuedTaskUpdates.set(id, updateRequest);
    try {
      await updateRequest;
    } catch (err) {
      if (taskUpdateQueueState.generation === generation) {
        console.error('Failed to update task:', err);
        toastError(
          err instanceof ApiError && err.status === 409
            ? i18next.t('projects:tasks.conflict')
            : 'Failed to update task',
        );
      }
      if (formKey) throw err;
    } finally {
      if (queuedTaskUpdates.get(id) === updateRequest) {
        queuedTaskUpdates.delete(id);
        queuedSignatures.delete(id);
      }
      for (const field of updateFields) {
        const key = taskUpdateFieldKey(id, field);
        if (latestTaskUpdateSeqByField.get(key) === updateSeq) {
          latestTaskUpdateSeqByField.delete(key);
        }
      }
    }
  };

  const makeRecurring = async (
    taskId: string,
    pattern: 'daily' | 'weekly' | 'monthly' | string,
    startDate?: string,
    endDate?: string,
    duration?: number,
  ) => {
    try {
      const previous = projectTasks.find((task) => task.id === taskId);
      const updated = await api.tasks.update(taskId, {
        isRecurring: true,
        recurrencePattern: pattern,
        recurrenceStart: startDate || getLocalDateString(),
        recurrenceEnd: endDate ?? (previous?.recurrenceEnd ? null : undefined),
        recurrenceDuration: duration,
      });
      // Functional updater so a concurrent task edit/add during the awaited
      // api.tasks.update above is not clobbered by a stale snapshot.
      setProjectTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      // Removing only the end date leaves existing placeholders valid, including
      // those outside the generation window. Other edits need an atomic refresh.
      const onlyRemovedEnd =
        previous?.recurrenceEnd &&
        !updated.recurrenceEnd &&
        previous.recurrencePattern === updated.recurrencePattern &&
        previous.recurrenceStart === updated.recurrenceStart &&
        previous.recurrenceDuration === updated.recurrenceDuration;
      const refreshTaskId = previous?.isRecurring && !onlyRemovedEnd ? taskId : undefined;
      return (await generateRecurringEntries(refreshTaskId)) !== false;
    } catch (err) {
      console.error('Failed to make task recurring:', err);
      return false;
    }
  };

  const recurringAction = async (
    taskId: string,
    action: 'stop' | 'delete_future' | 'delete_all',
  ) => {
    const task = projectTasks.find((t) => t.id === taskId);
    if (!task) return;

    try {
      await api.tasks.update(taskId, {
        isRecurring: false,
        recurrencePattern: undefined,
        recurrenceStart: undefined,
        recurrenceEnd: undefined,
      });
      setProjectTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                isRecurring: false,
                recurrencePattern: undefined,
                recurrenceStart: undefined,
                recurrenceEnd: undefined,
              }
            : t,
        ),
      );

      if (action === 'stop') {
        await api.entries.bulkDelete(task.projectId, task.name, { taskId, placeholderOnly: true });
        setEntries((prev) => prev.filter((e) => !(e.isPlaceholder && e.taskId === taskId)));
      } else if (action === 'delete_future') {
        await api.entries.bulkDelete(task.projectId, task.name, { taskId, futureOnly: true });
        const today = getLocalDateString();
        setEntries((prev) => prev.filter((e) => !(e.taskId === taskId && e.date >= today)));
      } else if (action === 'delete_all') {
        await api.entries.bulkDelete(task.projectId, task.name, { taskId });
        setEntries((prev) => prev.filter((e) => !(e.taskId === taskId)));
      }
      deps.reconcileLegacyEntries?.();
    } catch (err) {
      console.error('Failed to handle recurring action:', err);
    }
  };

  return { update, makeRecurring, recurringAction };
};
