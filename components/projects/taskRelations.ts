import type { Client, Project, ProjectTask } from '../../types';

type TaskRef = Pick<ProjectTask, 'projectId'>;

// Keep Array.find's first match even when a list contains duplicate IDs.
function firstById<T extends { id: string }>(items: readonly T[]) {
  const index = new Map<string, T>();
  for (const item of items) {
    if (!index.has(item.id)) index.set(item.id, item);
  }
  return index;
}

export function taskRelations(
  projects: readonly Pick<Project, 'id' | 'name' | 'clientId' | 'isDisabled'>[],
  clients: readonly Pick<Client, 'id' | 'name' | 'isDisabled'>[],
) {
  const projectsById = firstById(projects);
  const clientsById = firstById(clients);
  const projectFor = (task: TaskRef) => projectsById.get(task.projectId);
  const clientFor = (task: TaskRef) => {
    const project = projectFor(task);
    return project && clientsById.get(project.clientId);
  };
  const inheritedDisabled = (task: TaskRef) => {
    const project = projectFor(task);
    return !!(project && (project.isDisabled || clientsById.get(project.clientId)?.isDisabled));
  };
  return { projectFor, clientFor, inheritedDisabled };
}
