import i18next from 'i18next';
import type React from 'react';
import type { AddProjectFormInput } from '../../components/projects/ProjectsView';
import api, { ApiError } from '../../services/api';
import type { Project, ProjectTask, TimeEntry } from '../../types';
import { createBrowserUuid } from '../../utils/browserUuid';
import { getErrorMessage } from '../../utils/errors';
import { toastError } from '../../utils/toast';

export type ProjectHandlersDeps = {
  setProjects: React.Dispatch<React.SetStateAction<Project[]>>;
  setProjectTasks: React.Dispatch<React.SetStateAction<ProjectTask[]>>;
  setEntries: React.Dispatch<React.SetStateAction<TimeEntry[]>>;
};

// Re-export so callers don't need to know which module defines the form's submit shape.
export type AddProjectInput = AddProjectFormInput;

export const makeProjectHandlers = (deps: ProjectHandlersDeps) => {
  const { setProjects, setProjectTasks, setEntries } = deps;

  const add = async (input: AddProjectInput): Promise<Project | null> => {
    try {
      if (input.tipo !== 'interno' && !input.clientId) throw new Error('Client is required');
      if (input.tipo !== 'interno' && !input.orderId) throw new Error('Order is required');

      const project = await api.projects.create({
        name: input.name,
        clientId: input.clientId,
        description: input.description,
        orderId: input.tipo === 'interno' ? null : input.orderId,
        offerId: input.tipo === 'interno' ? null : input.offerId || null,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        revenue: input.revenue,
        billingType: input.billingType,
        billingFrequency: input.billingFrequency,
        tipo: input.tipo,
        status: input.status,
      });
      setProjects((prev) => [...prev, project]);

      if (input.draftTasks && input.draftTasks.length > 0) {
        const createdTasks = await Promise.all(
          input.draftTasks.map((t) =>
            api.tasks.create(
              t.name,
              project.id,
              undefined,
              false,
              undefined,
              t.revenue,
              t.notes,
              t.monthlyEffort,
              t.billingType,
              t.billingFrequency,
              t.duration,
            ),
          ),
        );
        setProjectTasks((prev) => [...prev, ...createdTasks]);
      }
      return project;
    } catch (err) {
      console.error('Failed to add project:', err);
      toastError(`Failed to add project: ${getErrorMessage(err)}`);
      return null;
    }
  };

  const addTask = async (
    name: string,
    projectId: string,
    recurringConfig?: { isRecurring: boolean; pattern: 'daily' | 'weekly' | 'monthly' },
    description?: string,
    details?: Pick<
      ProjectTask,
      'monthlyEffort' | 'duration' | 'revenue' | 'notes' | 'billingType' | 'billingFrequency'
    >,
  ): Promise<ProjectTask> => {
    try {
      const task = await api.tasks.create(
        name,
        projectId,
        description,
        recurringConfig?.isRecurring,
        recurringConfig?.pattern,
        details?.revenue,
        details?.notes,
        details?.monthlyEffort,
        details?.billingType,
        details?.billingFrequency,
        details?.duration,
      );
      setProjectTasks((prev) => [...prev, task]);
      return task;
    } catch (err) {
      console.error('Failed to add task:', err);
      toastError(`Failed to add task: ${getErrorMessage(err)}`);
      throw err;
    }
  };

  const pendingEdits = new Map<
    string,
    { signature: string; key: string; busy: boolean; draft?: symbol }
  >();
  const pendingDeletes = new Set<string>();
  const clearPendingEdits = () => {
    pendingEdits.clear();
    pendingDeletes.clear();
  };
  const update = async (
    id: string,
    updates: Partial<Project>,
    draft?: symbol,
  ): Promise<Project | null> => {
    const previous = pendingEdits.get(id);
    if (previous?.busy) return null;
    const signature = JSON.stringify(updates);
    const intent =
      previous?.signature === signature && previous.draft === draft
        ? previous
        : { signature, draft, key: createBrowserUuid(), busy: false };
    pendingEdits.set(id, intent);
    intent.busy = true;
    try {
      const updated = await api.projects.update(id, updates, intent.key);
      if (pendingEdits.get(id) !== intent) return null;
      pendingEdits.delete(id);
      setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
      return updated;
    } catch (err) {
      if (pendingEdits.get(id) !== intent) return null;
      console.error('Failed to update project:', err);
      if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408 &&
        err.status !== 429
      )
        pendingEdits.delete(id);
      toastError(
        err instanceof ApiError && err.status === 409
          ? i18next.t('projects:detail.editConflict')
          : 'Failed to update project',
      );
      return null;
    } finally {
      intent.busy = false;
    }
  };

  const remove = async (id: string, deleteVersion: string | undefined, key: string) => {
    if (!deleteVersion) {
      toastError(i18next.t('projects:detail.deleteConflict'));
      return false;
    }
    if (pendingDeletes.has(key)) return false;
    pendingDeletes.add(key);
    try {
      await api.projects.delete(id, deleteVersion, key);
      if (!pendingDeletes.has(key)) return false;
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setProjectTasks((prev) => prev.filter((t) => t.projectId !== id));
      setEntries((prev) => prev.filter((e) => e.projectId !== id));
      return true;
    } catch (err) {
      if (pendingDeletes.has(key))
        toastError(
          err instanceof ApiError && err.status === 409
            ? i18next.t('projects:detail.deleteConflict')
            : 'Failed to delete project',
        );
      return false;
    } finally {
      pendingDeletes.delete(key);
    }
  };

  return { add, addTask, update, delete: remove, clearPendingEdits };
};
