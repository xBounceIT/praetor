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
  generateRecurringEntries: (
    refreshTaskId?: string,
    change?: number,
  ) => Promise<void | boolean> | void;
  taskUpdateQueueState: TaskUpdateQueueState;
  reconcileLegacyEntries?: () => void;
};

type TaskWrite =
  | { lineage: Map<string, number>; modified: Map<string, number>; version: string }
  | undefined;
export type TaskUpdateQueueState = {
  generation: number;
  confirmed: Map<string, TaskWrite>;
  queuedSignatures: Map<string, string>;
  pending: Map<string, { key: string; signature: string }>;
  queuedTaskUpdates: Map<string, Promise<TaskWrite>>;
  latestTaskUpdateSeqByField: Map<string, number>;
  nextTaskUpdateSeq: number;
  ruleKeys: Map<string, { key: string; signature: string }>;
  pendingRefresh: Map<string, { taskId?: string; change: number }>;
};

const taskUpdateFieldKey = (taskId: string, field: string): string => `${taskId}\u0000${field}`;

export const createTaskUpdateQueueState = (): TaskUpdateQueueState => ({
  generation: 0,
  confirmed: new Map(),
  queuedSignatures: new Map(),
  pending: new Map(),
  queuedTaskUpdates: new Map(),
  latestTaskUpdateSeqByField: new Map(),
  nextTaskUpdateSeq: 0,
  ruleKeys: new Map(),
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

  const update = async (
    id: string,
    { version, ...updates }: Partial<ProjectTask>,
    formKey?: string,
  ) => {
    const base = version ?? projectTasks.find((task) => task.id === id)?.version;
    const { generation, pending, queuedTaskUpdates, latestTaskUpdateSeqByField, queuedSignatures } =
      taskUpdateQueueState;
    const priorUpdate = queuedTaskUpdates.get(id);
    const confirmed = taskUpdateQueueState.confirmed.get(id);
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

      // An inline edit may start on any confirmed render in this queue. Forms keep their opening revision.
      // A second field can blur after the queue drains. Never carry an old draft
      // over a later save of its own field or over a different actor's revision.
      const history = previous ?? confirmed;
      const snapshot = base ? history?.lineage.get(base) : undefined;
      const chain =
        !formKey &&
        history &&
        snapshot !== undefined &&
        (previous ||
          Object.keys(activeUpdates).every(
            (field) => (history.modified.get(field) ?? 0) <= snapshot,
          ))
          ? history
          : undefined;
      const expected = chain?.version ?? base;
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
      if (!retry && !formKey && expected && updated.version) {
        const lineage = chain?.lineage ?? new Map([[expected, 0]]);
        const modified = chain?.modified ?? new Map<string, number>();
        for (const field of Object.keys(activeUpdates)) modified.set(field, updateSeq);
        lineage.set(updated.version, updateSeq);
        if (lineage.size > 64) {
          const oldest = lineage.keys().next();
          if (!oldest.done) lineage.delete(oldest.value);
        }
        const write = { lineage, modified, version: updated.version };
        taskUpdateQueueState.confirmed.set(id, write);
        return write;
      }
      taskUpdateQueueState.confirmed.delete(id);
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

  const refresh = async (id: string, pending: { taskId?: string; change: number }) => {
    if ((await generateRecurringEntries(pending.taskId, pending.change)) === false) return false;
    if (taskUpdateQueueState.pendingRefresh.get(id) === pending)
      taskUpdateQueueState.pendingRefresh.delete(id);
    return true;
  };

  const refreshDeleteVersion = async (updated: ProjectTask, generation: number) => {
    const taskId = updated.id;
    try {
      // Regenerating or removing entries also changes the deletion snapshot. Only apply it to the matching revision.
      if (updated.deleteVersion) {
        const latest = (await api.tasks.list()).find((row) => row.id === taskId);
        if (
          generation !== taskUpdateQueueState.generation ||
          !latest ||
          latest.version !== updated.version
        )
          return;
        setProjectTasks((prev) =>
          prev.map((row) =>
            row.id === taskId && row.version === updated.version
              ? { ...row, deleteVersion: latest.deleteVersion }
              : row,
          ),
        );
      }
    } catch (err) {
      // The write has already committed. Leave a conservative deletion snapshot on read failures.
      console.error('Failed to refresh task deletion version:', err);
    }
  };
  const makeRecurring = async (
    taskId: string,
    pattern: 'daily' | 'weekly' | 'monthly' | string,
    startDate?: string,
    endDate?: string,
    duration?: number,
    editingVersion?: string,
  ) => {
    try {
      const { generation } = taskUpdateQueueState;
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
      const version = editingVersion ?? previous?.version;
      const patch = {
        isRecurring: true,
        recurrencePattern: pattern,
        recurrenceStart: startDate || getLocalDateString(),
        recurrenceEnd: endDate ?? (previous?.recurrenceEnd ? null : undefined),
        recurrenceDuration: duration,
      };
      const signature = JSON.stringify([version, patch]);
      const last = taskUpdateQueueState.ruleKeys.get(taskId);
      const key = last?.signature === signature ? last.key : createBrowserUuid();
      taskUpdateQueueState.ruleKeys.set(taskId, { signature, key });
      const updated = version
        ? await api.tasks.update(taskId, { ...patch, version }, key)
        : await api.tasks.update(taskId, patch);
      if (taskUpdateQueueState.ruleKeys.get(taskId)?.key !== key) return false;
      taskUpdateQueueState.ruleKeys.delete(taskId);
      if (generation !== taskUpdateQueueState.generation) return false;
      if (
        version &&
        (!updated.isRecurring ||
          updated.recurrencePattern !== pattern ||
          updated.recurrenceStart !== patch.recurrenceStart ||
          (updated.recurrenceEnd || null) !== (endDate || null) ||
          (duration !== undefined && updated.recurrenceDuration !== duration))
      ) {
        deps.reconcileLegacyEntries?.();
        return false;
      }
      // Functional updater so a concurrent task edit/add during the awaited
      // api.tasks.update above is not clobbered by a stale snapshot.
      setProjectTasks((prev) =>
        prev.map((t) => (t.id === taskId && (!version || t.version === version) ? updated : t)),
      );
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
      const complete = await refresh(taskId, pending);
      if (generation === taskUpdateQueueState.generation)
        await refreshDeleteVersion(updated, generation);
      return complete;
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
    const { generation } = taskUpdateQueueState;
    try {
      const updated = await api.tasks.update(taskId, {
        isRecurring: false,
        recurrencePattern: undefined,
        recurrenceStart: undefined,
        recurrenceEnd: undefined,
      });
      if (generation !== taskUpdateQueueState.generation) return;
      setProjectTasks((prev) =>
        prev.map((t) =>
          t.id === taskId && t.version === task.version
            ? {
                ...updated,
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
        if (generation !== taskUpdateQueueState.generation) return;
        setEntries((prev) =>
          prev.filter((e) => !(e.isPlaceholder && (e.version ?? 1) === 1 && e.taskId === taskId)),
        );
      } else if (action === 'delete_future') {
        await api.entries.bulkDelete(task.projectId, task.name, { taskId, futureOnly: true });
        const today = getLocalDateString();
        if (generation !== taskUpdateQueueState.generation) return;
        setEntries((prev) => prev.filter((e) => !(e.taskId === taskId && e.date >= today)));
      } else if (action === 'delete_all') {
        await api.entries.bulkDelete(task.projectId, task.name, { taskId });
        if (generation !== taskUpdateQueueState.generation) return;
        setEntries((prev) => prev.filter((e) => !(e.taskId === taskId)));
      }
      deps.reconcileLegacyEntries?.();
      await refreshDeleteVersion(updated, generation);
    } catch (err) {
      console.error('Failed to handle recurring action:', err);
    }
  };

  const actor = taskUpdateQueueState.generation;
  const refreshAssignments = async (taskId: string) => {
    const original = projectTasks.find((row) => row.id === taskId);
    if (original && actor === taskUpdateQueueState.generation)
      await refreshDeleteVersion(original, actor);
  };
  return { update, makeRecurring, recurringAction, refreshAssignments };
};
