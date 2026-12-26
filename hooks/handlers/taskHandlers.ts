import type React from 'react';
import api from '../../services/api';
import type { ProjectTask, TimeEntry } from '../../types';
import { getLocalDateString } from '../../utils/date';

export type TaskHandlersDeps = {
  projectTasks: ProjectTask[];
  setProjectTasks: React.Dispatch<React.SetStateAction<ProjectTask[]>>;
  setEntries: React.Dispatch<React.SetStateAction<TimeEntry[]>>;
  generateRecurringEntries: (
    refreshTaskId?: string,
    change?: number,
  ) => Promise<void | boolean> | void;
  taskUpdateQueueState: TaskUpdateQueueState;
  reconcileLegacyEntries?: () => void;
};

export type TaskUpdateQueueState = {
  queuedTaskUpdates: Map<string, Promise<void>>;
  latestTaskUpdateSeqByField: Map<string, number>;
  nextTaskUpdateSeq: number;
  pendingRefresh: Map<string, { taskId?: string; change: number }>;
};

const taskUpdateFieldKey = (taskId: string, field: string): string => `${taskId}\u0000${field}`;

export const createTaskUpdateQueueState = (): TaskUpdateQueueState => ({
  queuedTaskUpdates: new Map(),
  latestTaskUpdateSeqByField: new Map(),
  nextTaskUpdateSeq: 0,
  pendingRefresh: new Map(),
});

export const makeTaskHandlers = (deps: TaskHandlersDeps) => {
  const {
    projectTasks,
    setProjectTasks,
    setEntries,
    generateRecurringEntries,
    taskUpdateQueueState,
  } = deps;

  const update = async (id: string, updates: Partial<ProjectTask>) => {
    const { queuedTaskUpdates, latestTaskUpdateSeqByField } = taskUpdateQueueState;
    const updateFields = Object.keys(updates);
    const updateSeq = ++taskUpdateQueueState.nextTaskUpdateSeq;
    for (const field of updateFields) {
      latestTaskUpdateSeqByField.set(taskUpdateFieldKey(id, field), updateSeq);
    }
    const priorUpdate = queuedTaskUpdates.get(id) ?? Promise.resolve();
    const runUpdate = async () => {
      const activeUpdates =
        updateFields.length === 0
          ? updates
          : (Object.fromEntries(
              Object.entries(updates).filter(
                ([field]) =>
                  latestTaskUpdateSeqByField.get(taskUpdateFieldKey(id, field)) === updateSeq,
              ),
            ) as Partial<ProjectTask>);
      if (updateFields.length > 0 && Object.keys(activeUpdates).length === 0) return;

      const updated = await api.tasks.update(id, activeUpdates);
      setProjectTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
    };
    const updateRequest = queuedTaskUpdates.has(id)
      ? priorUpdate.catch(() => undefined).then(runUpdate)
      : runUpdate();
    queuedTaskUpdates.set(id, updateRequest);
    try {
      await updateRequest;
    } catch (err) {
      console.error('Failed to update task:', err);
    } finally {
      if (queuedTaskUpdates.get(id) === updateRequest) {
        queuedTaskUpdates.delete(id);
      }
      for (const field of updateFields) {
        const key = taskUpdateFieldKey(id, field);
        if (latestTaskUpdateSeqByField.get(key) === updateSeq) {
          latestTaskUpdateSeqByField.delete(key);
        }
      }
    }
  };

  const refresh = async (id: string, pending: { taskId?: string; change: number }) => {
    if ((await generateRecurringEntries(pending.taskId, pending.change)) === false) return false;
    if (taskUpdateQueueState.pendingRefresh.get(id) === pending)
      taskUpdateQueueState.pendingRefresh.delete(id);
    return true;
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
      if (
        previous?.isRecurring &&
        previous.recurrencePattern === pattern &&
        (previous.recurrenceStart || getLocalDateString()) ===
          (startDate || getLocalDateString()) &&
        (previous.recurrenceEnd || null) === (endDate || null) &&
        (previous.recurrenceDuration ?? 0) === (duration ?? 0)
      ) {
        const pending = taskUpdateQueueState.pendingRefresh.get(taskId);
        return pending ? await refresh(taskId, pending) : true;
      }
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
      const pending = { taskId: refreshTaskId, change: ++taskUpdateQueueState.nextTaskUpdateSeq };
      taskUpdateQueueState.pendingRefresh.set(taskId, pending);
      return await refresh(taskId, pending);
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
        setEntries((prev) =>
          prev.filter((e) => !(e.isPlaceholder && (e.version ?? 1) === 1 && e.taskId === taskId)),
        );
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
