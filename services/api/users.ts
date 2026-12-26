import type {
  Client,
  HourlyCostPeriod,
  Project,
  ProjectTask,
  ResponsibleUserOption,
  SsoUserIdentity,
  UserRoleAssignment,
  UserUpdate,
  User,
} from '../../types';
import type { TrackerCatalogs } from '../../utils/trackerCatalogs';
import { fetchApi } from './client';
import { normalizeClient, normalizeProject, normalizeTask, normalizeUser } from './normalizers';

export interface UserTaskAssignmentDetail {
  taskId: string;
  assignmentSource: 'manual' | 'top_manager_auto' | 'project_cascade';
  time: { loggedHours: number; entryCount: number; lastEntryDate: string } | null;
}

export interface UserAssignments {
  cascadeClientIds?: string[];
  clientIds: string[];
  projectIds: string[];
  taskIds: string[];
  taskDetails?: UserTaskAssignmentDetail[];
}

export type ExpectedUserAssignments = Partial<
  Pick<UserAssignments, 'clientIds' | 'projectIds' | 'taskIds'>
>;

export const usersApi = {
  list: (): Promise<User[]> => fetchApi<User[]>('/users').then((users) => users.map(normalizeUser)),

  getResponsibleOptions: (): Promise<ResponsibleUserOption[]> =>
    fetchApi<ResponsibleUserOption[]>('/users/responsible-options'),

  getHourlyCostPeriods: (id: string): Promise<HourlyCostPeriod[]> =>
    fetchApi<HourlyCostPeriod[]>(`/users/${id}/hourly-cost-periods`),

  create: (
    name: string,
    username: string,
    password: string | undefined,
    role: string | UserRoleAssignment,
    email: string,
    identity?: SsoUserIdentity,
  ): Promise<User> =>
    fetchApi<User>('/users', {
      method: 'POST',
      body: JSON.stringify({
        name,
        username,
        password,
        email,
        ...identity,
        ...(typeof role === 'string' ? { role } : role),
      }),
    }).then(normalizeUser),

  delete: (id: string): Promise<void> => fetchApi(`/users/${id}`, { method: 'DELETE' }),

  getAssignments: (
    id: string,
    details: boolean | 'clientSources' = false,
  ): Promise<UserAssignments> =>
    fetchApi(
      `/users/${id}/assignments${details === 'clientSources' ? '?includeClientSources=true' : details ? '?includeTaskDetails=true' : ''}`,
    ),

  getTrackerCatalogs: (id: string, signal?: AbortSignal): Promise<TrackerCatalogs> =>
    fetchApi<{
      clients: Client[];
      projects: Project[];
      projectTasks: ProjectTask[];
    }>(`/users/${id}/tracker-catalogs`, { signal }).then((catalogs) => ({
      clients: catalogs.clients.map(normalizeClient),
      projects: catalogs.projects.map(normalizeProject),
      projectTasks: catalogs.projectTasks.map(normalizeTask),
    })),

  updateAssignments: (
    id: string,
    clientIds: string[] | undefined,
    projectIds: string[] | undefined,
    taskIds?: string[],
    expectedAssignments?: ExpectedUserAssignments,
  ): Promise<void> =>
    fetchApi(`/users/${id}/assignments`, {
      method: 'POST',
      body: JSON.stringify({ clientIds, projectIds, taskIds, expectedAssignments }),
    }),

  update: (id: string, updates: UserUpdate): Promise<User> =>
    fetchApi<User>(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }).then(normalizeUser),

  getRoles: (id: string): Promise<UserRoleAssignment> => fetchApi(`/users/${id}/roles`),

  updateRoles: (
    id: string,
    roleIds: string[],
    primaryRoleId: string,
  ): Promise<UserRoleAssignment> =>
    fetchApi(`/users/${id}/roles`, {
      method: 'PUT',
      body: JSON.stringify({ roleIds, primaryRoleId }),
    }),
};
