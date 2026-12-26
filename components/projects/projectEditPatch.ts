import type { Project } from '../../types';

// A deliberate first tipo selection must be saved even if it equals
// the rollout default. Empty description clears the stored text.
export function projectEditPatch(project: Project, draft: Partial<Project>): Partial<Project> {
  const changes = Object.entries(draft).filter(([field, value]) => {
    if (value === undefined || field === 'version') return false;
    if (field === 'tipo' && !project.tipoConfirmed) return true;
    if (field === 'description') return value !== (project.description ?? '');
    return value !== (project[field as keyof Project] ?? null);
  });
  const patch: Partial<Project> = Object.fromEntries(changes);
  if (patch.description === '') patch.description = null;
  return { ...patch, version: project.version };
}
