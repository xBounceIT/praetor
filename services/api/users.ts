import type {
  Client,
  HourlyCostPeriod,
  MfaExemptionUser,
  Project,
  ProjectTask,
  ResponsibleUserOption,
  User,
} from '../../types';
import type { TrackerCatalogs } from '../../utils/trackerCatalogs';
import { fetchApi } from './client';
import { normalizeClient, normalizeProject, normalizeTask, normalizeUser } from './normalizers';

export type TotpExemptionUserOption = MfaExemptionUser;

export const usersApi = {
  list: (): Promise<User[]> => fetchApi<User[]>('/users').then((users) => users.map(normalizeUser)),

  listTotpExemptionOptions: (): Promise<TotpExemptionUserOption[]> =>
    fetchApi<TotpExemptionUserOption[]>('/users/totp-exemption-options'),

  getResponsibleOptions: (): Promise<ResponsibleUserOption[]> =>
    fetchApi<ResponsibleUserOption[]>('/users/responsible-options'),

  getHourlyCostPeriods: (id: string): Promise<HourlyCostPeriod[]> =>
    fetchApi<HourlyCostPeriod[]>(`/users/${id}/hourly-cost-periods`),

  create: (
    name: string,
    username: string,
    password: string | undefined,
    role: string,
    email: string,
    identity?: { authProviderId: string; authSubject: string },
  ): Promise<User> =>
    fetchApi<User>('/users', {
      method: 'POST',
      body: JSON.stringify({ name, username, password, role, email, ...identity }),
    }).then(normalizeUser),

  delete: (id: string): Promise<void> => fetchApi(`/users/${id}`, { method: 'DELETE' }),

  getAssignments: (
    id: string,
  ): Promise<{ clientIds: string[]; projectIds: string[]; taskIds: string[] }> =>
    fetchApi(`/users/${id}/assignments`),

  getTrackerCatalogs: (id: string): Promise<TrackerCatalogs> =>
    fetchApi<{
      clients: Client[];
      projects: Project[];
      projectTasks: ProjectTask[];
    }>(`/users/${id}/tracker-catalogs`).then((catalogs) => ({
      clients: catalogs.clients.map(normalizeClient),
      projects: catalogs.projects.map(normalizeProject),
      projectTasks: catalogs.projectTasks.map(normalizeTask),
    })),

  updateAssignments: (
    id: string,
    clientIds: string[],
    projectIds: string[],
    taskIds?: string[],
  ): Promise<void> =>
    fetchApi(`/users/${id}/assignments`, {
      method: 'POST',
      body: JSON.stringify({ clientIds, projectIds, taskIds }),
    }),

  update: (id: string, updates: Partial<User>): Promise<User> =>
    fetchApi<User>(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeUser),

  getRoles: (id: string): Promise<{ roleIds: string[]; primaryRoleId: string }> =>
    fetchApi(`/users/${id}/roles`),

  updateRoles: (
    id: string,
    roleIds: string[],
    primaryRoleId: string,
  ): Promise<{ roleIds: string[]; primaryRoleId: string }> =>
    fetchApi(`/users/${id}/roles`, {
      method: 'PUT',
      body: JSON.stringify({ roleIds, primaryRoleId }),
    }),

  resetTotp: (userId: string): Promise<{ ok: true }> =>
    fetchApi<{ ok: true }>(`/users/${userId}/2fa/reset`, { method: 'POST' }),
};
