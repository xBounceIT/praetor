import type React from 'react';
import api from '../../services/api';
import type {
  Role,
  SsoUserIdentity,
  UserRoleAssignment,
  UserUpdate,
  User,
  WorkUnit,
  WorkUnitMutationPayload,
} from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { TOP_MANAGER_ROLE_ID } from '../../utils/permissions';
import { toastError } from '../../utils/toast';

export type WorkUnitRefreshOptions = {
  signal?: AbortSignal;
  removedUserIds?: string[];
};

export type UserHandlersDeps = {
  currentUser: User | null;
  viewingUserId: string;
  users: User[];
  emailSaves: Map<string, { pending: number; submitted: number; applied: number; email?: string }>;
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  setRoles: React.Dispatch<React.SetStateAction<Role[]>>;
  setWorkUnits: React.Dispatch<React.SetStateAction<WorkUnit[]>>;
  setViewingUserId: React.Dispatch<React.SetStateAction<string>>;
};

type EmployeeCreatePayload = Partial<User> & { name: string; costPerHour?: number };

// Keep the order of overlapping saves even if the displayed row is replaced.
function beginEmailSave(emailSaves: UserHandlersDeps['emailSaves'], original: User) {
  let saves = emailSaves.get(original.id);
  if (!saves) {
    saves = { pending: 0, submitted: 0, applied: 0, email: original.email };
    emailSaves.set(original.id, saves);
  }
  saves.pending++;
  return { saves, order: ++saves.submitted };
}

export const makeUserHandlers = (deps: UserHandlersDeps) => {
  const { currentUser, setUsers, setRoles, setWorkUnits, setViewingUserId } = deps;

  const addUser = async (
    name: string,
    username: string,
    password: string | undefined,
    role: string | UserRoleAssignment,
    email: string,
    identity?: SsoUserIdentity,
  ) => {
    try {
      const user = await api.users.create(name, username, password, role, email, identity);
      setUsers((prev) => [...prev, user]);
      return { success: true } as const;
    } catch (err) {
      console.error('Failed to add user:', err);
      return { success: false as const, error: (err as Error).message };
    }
  };

  const updateUser = async (id: string, updates: UserUpdate) => {
    const original =
      updates.email !== undefined && Object.keys(updates).length === 1
        ? deps.users.find((u) => u.id === id)
        : undefined;
    const save = original && beginEmailSave(deps.emailSaves, original);
    try {
      const updated = await api.users.update(id, updates);
      const previousEmail = save?.saves.email;
      if (save) {
        const { saves, order } = save;
        if (order < saves.applied) return true;
        saves.applied = order;
        saves.email = updated.email;
      }
      setUsers((prev) =>
        prev.map((u) => {
          if (u.id !== id) return u;
          if (updates.expectedName !== undefined && u.name !== updates.expectedName) return u;
          if (!original) return updated;
          if (u.email !== original.email && u.email !== previousEmail) return u;
          return { ...u, email: updated.email };
        }),
      );
      return true;
    } catch (err) {
      console.error('Failed to update user:', err);
      toastError(`Failed to update user: ${getErrorMessage(err)}`);
      return false;
    } finally {
      if (save && --save.saves.pending === 0) deps.emailSaves.delete(id);
    }
  };

  const updateUserRoles = async (id: string, roleIds: string[], primaryRoleId: string) => {
    try {
      const updated = await api.users.updateRoles(id, roleIds, primaryRoleId);
      const hasTopManagerRole = roleIds.includes(TOP_MANAGER_ROLE_ID);
      const isAdminOnly = roleIds.length === 1 && roleIds.includes('admin');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                role: updated.primaryRoleId,
                hasTopManagerRole,
                isAdminOnly,
              }
            : u,
        ),
      );
    } catch (err) {
      console.error('Failed to update user roles:', err);
      toastError(`Failed to update user roles: ${getErrorMessage(err)}`);
      throw err;
    }
  };

  const deleteUser = async (id: string) => {
    try {
      await api.users.delete(id);
      // Functional updater: decide against the latest viewingUserId, not the
      // value captured at invocation. If the user navigated to a different
      // profile while the delete was in flight, that newer selection wins.
      setViewingUserId((prev) => (prev === id ? currentUser?.id || '' : prev));
      setUsers((prev) => prev.filter((u) => u.id !== id));
    } catch (err) {
      console.error('Failed to delete user:', err);
      toastError(`Failed to delete user: ${getErrorMessage(err)}`);
    }
  };

  const addEmployee = async (
    data: EmployeeCreatePayload,
    employeeType: 'internal' | 'external',
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const employee = await api.employees.create({ ...data, employeeType });
      setUsers((prev) => [...prev, employee]);
      return { success: true };
    } catch (err) {
      console.error(`Failed to add ${employeeType} employee:`, err);
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to create employee',
      };
    }
  };

  const addInternalEmployee = (data: EmployeeCreatePayload) => addEmployee(data, 'internal');

  const addExternalEmployee = (data: EmployeeCreatePayload) => addEmployee(data, 'external');

  const updateEmployee = async (
    id: string,
    updates: Partial<User>,
    intent?: import('../../services/api/employees').EmployeeIntent,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const updated = intent
        ? await api.employees.update(id, updates, intent)
        : await api.employees.update(id, updates);
      setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
      return { success: true };
    } catch (err) {
      console.error('Failed to update employee:', err);
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to update employee',
      };
    }
  };

  const deleteEmployee = async (id: string): Promise<{ success: boolean; error?: string }> => {
    try {
      await api.employees.delete(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      return { success: true };
    } catch (err) {
      console.error('Failed to delete employee:', err);
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to delete employee',
      };
    }
  };

  const createRole = async (name: string, permissions: string[]) => {
    try {
      const role = await api.roles.create(name, permissions);
      setRoles((prev) => [...prev, role]);
      return role.id;
    } catch (err) {
      console.error('Failed to create role', err);
      throw err;
    }
  };

  const renameRole = async (id: string, name: string) => {
    try {
      const updated = await api.roles.rename(id, name);
      setRoles((prev) => prev.map((role) => (role.id === id ? updated : role)));
    } catch (err) {
      console.error('Failed to rename role', err);
      throw err;
    }
  };

  const updateRolePermissions = async (id: string, permissions: string[]) => {
    try {
      const updated = await api.roles.updatePermissions(id, permissions);
      setRoles((prev) => prev.map((role) => (role.id === id ? updated : role)));
    } catch (err) {
      console.error('Failed to update role permissions', err);
      throw err;
    }
  };

  const deleteRole = async (id: string) => {
    try {
      await api.roles.delete(id);
      setRoles((prev) => prev.filter((role) => role.id !== id));
    } catch (err) {
      console.error('Failed to delete role', err);
      throw err;
    }
  };

  const addWorkUnit = async (data: WorkUnitMutationPayload, key: string) => {
    try {
      const unit = await api.workUnits.create(data, key);
      setWorkUnits((prev) =>
        prev.some((w) => w.id === unit.id)
          ? prev.map((w) => (w.id === unit.id ? unit : w))
          : [...prev, unit],
      );
      return unit.id;
    } catch (err) {
      console.error('Failed to add work unit:', err);
      throw err;
    }
  };

  const updateWorkUnit = async (id: string, updates: WorkUnitMutationPayload, key: string) => {
    try {
      const updated = await api.workUnits.update(id, updates, key);
      setWorkUnits((prev) => prev.map((w) => (w.id === id ? updated : w)));
    } catch (err) {
      console.error('Failed to update work unit:', err);
      throw err;
    }
  };

  const deleteWorkUnit = async (id: string, version: string | undefined, key: string) => {
    try {
      await api.workUnits.delete(id, version, key);
      setWorkUnits((prev) => prev.filter((w) => w.id !== id));
    } catch (err) {
      console.error('Failed to delete work unit:', err);
      throw err;
    }
  };

  const fetchWorkUnits = async ({ signal, removedUserIds }: WorkUnitRefreshOptions = {}) => {
    try {
      const wu = await api.workUnits.list(signal);
      if (signal?.aborted) return;
      setWorkUnits(wu);

      // The directory caches a derived department. After the last membership is
      // removed only the server can distinguish a legacy value from an empty one.
      if (removedUserIds?.length) {
        const removed = new Set(removedUserIds);
        for (const unit of wu) {
          if (!unit.isDisabled) {
            for (const member of unit.members ?? []) removed.delete(member.id);
          }
        }
        if (!removed.size) return wu;
        const directory = await api.users.list();
        const departments = new Map(
          directory
            .filter((user) => removed.has(user.id))
            .map((user) => [user.id, user.department]),
        );
        setUsers((prev) =>
          prev.map((user) =>
            departments.has(user.id) ? { ...user, department: departments.get(user.id) } : user,
          ),
        );
      }
      return wu;
    } catch (err) {
      if (!signal?.aborted) console.error('Failed to refresh work units', err);
    }
  };

  return {
    addUser,
    updateUser,
    updateUserRoles,
    deleteUser,
    addInternalEmployee,
    addExternalEmployee,
    updateEmployee,
    deleteEmployee,
    createRole,
    renameRole,
    updateRolePermissions,
    deleteRole,
    addWorkUnit,
    updateWorkUnit,
    deleteWorkUnit,
    fetchWorkUnits,
  };
};
