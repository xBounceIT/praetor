import {
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Trash2,
  TriangleAlert,
  UserPen,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ApiError } from '@/services/api/client';
import { usersApi } from '../../services/api/users';
import type {
  Client,
  Project,
  ProjectTask,
  PublicSsoProvider,
  Role,
  SsoUserIdentity,
  UserRoleAssignment,
  User,
  UserAuthMethod,
} from '../../types';
import { buildPermission, hasPermission, TOP_MANAGER_ROLE_ID } from '../../utils/permissions';
import { toastError } from '../../utils/toast';
import HeaderAddButton from '../shared/HeaderAddButton';
import Modal from '../shared/Modal';
import SelectControl from '../shared/SelectControl';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge, { type StatusType } from '../shared/StatusBadge';
import { TABLE_ROW_AVATAR_CLASSNAME } from '../shared/tableControlStyles';
import UserTaskAssignmentsDialog from './UserTaskAssignmentsDialog';

const userRowId = (userId: string) => `user-management-row-${userId}`;

const isSsoAuthMethod = (authMethod: UserAuthMethod): authMethod is 'oidc' | 'saml' =>
  authMethod === 'oidc' || authMethod === 'saml';

const isProviderManagedIdentity = (user: Pick<User, 'authMethod'> | null | undefined) =>
  (user?.authMethod || 'local') !== 'local';

const sanitizeUsernamePart = (s: string) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const isValidEmail = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;

  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf('@')) return false;

  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1);
  if (!localPart || !domainPart) return false;
  if (localPart.startsWith('.') || localPart.endsWith('.')) return false;
  if (localPart.includes('..') || domainPart.includes('..')) return false;
  if (!domainPart.includes('.')) return false;

  const domainLabels = domainPart.split('.');
  if (domainLabels.some((label) => !label)) return false;
  if (domainLabels.some((label) => label.startsWith('-') || label.endsWith('-'))) return false;

  return true;
};

const splitFullName = (fullName: string) => {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { firstName: '', surname: '' };
  }

  const [firstName, ...surnameParts] = trimmed.split(/\s+/);
  return { firstName, surname: surnameParts.join(' ') };
};

const buildFullName = (firstName: string, surname: string) =>
  `${firstName.trim()} ${surname.trim()}`.trim();

const sameStringSet = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const as = new Set(a);
  for (const v of b) if (!as.has(v)) return false;
  return true;
};

const getAuthMethodBadgeType = (user: User): StatusType => {
  switch (user.authMethod || 'local') {
    case 'oidc':
      return 'auth_oidc';
    case 'saml':
      return 'auth_saml';
    default:
      return 'auth_local';
  }
};

export interface UserManagementProps {
  users: User[];
  clients: Client[];
  projects: Project[];
  tasks: ProjectTask[];
  onAddUser: (
    name: string,
    username: string,
    password: string | undefined,
    role: string | UserRoleAssignment,
    email: string,
    identity?: SsoUserIdentity,
  ) => Promise<{ success: boolean; error?: string }>;
  onDeleteUser: (id: string) => void;
  onUpdateUser: (id: string, updates: Partial<User>) => void;
  onUpdateUserRoles: (id: string, roleIds: string[], primaryRoleId: string) => Promise<void>;
  currentUserId: string;
  permissions: string[];
  roles: Role[];
  ssoProviders: PublicSsoProvider[];
}

interface AssignmentSelection {
  clientIds: string[];
  projectIds: string[];
  taskIds: string[];
}

const EMPTY_ASSIGNMENTS: AssignmentSelection = {
  clientIds: [],
  projectIds: [],
  taskIds: [],
};

interface UserManagementState {
  // Create-user form
  newFirstName: string;
  newSurname: string;
  newEmail: string;
  newUsername: string;
  newPassword: string;
  // null is local, an empty string means no SSO provider has been selected yet.
  newProviderId: string | null;
  newProviderSubject: string;
  newRoles: UserRoleAssignment;
  formErrors: Record<string, string>;
  showNewPassword: boolean;
  isCreateModalOpen: boolean;
  isCreating: boolean;
  // Task assignments and client/project access
  taskAssignmentsUserId: string | null;
  managingUserId: string | null;
  assignments: AssignmentSelection;
  initialAssignments: AssignmentSelection;
  clientSearch: string;
  projectSearch: string;
  filterClientId: string;
  filterProjectId: string;
  isLoadingAssignments: boolean;
  assignmentLoadFailed: boolean;
  assignmentSaveConflict: boolean;
  isSavingAssignments: boolean;
  // Delete confirmation
  isDeleteConfirmOpen: boolean;
  userToDelete: User | null;
  // Edit-user modal
  editingUser: User | null;
  editFirstName: string;
  editSurname: string;
  editEmail: string;
  editRole: string;
  editAssignedRoleIds: string[];
  editPrimaryRoleId: string;
  initialEditAssignedRoleIds: string[];
  initialEditPrimaryRoleId: string;
  isLoadingEditRoles: boolean;
  editRolesError: string;
  editFormErrors: Record<string, string>;
  editIsDisabled: boolean;
  // Auth-method dialog
}

const singleRole = (id: string): UserRoleAssignment => ({
  primaryRoleId: id,
  roleIds: id ? [id] : [],
});

const getInitialUserManagementState = (defaultRole: string): UserManagementState => ({
  newFirstName: '',
  newSurname: '',
  newEmail: '',
  newUsername: '',
  newPassword: '',
  newProviderId: null,
  newProviderSubject: '',
  newRoles: singleRole(defaultRole),
  formErrors: {},
  showNewPassword: false,
  isCreateModalOpen: false,
  isCreating: false,
  taskAssignmentsUserId: null,
  managingUserId: null,
  assignments: EMPTY_ASSIGNMENTS,
  initialAssignments: EMPTY_ASSIGNMENTS,
  clientSearch: '',
  projectSearch: '',
  filterClientId: 'all',
  filterProjectId: 'all',
  isLoadingAssignments: false,
  assignmentLoadFailed: false,
  assignmentSaveConflict: false,
  isSavingAssignments: false,
  isDeleteConfirmOpen: false,
  userToDelete: null,
  editingUser: null,
  editFirstName: '',
  editSurname: '',
  editEmail: '',
  editRole: '',
  editAssignedRoleIds: [],
  editPrimaryRoleId: '',
  initialEditAssignedRoleIds: [],
  initialEditPrimaryRoleId: '',
  isLoadingEditRoles: false,
  editRolesError: '',
  editFormErrors: {},
  editIsDisabled: false,
});

type UserManagementAction =
  | { type: 'set'; values: Partial<UserManagementState> }
  | { type: 'patchFormErrors'; value: Record<string, string> }
  | { type: 'patchEditFormErrors'; value: Record<string, string> }
  | { type: 'toggleAssignment'; assignments: AssignmentSelection };

const userManagementReducer = (
  state: UserManagementState,
  action: UserManagementAction,
): UserManagementState => {
  switch (action.type) {
    case 'set':
      return { ...state, ...action.values };
    case 'patchFormErrors':
      return { ...state, formErrors: { ...state.formErrors, ...action.value } };
    case 'patchEditFormErrors':
      return { ...state, editFormErrors: { ...state.editFormErrors, ...action.value } };
    case 'toggleAssignment':
      return { ...state, assignments: action.assignments };
    default:
      return state;
  }
};

const useUserManagementController = ({
  users,
  clients,
  projects,
  onAddUser,
  onDeleteUser,
  onUpdateUser,
  onUpdateUserRoles,
  currentUserId,
  permissions,
  roles,
  ssoProviders,
}: UserManagementProps) => {
  const { t } = useTranslation(['hr', 'common']);

  const roleOptions = React.useMemo(
    () =>
      roles.length
        ? roles.map((role) => ({ id: role.id, name: role.name }))
        : [
            { id: 'user', name: t('hr:roles.user') },
            { id: 'manager', name: t('hr:roles.manager') },
            { id: TOP_MANAGER_ROLE_ID, name: t('hr:roles.top_manager') },
            { id: 'admin', name: t('hr:roles.admin') },
          ],
    [roles, t],
  );

  const roleLookup = React.useMemo(() => {
    return new Map(roles.map((role) => [role.id, role]));
  }, [roles]);

  const usernameManuallyEdited = React.useRef(false);
  const defaultRoleId = roleOptions.some(({ id }) => id === 'user') ? 'user' : '';
  const [state, dispatch] = useReducer(
    userManagementReducer,
    defaultRoleId,
    getInitialUserManagementState,
  );
  const {
    newFirstName,
    newSurname,
    newEmail,
    newUsername,
    newPassword,
    newProviderId,
    newProviderSubject,
    newRoles,
    managingUserId,
    assignments,
    clientSearch,
    projectSearch,
    filterClientId,
    filterProjectId,
    userToDelete,
    editingUser,
    editFirstName,
    editSurname,
    editEmail,
    editRole,
    editAssignedRoleIds,
    editPrimaryRoleId,
    initialEditAssignedRoleIds,
    initialEditPrimaryRoleId,
    editIsDisabled,
  } = state;

  const canCreateUsers = hasPermission(
    permissions,
    buildPermission('administration.user_management', 'create'),
  );
  const canUpdateUsers = hasPermission(
    permissions,
    buildPermission('administration.user_management', 'update'),
  );
  const canAssignRoles =
    canUpdateUsers && hasPermission(permissions, 'administration.user_management.assign');
  const canAssignOnCreate =
    canAssignRoles && hasPermission(permissions, 'administration.user_management_all.view');
  const canCreateAssignedRoles = canAssignOnCreate && roles.length > 0;
  const createRoleOptions = canAssignOnCreate
    ? roleOptions
    : roleOptions.filter(({ id }) => id === 'user');
  const canDeleteUsers = hasPermission(
    permissions,
    buildPermission('administration.user_management', 'delete'),
  );
  const canManageAssignments = canUpdateUsers;
  const canEditAssignments =
    canManageAssignments && hasPermission(permissions, 'hr.employee_assignments.update');
  const accessRequest = useRef(0);
  const editRequest = useRef(0);
  const createRequest = useRef(0);

  const availableProviders =
    hasPermission(permissions, 'administration.user_management.sso') &&
    hasPermission(permissions, 'administration.authentication.update')
      ? ssoProviders
      : [];
  const provider = availableProviders.find(({ id }) => id === newProviderId);
  const isSso = newProviderId !== null;
  const changeProvider = (id: string | null) => {
    dispatch({
      type: 'set',
      values: {
        newProviderId: id,
        newPassword: '',
        showNewPassword: false,
        newProviderSubject: '',
        formErrors: {},
      },
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.isCreating) return;
    dispatch({ type: 'set', values: { formErrors: {} } });

    const newErrors: Record<string, string> = {};
    if (!newFirstName?.trim()) newErrors.firstName = t('common:validation.nameRequired');
    if (!newSurname?.trim()) newErrors.surname = t('common:validation.surnameRequired');
    if (!isValidEmail(newEmail.trim())) {
      newErrors.email = t('common:validation.invalidEmail');
    }
    if (!newRoles.roleIds.length) {
      newErrors.general = t('hr:workforce.assignedRolesRequired');
    } else if (!newRoles.roleIds.includes(newRoles.primaryRoleId)) {
      newErrors.general = t('hr:workforce.primaryRoleMustBeAssigned');
    } else if (
      (!canCreateAssignedRoles && newRoles.roleIds.length > 1) ||
      newRoles.roleIds.some((id) => !createRoleOptions.some((role) => role.id === id))
    ) {
      newErrors.general = t('hr:workforce.authMethod.roleRequired');
    }
    if (!newUsername?.trim()) newErrors.username = t('common:validation.usernameRequired');
    if (isSso && !provider) {
      newErrors.general = t('hr:workforce.authMethod.providerRequired');
    } else if (provider && !provider.bindOnFirstLogin && !newProviderSubject.trim()) {
      newErrors.general = t('hr:workforce.authMethod.subjectRequired');
    } else if (
      provider?.bindOnFirstLogin &&
      newUsername.trim() &&
      newUsername.trim().toLowerCase() === newEmail.trim().toLowerCase()
    ) {
      newErrors.username = t('hr:workforce.authMethod.distinctUsername');
    }
    if (!isSso && (!newPassword.trim() || newPassword.length > 128)) {
      newErrors.password = t('common:validation.passwordLength');
    }

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'set', values: { formErrors: newErrors } });
      return;
    }

    const fullName = buildFullName(newFirstName, newSurname);
    const request = ++createRequest.current;
    dispatch({ type: 'set', values: { isCreating: true } });
    const result = await onAddUser(
      fullName,
      newUsername.trim(),
      isSso ? undefined : newPassword,
      canCreateAssignedRoles ? newRoles : newRoles.primaryRoleId,
      newEmail.trim(),
      provider
        ? {
            authProviderId: provider.id,
            ...(!provider.bindOnFirstLogin && { authSubject: newProviderSubject }),
          }
        : undefined,
    );
    if (createRequest.current !== request) return;
    dispatch({ type: 'set', values: { isCreating: false } });
    if (!result.success) {
      if (result.error?.includes('Username already exists')) {
        dispatch({
          type: 'set',
          values: {
            formErrors: { username: t('common:validation.usernameAlreadyExists') || result.error },
          },
        });
      } else if (result.error?.includes('sign-in email already exists')) {
        dispatch({
          type: 'set',
          values: { formErrors: { email: t('hr:workforce.authMethod.duplicateEmail') } },
        });
      } else if (result.error?.toLowerCase().includes('email')) {
        dispatch({
          type: 'set',
          values: { formErrors: { email: t('common:validation.invalidEmail') || result.error } },
        });
      } else {
        dispatch({
          type: 'set',
          values: { formErrors: { general: result.error || t('common:messages.errorOccurred') } },
        });
      }
      return;
    }

    closeCreateModal();
  };

  const closeCreateModal = () => {
    createRequest.current++;
    usernameManuallyEdited.current = false;
    dispatch({
      type: 'set',
      values: {
        isCreateModalOpen: false,
        isCreating: false,
        newFirstName: '',
        newSurname: '',
        newEmail: '',
        newUsername: '',
        newPassword: '',
        newProviderId: null,
        newProviderSubject: '',
        showNewPassword: false,
        newRoles: singleRole(defaultRoleId),
        formErrors: {},
      },
    });
  };

  if (filterClientId !== 'all' && filterProjectId !== 'all') {
    const selectedProject = projects.find((project) => project.id === filterProjectId);
    if (!selectedProject || selectedProject.clientId !== filterClientId) {
      dispatch({ type: 'set', values: { filterProjectId: 'all' } });
    }
  }

  const openAssignments = async (userId: string) => {
    if (!canManageAssignments) return;
    const request = ++accessRequest.current;
    dispatch({
      type: 'set',
      values: {
        managingUserId: userId,
        isLoadingAssignments: true,
        assignmentLoadFailed: false,
        assignmentSaveConflict: false,
      },
    });
    try {
      const data = await usersApi.getAssignments(userId);
      if (request === accessRequest.current) {
        dispatch({
          type: 'set',
          values: { assignments: data, initialAssignments: data, isLoadingAssignments: false },
        });
      }
    } catch (err) {
      if (request === accessRequest.current) {
        console.error('Failed to load assignments', err);
        dispatch({
          type: 'set',
          values: { isLoadingAssignments: false, assignmentLoadFailed: true },
        });
      }
    }
  };

  const closeAssignments = () => {
    accessRequest.current++;
    dispatch({
      type: 'set',
      values: {
        managingUserId: null,
        assignments: EMPTY_ASSIGNMENTS,
        initialAssignments: EMPTY_ASSIGNMENTS,
        clientSearch: '',
        projectSearch: '',
        filterClientId: 'all',
        filterProjectId: 'all',
      },
    });
  };

  const saveAssignments = async () => {
    if (
      !managingUserId ||
      !canEditAssignments ||
      state.isSavingAssignments ||
      state.assignmentSaveConflict
    )
      return;
    const { initialAssignments } = state;
    const clientIds = sameStringSet(assignments.clientIds, initialAssignments.clientIds)
      ? undefined
      : assignments.clientIds;
    const projectIds = sameStringSet(assignments.projectIds, initialAssignments.projectIds)
      ? undefined
      : assignments.projectIds;
    if (!clientIds && !projectIds) return;

    dispatch({ type: 'set', values: { isSavingAssignments: true } });
    try {
      await usersApi.updateAssignments(managingUserId, clientIds, projectIds, undefined, {
        clientIds: clientIds ? initialAssignments.clientIds : undefined,
        projectIds: projectIds ? initialAssignments.projectIds : undefined,
      });
      closeAssignments();
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'stale_assignments') {
        dispatch({ type: 'set', values: { assignmentSaveConflict: true } });
      } else {
        console.error('Failed to save assignments', err);
        toastError(t('hr:competenceCenters.failedToSaveAssignments'));
      }
    } finally {
      dispatch({ type: 'set', values: { isSavingAssignments: false } });
    }
  };

  const toggleAssignment = (type: 'client' | 'project', id: string) => {
    if (!canEditAssignments || state.isSavingAssignments) return;
    const key = type === 'client' ? 'clientIds' : 'projectIds';
    const list = assignments[key];
    const next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
    dispatch({
      type: 'toggleAssignment',
      assignments: { ...assignments, [key]: next },
    });
  };

  const confirmDelete = (user: User) => {
    dispatch({ type: 'set', values: { userToDelete: user, isDeleteConfirmOpen: true } });
  };

  const cancelDelete = () => {
    dispatch({ type: 'set', values: { isDeleteConfirmOpen: false, userToDelete: null } });
  };

  const handleDelete = () => {
    if (userToDelete) {
      onDeleteUser(userToDelete.id);
      dispatch({ type: 'set', values: { isDeleteConfirmOpen: false, userToDelete: null } });
    }
  };

  const handleEdit = (user: User) => {
    const { firstName, surname } = splitFullName(user.name);
    const request = ++editRequest.current;
    const loadRoles = canAssignRoles && user.id !== currentUserId && roles.length > 0;
    const fallback = [user.role];
    dispatch({
      type: 'set',
      values: {
        editingUser: user,
        editFirstName: firstName,
        editSurname: surname,
        editEmail: user.email || '',
        editRole: user.role,
        editIsDisabled: !!user.isDisabled,
        editFormErrors: {},
        editRolesError: '',
        editAssignedRoleIds: fallback,
        editPrimaryRoleId: user.role,
        initialEditAssignedRoleIds: fallback,
        initialEditPrimaryRoleId: user.role,
        isLoadingEditRoles: loadRoles,
      },
    });
    if (!loadRoles) return;
    usersApi
      .getRoles(user.id)
      .then(({ roleIds, primaryRoleId }) => {
        if (editRequest.current !== request) return;
        const safeRoleIds = roleIds?.length ? roleIds : [user.role];
        const safePrimary = primaryRoleId || user.role;
        dispatch({
          type: 'set',
          values: {
            editAssignedRoleIds: safeRoleIds,
            editPrimaryRoleId: safePrimary,
            initialEditAssignedRoleIds: safeRoleIds,
            initialEditPrimaryRoleId: safePrimary,
          },
        });
      })
      .catch((err) => {
        if (editRequest.current !== request) return;
        console.error('Failed to load user roles:', err);
        dispatch({
          type: 'set',
          values: {
            editRolesError: (err as Error).message || 'Failed to load roles',
          },
        });
      })
      .finally(() => {
        if (editRequest.current === request)
          dispatch({ type: 'set', values: { isLoadingEditRoles: false } });
      });
  };

  const closeEditModal = () => {
    editRequest.current++;
    dispatch({
      type: 'set',
      values: { editingUser: null, editRolesError: '', editFormErrors: {} },
    });
  };

  const saveEdit = async () => {
    if (editingUser && !state.isLoadingEditRoles) {
      const request = editRequest.current;
      const identityReadOnly = isProviderManagedIdentity(editingUser);
      const newErrors: Record<string, string> = {};
      const originalHasSurname = !!splitFullName(editingUser.name).surname.trim();
      if (!identityReadOnly) {
        if (!editFirstName.trim()) newErrors.firstName = t('common:validation.nameRequired');
        if (originalHasSurname && !editSurname.trim()) {
          newErrors.surname = t('common:validation.surnameRequired');
        }
        if (editEmail.trim() && !isValidEmail(editEmail)) {
          newErrors.email = t('common:validation.invalidEmail');
        }
      }

      if (Object.keys(newErrors).length > 0) {
        dispatch({ type: 'set', values: { editFormErrors: newErrors } });
        return;
      }

      const updates: Partial<User> = {};

      if (!identityReadOnly) {
        const name = buildFullName(editFirstName, editSurname);
        const email = editEmail.trim();
        if (name !== editingUser.name) {
          updates.name = name;
        }
        if (email !== (editingUser.email || '')) {
          updates.email = email;
        }
      }

      if (editIsDisabled !== !!editingUser.isDisabled) {
        updates.isDisabled = editIsDisabled;
      }

      const isEditingSelf = editingUser.id === currentUserId;
      const canEditAssignedRoles = canAssignRoles && !isEditingSelf && roles.length > 0;
      const hasRoleAssignmentChanges =
        canEditAssignedRoles &&
        (!sameStringSet(editAssignedRoleIds, initialEditAssignedRoleIds) ||
          editPrimaryRoleId !== initialEditPrimaryRoleId);

      if (!canEditAssignedRoles) {
        // Legacy single-role edit (kept for fallback / non-admin environments)
        if (
          canAssignRoles &&
          editingUser?.id !== currentUserId &&
          editRole &&
          editRole !== editingUser?.role
        ) {
          updates.role = editRole;
        }
      } else if (hasRoleAssignmentChanges) {
        if (!editAssignedRoleIds.includes(editPrimaryRoleId)) {
          dispatch({
            type: 'set',
            values: { editRolesError: t('hr:workforce.primaryRoleMustBeAssigned') },
          });
          return;
        }
        if (editAssignedRoleIds.length < 1) {
          dispatch({
            type: 'set',
            values: { editRolesError: t('hr:workforce.assignedRolesRequired') },
          });
          return;
        }
        dispatch({ type: 'set', values: { isLoadingEditRoles: true } });
        try {
          await onUpdateUserRoles(editingUser.id, editAssignedRoleIds, editPrimaryRoleId);
        } catch {
          // onUpdateUserRoles already surfaced an error
          return;
        } finally {
          if (editRequest.current === request)
            dispatch({ type: 'set', values: { isLoadingEditRoles: false } });
        }
      }

      if (Object.keys(updates).length > 0) {
        onUpdateUser(editingUser.id, updates);
      }
      if (editRequest.current === request) closeEditModal();
    }
  };

  const managingUser = users.find((u) => u.id === managingUserId);
  const isEditingSelf = editingUser?.id === currentUserId;
  const canEditRole = canAssignRoles && !isEditingSelf;
  const canEditAssignedRoles = canAssignRoles && !isEditingSelf && roles.length > 0;
  const editIdentityReadOnly = isProviderManagedIdentity(editingUser);
  const hasEditChanges = hasUserEdits(state, {
    editIdentityReadOnly,
    canEditAssignedRoles,
    canEditRole,
  });

  const filteredProjectsForFilter =
    filterClientId === 'all'
      ? projects
      : projects.filter((project) => project.clientId === filterClientId);

  const clientFilterOptions = [
    { id: 'all', name: t('hr:workforce.allClients') },
    ...clients.map((client) => ({ id: client.id, name: client.name })),
  ];

  const projectFilterOptions = [
    { id: 'all', name: t('hr:workforce.allProjects') },
    ...filteredProjectsForFilter.map((project) => ({ id: project.id, name: project.name })),
  ];

  const searchClient = clientSearch.toLowerCase();
  const searchProject = projectSearch.toLowerCase();
  const visibleProjects = projects.filter((project) => {
    const client = clients.find((item) => item.id === project.clientId);
    return (
      (filterProjectId === 'all' || project.id === filterProjectId) &&
      (filterClientId === 'all' || project.clientId === filterClientId) &&
      project.name.toLowerCase().includes(searchProject) &&
      client?.name.toLowerCase().includes(searchClient)
    );
  });
  const visibleClients = clients.filter(
    (client) =>
      (filterClientId === 'all' || client.id === filterClientId) &&
      client.name.toLowerCase().includes(searchClient) &&
      ((!searchProject && filterProjectId === 'all') ||
        visibleProjects.some((project) => project.clientId === client.id)),
  );

  const sortedUsers = React.useMemo(
    () =>
      users.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [users],
  );

  const emptyEmailLabel = t('common:common.none');
  const noUsersFoundLabel = t('hr:workforce.noUsers');
  const getAuthMethodLabel = (user: User) => {
    const method = user.authMethod || 'local';
    if (isSsoAuthMethod(method)) {
      const protocol = method.toUpperCase();
      return `${protocol}: ${user.authProviderName || t('hr:workforce.authMethod.providerMissing')}`;
    }
    return t(`hr:workforce.authMethod.${method}`);
  };
  const getUserStatusLabel = (user: User) =>
    user.isDisabled ? t('common:common.disabled') : t('common:common.active');
  const getRolePresentation = (user: User) => {
    const role = roleLookup.get(user.role);
    const isAdminRole = role?.isAdmin || user.role === 'admin';
    const isTopManagerRole = role?.id === TOP_MANAGER_ROLE_ID || user.role === TOP_MANAGER_ROLE_ID;
    const isManagerRole = role?.isSystem && !isAdminRole && role?.id === 'manager';

    return {
      roleBadgeType: (isAdminRole
        ? 'role_admin'
        : isTopManagerRole
          ? 'role_top_manager'
          : isManagerRole
            ? 'role_manager'
            : role?.isSystem
              ? 'role_user'
              : 'role_custom') as StatusType,
      roleName: role?.name || user.role,
    };
  };

  const userColumns: Column<User>[] = [
    {
      header: t('hr:workforce.user'),
      accessorKey: 'name',
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className={`${TABLE_ROW_AVATAR_CLASSNAME} bg-zinc-100 text-praetor`}>
            {row.avatarInitials}
          </div>
          <span className="font-bold text-zinc-800">{row.name}</span>
          {row.id === currentUserId && (
            <span className="text-[10px] bg-praetor px-2 py-0.5 rounded text-white font-bold uppercase">
              {t('hr:workforce.you')}
            </span>
          )}
        </div>
      ),
    },
    {
      header: t('hr:workforce.username'),
      accessorKey: 'username',
      cell: ({ row }) => <span className="text-sm text-zinc-600 font-mono">{row.username}</span>,
    },
    {
      header: t('common:labels.email'),
      accessorFn: (user) => user.email || emptyEmailLabel,
      cell: ({ row }) =>
        row.email ? (
          <span className="text-sm font-medium text-zinc-600 break-all">{row.email}</span>
        ) : (
          <span className="text-sm font-medium text-zinc-400">{emptyEmailLabel}</span>
        ),
    },
    {
      header: t('hr:workforce.role'),
      accessorFn: (user) => getRolePresentation(user).roleName,
      cell: ({ row }) => {
        const { roleBadgeType, roleName } = getRolePresentation(row);
        return <StatusBadge type={roleBadgeType} label={roleName} />;
      },
    },
    {
      header: t('hr:workforce.authMethod.column'),
      accessorFn: (user) => getAuthMethodLabel(user),
      cell: ({ row }) => (
        <StatusBadge type={getAuthMethodBadgeType(row)} label={getAuthMethodLabel(row)} />
      ),
    },
    {
      header: t('common:labels.status'),
      accessorFn: (user) => getUserStatusLabel(user),
      cell: ({ row }) => (
        <StatusBadge
          type={row.isDisabled ? 'disabled' : 'active'}
          label={getUserStatusLabel(row)}
        />
      ),
    },
    {
      header: t('hr:workforce.actions'),
      id: 'actions',
      align: 'right',
      sticky: 'right',
      disableSorting: true,
      disableFiltering: true,
      cell: ({ row }) => {
        const hasManagedTopManagerAssignments =
          row.hasTopManagerRole || row.role === TOP_MANAGER_ROLE_ID;

        return (
          <div className="flex items-center justify-end gap-2">
            {canManageAssignments && !hasManagedTopManagerAssignments && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('hr:workforce.manageAssignments')}
                  onClick={() =>
                    dispatch({ type: 'set', values: { taskAssignmentsUserId: row.id } })
                  }
                >
                  <Link2 aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('hr:workforce.manageClientProjectAccess')}
                  onClick={() => openAssignments(row.id)}
                >
                  <KeyRound aria-hidden="true" />
                </Button>
              </>
            )}
            {canUpdateUsers && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <button
                        type="button"
                        aria-label={t('hr:workforce.editUser')}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEdit(row);
                        }}
                        className="text-zinc-400 hover:text-praetor transition-colors p-2"
                      >
                        <i className="fa-solid fa-user-pen"></i>
                      </button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{t('hr:workforce.editUser')}</TooltipContent>
                </Tooltip>
                {row.isDisabled ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <button
                          type="button"
                          aria-label={t('hr:workforce.reEnableUser')}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateUser(row.id, { isDisabled: false });
                          }}
                          className="text-zinc-400 hover:text-praetor transition-colors p-2 rounded-lg"
                        >
                          <i className="fa-solid fa-rotate-left"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{t('hr:workforce.reEnableUser')}</TooltipContent>
                  </Tooltip>
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <button
                          type="button"
                          aria-label={t('hr:workforce.disableUser')}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateUser(row.id, { isDisabled: true });
                          }}
                          disabled={row.id === currentUserId}
                          className="text-amber-700 hover:text-amber-600 hover:bg-amber-50 disabled:opacity-0 transition-colors p-2 rounded-lg"
                        >
                          <i className="fa-solid fa-ban"></i>
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{t('hr:workforce.disableUser')}</TooltipContent>
                  </Tooltip>
                )}
              </>
            )}
            {canDeleteUsers && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <button
                      type="button"
                      aria-label={t('hr:workforce.deleteUser')}
                      onClick={(e) => {
                        e.stopPropagation();
                        confirmDelete(row);
                      }}
                      disabled={row.id === currentUserId}
                      className="text-zinc-400 hover:text-red-500 disabled:opacity-0 transition-colors p-2"
                    >
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{t('hr:workforce.deleteUser')}</TooltipContent>
              </Tooltip>
            )}
          </div>
        );
      },
    },
  ];

  return {
    canCreateUsers,
    canAssignRoles,
    canCreateAssignedRoles,
    createRoleOptions,
    canEditAssignedRoles,
    canEditAssignments,
    canManageAssignments,
    canUpdateUsers,
    cancelDelete,
    clientFilterOptions,
    clients,
    closeAssignments,
    closeCreateModal,
    closeEditModal,
    currentUserId,
    dispatch,
    editIdentityReadOnly,
    getAuthMethodLabel,
    handleDelete,
    handleEdit,
    handleSubmit,
    hasEditChanges,
    isEditingSelf,
    managingUser,
    noUsersFoundLabel,
    openAssignments,
    projectFilterOptions,
    projects,
    roleOptions,
    ssoProviders: availableProviders,
    isSso,
    provider,
    changeProvider,
    roles,
    saveAssignments,
    saveEdit,
    sortedUsers,
    state,
    t,
    toggleAssignment,
    userColumns,
    usernameManuallyEdited,
    visibleClients,
    visibleProjects,
  };
};

type UserManagementController = ReturnType<typeof useUserManagementController>;

const UserManagement: React.FC<UserManagementProps> = (props) => {
  const controller = useUserManagementController(props);
  const { canManageAssignments, dispatch, state, t } = controller;
  const usersHeading = useRef<HTMLSpanElement>(null);
  const taskAssignmentsUser = canManageAssignments
    ? props.users.find(
        (user) =>
          user.id === state.taskAssignmentsUserId &&
          !user.hasTopManagerRole &&
          user.role !== TOP_MANAGER_ROLE_ID,
      )
    : undefined;

  return (
    <div className="space-y-6">
      <UserDeleteDialog controller={controller} />
      <UserEditModal controller={controller} />
      <UserCreateDialog controller={controller} />
      <PageHeader
        title={
          <span ref={usersHeading} tabIndex={-1}>
            {t('hr:workforce.title')}
          </span>
        }
        primaryAction={controller.canCreateUsers && <UserCreateButton controller={controller} />}
      />
      <UserAssignmentsModal controller={controller} />
      <UserManagementTable controller={controller} />
      {taskAssignmentsUser && (
        <UserTaskAssignmentsDialog
          key={taskAssignmentsUser.id}
          user={taskAssignmentsUser}
          clients={props.clients}
          projects={props.projects}
          tasks={props.tasks}
          permissions={props.permissions}
          onClose={() => dispatch({ type: 'set', values: { taskAssignmentsUserId: null } })}
          onRestoreFocus={() => {
            const row = document.getElementById(userRowId(taskAssignmentsUser.id));
            const rowActions = row?.querySelector<HTMLButtonElement>(
              'button[aria-haspopup="menu"]',
            );
            (rowActions ?? usersHeading.current)?.focus();
          }}
        />
      )}
    </div>
  );
};

const UserDeleteDialog: React.FC<{ controller: UserManagementController }> = ({ controller }) => (
  <Dialog
    open={controller.state.isDeleteConfirmOpen}
    onOpenChange={(open) => {
      if (!open) controller.cancelDelete();
    }}
  >
    <DialogContent className="sm:max-w-md" showCloseButton={false}>
      <DialogHeader className="items-center text-center sm:text-center">
        <div className="mb-1 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <TriangleAlert aria-hidden="true" />
        </div>
        <DialogTitle>{controller.t('hr:workforce.deleteUser')}</DialogTitle>
        <DialogDescription className="leading-relaxed">
          {controller.t('hr:workforce.deleteConfirmMessage', {
            name: controller.state.userToDelete?.name,
          })}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter className="sm:justify-center">
        <Button type="button" variant="outline" onClick={controller.cancelDelete}>
          {controller.t('common:buttons.cancel')}
        </Button>
        <Button type="button" variant="destructive" onClick={controller.handleDelete}>
          <Trash2 data-icon="inline-start" aria-hidden="true" />
          {controller.t('hr:workforce.yesDelete')}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const UserCreateDialog: React.FC<{ controller: UserManagementController }> = ({ controller }) => {
  const { state, t, isSso, provider, ssoProviders, changeProvider } = controller;
  if (!controller.canCreateUsers) return null;

  return (
    <Dialog
      open={state.isCreateModalOpen}
      onOpenChange={(open) => {
        if (!open) controller.closeCreateModal();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:gap-3 max-sm:p-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-5" aria-hidden="true" />
            {controller.t('hr:workforce.createNewUser')}
          </DialogTitle>
          <DialogDescription aria-live="polite">
            {provider
              ? t(
                  provider.bindOnFirstLogin
                    ? 'hr:workforce.authMethod.firstLogin'
                    : 'hr:workforce.authMethod.manual',
                  { provider: provider.name },
                )
              : t('hr:workforce.createNewUserDescription')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={controller.handleSubmit} className="space-y-2.5 sm:space-y-3" noValidate>
          {ssoProviders.length > 0 && (
            <SelectControl
              id="create-user-method"
              label={t('hr:workforce.authMethod.methodLabel')}
              options={[
                { id: 'local', name: t('hr:workforce.authMethod.local') },
                { id: 'sso', name: t('hr:workforce.authMethod.sso') },
              ]}
              value={isSso ? 'sso' : 'local'}
              onChange={(value) =>
                changeProvider(
                  value === 'local' ? null : ssoProviders.length === 1 ? ssoProviders[0].id : '',
                )
              }
              required
            />
          )}
          {isSso && ssoProviders.length > 1 && (
            <SelectControl
              id="create-user-provider"
              label={t('hr:workforce.authMethod.providerLabel')}
              placeholder={t('hr:workforce.authMethod.providerPlaceholder')}
              options={ssoProviders}
              value={state.newProviderId ?? ''}
              onChange={(value) => changeProvider(String(value))}
              required
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <UserCreateNameField controller={controller} field="firstName" />
            <UserCreateNameField controller={controller} field="surname" />
          </div>
          <UserCreateEmailField controller={controller} />
          <UserCreateUsernameField controller={controller} />
          {provider && !provider.bindOnFirstLogin && (
            <div className="space-y-2">
              <Label htmlFor="create-user-subject">
                {controller.t('hr:workforce.authMethod.subject')}
              </Label>
              <Input
                id="create-user-subject"
                maxLength={255}
                value={state.newProviderSubject}
                onChange={(event) =>
                  controller.dispatch({
                    type: 'set',
                    values: {
                      newProviderSubject: event.target.value,
                      formErrors: { ...state.formErrors, general: '' },
                    },
                  })
                }
                required
              />
            </div>
          )}
          {!isSso && <UserCreatePasswordField controller={controller} />}
          {controller.canCreateAssignedRoles ? (
            <UserAssignedRolesField
              mode="create"
              roles={controller.roles}
              value={state.newRoles}
              onChange={(newRoles) =>
                controller.dispatch({
                  type: 'set',
                  values: { newRoles, formErrors: { ...state.formErrors, general: '' } },
                })
              }
            />
          ) : (
            <SelectControl
              id="create-user-role"
              label={t('hr:workforce.role')}
              required
              options={controller.createRoleOptions}
              value={state.newRoles.primaryRoleId}
              onChange={(value) =>
                controller.dispatch({
                  type: 'set',
                  values: { newRoles: singleRole(String(value)) },
                })
              }
            />
          )}
          {state.formErrors.general && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {state.formErrors.general}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={controller.closeCreateModal}>
              {controller.t('common:buttons.cancel')}
            </Button>
            <Button type="submit" disabled={state.isCreating}>
              {controller.t('common:buttons.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const UserCreateNameField: React.FC<{
  controller: UserManagementController;
  field: 'firstName' | 'surname';
}> = ({ controller, field }) => {
  const isFirstName = field === 'firstName';
  const value = isFirstName ? controller.state.newFirstName : controller.state.newSurname;
  const otherValue = isFirstName ? controller.state.newSurname : controller.state.newFirstName;
  const errorKey = isFirstName ? 'firstName' : 'surname';

  return (
    <div className="space-y-2">
      <Label htmlFor={`create-user-${field}`}>
        {controller.t(isFirstName ? 'hr:workforce.name' : 'hr:workforce.surname')}
        <span className="text-destructive" aria-hidden="true">
          *
        </span>
      </Label>
      <Input
        id={`create-user-${field}`}
        type="text"
        value={value}
        onChange={(event) => {
          const nextValue = event.target.value;
          const values: Partial<UserManagementState> = isFirstName
            ? { newFirstName: nextValue }
            : { newSurname: nextValue };
          if (
            !controller.provider?.bindOnFirstLogin &&
            !controller.usernameManuallyEdited.current
          ) {
            const first = sanitizeUsernamePart(isFirstName ? nextValue : otherValue);
            const surname = sanitizeUsernamePart(isFirstName ? otherValue : nextValue);
            values.newUsername = first && surname ? `${first}.${surname}` : first || surname;
          }
          controller.dispatch({ type: 'set', values });
          if (controller.state.formErrors[errorKey] || controller.state.formErrors.general) {
            controller.dispatch({
              type: 'patchFormErrors',
              value: { [errorKey]: '', general: '' },
            });
          }
        }}
        placeholder={isFirstName ? 'e.g. Alice' : 'e.g. Smith'}
        aria-invalid={Boolean(controller.state.formErrors[errorKey])}
        aria-describedby={
          controller.state.formErrors[errorKey] ? `create-user-${field}-error` : undefined
        }
        required
      />
      {controller.state.formErrors[errorKey] && (
        <p id={`create-user-${field}-error`} role="alert" className="text-xs text-destructive">
          {controller.state.formErrors[errorKey]}
        </p>
      )}
    </div>
  );
};

const UserCreateEmailField: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => (
  <div className="space-y-2">
    <Label htmlFor="create-user-email">
      {controller.t('hr:workforce.authMethod.loginEmail')}
      <span className="text-destructive" aria-hidden="true">
        *
      </span>
    </Label>
    <Input
      id="create-user-email"
      type="email"
      value={controller.state.newEmail}
      onChange={(event) => {
        controller.dispatch({ type: 'set', values: { newEmail: event.target.value } });
        if (controller.state.formErrors.email || controller.state.formErrors.general) {
          controller.dispatch({ type: 'patchFormErrors', value: { email: '', general: '' } });
        }
      }}
      placeholder="e.g. alice.smith@example.com"
      aria-invalid={Boolean(controller.state.formErrors.email)}
      aria-describedby={controller.state.formErrors.email ? 'create-user-email-error' : undefined}
      required
    />
    {controller.state.formErrors.email && (
      <p id="create-user-email-error" role="alert" className="text-xs text-destructive">
        {controller.state.formErrors.email}
      </p>
    )}
  </div>
);

const UserCreateUsernameField: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => (
  <div className="space-y-2">
    <Label htmlFor="create-user-username">
      {controller.t('hr:workforce.username')}
      <span className="text-destructive" aria-hidden="true">
        *
      </span>
    </Label>
    <Input
      id="create-user-username"
      maxLength={100}
      type="text"
      value={controller.state.newUsername}
      onChange={(event) => {
        controller.usernameManuallyEdited.current = true;
        controller.dispatch({ type: 'set', values: { newUsername: event.target.value } });
        if (controller.state.formErrors.username || controller.state.formErrors.general) {
          controller.dispatch({ type: 'patchFormErrors', value: { username: '', general: '' } });
        }
      }}
      placeholder="e.g. alice.smith"
      aria-invalid={Boolean(controller.state.formErrors.username)}
      aria-describedby={
        controller.state.formErrors.username ? 'create-user-username-error' : undefined
      }
      required
    />
    {controller.state.formErrors.username && (
      <p id="create-user-username-error" role="alert" className="text-xs text-destructive">
        {controller.state.formErrors.username}
      </p>
    )}
  </div>
);

const UserCreatePasswordField: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => (
  <div className="space-y-2">
    <Label htmlFor="create-user-password">
      {controller.t('hr:workforce.password')}
      <span className="text-destructive" aria-hidden="true">
        *
      </span>
    </Label>
    <div className="relative">
      <Input
        id="create-user-password"
        type={controller.state.showNewPassword ? 'text' : 'password'}
        value={controller.state.newPassword}
        onChange={(event) => {
          controller.dispatch({ type: 'set', values: { newPassword: event.target.value } });
          if (controller.state.formErrors.password || controller.state.formErrors.general) {
            controller.dispatch({ type: 'patchFormErrors', value: { password: '', general: '' } });
          }
        }}
        placeholder={controller.t('hr:workforce.password')}
        aria-invalid={Boolean(controller.state.formErrors.password)}
        aria-describedby={
          controller.state.formErrors.password ? 'create-user-password-error' : undefined
        }
        autoComplete="new-password"
        required
        className="pr-9"
      />
      <button
        type="button"
        onClick={() =>
          controller.dispatch({
            type: 'set',
            values: { showNewPassword: !controller.state.showNewPassword },
          })
        }
        aria-label={
          controller.state.showNewPassword
            ? controller.t('common:labels.hidePassword')
            : controller.t('common:labels.showPassword')
        }
        aria-pressed={controller.state.showNewPassword}
        className="absolute inset-y-0 right-0 flex items-center justify-center px-2 text-muted-foreground hover:text-foreground rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {controller.state.showNewPassword ? (
          <EyeOff className="size-4" aria-hidden="true" />
        ) : (
          <Eye className="size-4" aria-hidden="true" />
        )}
      </button>
    </div>
    {controller.state.formErrors.password && (
      <p id="create-user-password-error" role="alert" className="text-xs text-destructive">
        {controller.state.formErrors.password}
      </p>
    )}
  </div>
);

const UserCreateButton: React.FC<{ controller: UserManagementController }> = ({ controller }) => (
  <HeaderAddButton
    onClick={() => controller.dispatch({ type: 'set', values: { isCreateModalOpen: true } })}
  >
    {controller.t('hr:workforce.addUser')}
  </HeaderAddButton>
);

const UserManagementTable: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => (
  <StandardTable<User>
    title={controller.t('hr:workforce.title')}
    viewKey="admin.users"
    data={controller.sortedUsers}
    columns={controller.userColumns}
    defaultRowsPerPage={5}
    emptyState={controller.noUsersFoundLabel}
    getRowId={(user) => user.id}
    getRowProps={(user) => ({ id: userRowId(user.id) })}
    rowClassName={(user) =>
      user.isDisabled
        ? 'opacity-60 grayscale hover:opacity-100 hover:grayscale-0 hover:bg-zinc-50'
        : 'hover:bg-zinc-50'
    }
    onRowClick={controller.canUpdateUsers ? controller.handleEdit : undefined}
  />
);

const UserEditModal: React.FC<{ controller: UserManagementController }> = ({ controller }) => {
  const { state } = controller;

  return (
    <Dialog
      open={Boolean(state.editingUser)}
      onOpenChange={(open) => {
        if (!open) controller.closeEditModal();
      }}
    >
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-muted text-primary">
              <UserPen className="size-5" aria-hidden="true" />
            </span>
            {controller.t('hr:workforce.editUser')}
          </DialogTitle>
          <DialogDescription className={controller.editIdentityReadOnly ? undefined : 'sr-only'}>
            {controller.editIdentityReadOnly && state.editingUser
              ? controller.t('hr:workforce.identityManagedByProvider', {
                  provider: controller.getAuthMethodLabel(state.editingUser),
                })
              : controller.t('hr:workforce.userDetails')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <UserEditTextField controller={controller} field="firstName" />
            <UserEditTextField controller={controller} field="surname" />
          </div>
          <UserEditTextField controller={controller} field="email" />
          {controller.canAssignRoles && <UserEditRolesField controller={controller} />}
          {state.editingUser?.id !== controller.currentUserId && (
            <Field className="flex-row items-center justify-between gap-4 rounded-md border border-border bg-muted/40 p-3">
              <FieldLabel htmlFor="edit-user-disabled" className="text-sm font-semibold">
                {controller.t('hr:workforce.disabled')}
              </FieldLabel>
              <Switch
                id="edit-user-disabled"
                checked={state.editIsDisabled}
                onCheckedChange={(checked) =>
                  controller.dispatch({ type: 'set', values: { editIsDisabled: checked } })
                }
              />
            </Field>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {controller.t('common:buttons.cancel')}
            </Button>
          </DialogClose>
          <Button
            type="button"
            onClick={controller.saveEdit}
            disabled={!controller.hasEditChanges || state.isLoadingEditRoles}
          >
            {controller.t('hr:workforce.saveChanges')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const UserEditTextField: React.FC<{
  controller: UserManagementController;
  field: 'email' | 'firstName' | 'surname';
}> = ({ controller, field }) => {
  const { state } = controller;
  const { editEmail, editFirstName, editFormErrors, editSurname } = state;
  const fieldConfig = {
    email: {
      id: 'edit-user-email',
      label: controller.t('common:labels.email'),
      placeholder: 'e.g. alice.smith@example.com',
      type: 'email',
      value: editEmail,
    },
    firstName: {
      id: 'edit-user-first-name',
      label: controller.t('hr:workforce.name'),
      required: !controller.editIdentityReadOnly,
      type: 'text',
      value: editFirstName,
    },
    surname: {
      id: 'edit-user-surname',
      label: controller.t('hr:workforce.surname'),
      type: 'text',
      value: editSurname,
    },
  }[field];
  const error = editFormErrors[field];

  const setValue = (value: string) => {
    const values =
      field === 'email'
        ? { editEmail: value }
        : field === 'firstName'
          ? { editFirstName: value }
          : { editSurname: value };

    controller.dispatch({ type: 'set', values });
    if (error) {
      controller.dispatch({
        type: 'patchEditFormErrors',
        value: { [field]: '' },
      });
    }
  };

  return (
    <Field
      data-disabled={controller.editIdentityReadOnly || undefined}
      data-invalid={Boolean(error) || undefined}
    >
      <FieldLabel
        htmlFor={fieldConfig.id}
        required={fieldConfig.required}
        className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {fieldConfig.label}
      </FieldLabel>
      <Input
        id={fieldConfig.id}
        type={fieldConfig.type}
        value={fieldConfig.value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={fieldConfig.placeholder}
        aria-label={fieldConfig.label}
        readOnly={controller.editIdentityReadOnly}
        disabled={controller.editIdentityReadOnly}
        aria-invalid={Boolean(error)}
      />
      <FieldError className="text-xs">{error}</FieldError>
    </Field>
  );
};

type UserRoleSelectOption = {
  id: string;
  name: string;
};

const UserRoleSelectField: React.FC<{
  disabled?: boolean;
  id: string;
  label: string;
  onChange: (value: string) => void;
  options: UserRoleSelectOption[];
  placeholder?: string;
  value: string;
}> = ({ disabled = false, id, label, onChange, options, placeholder, value }) => (
  <Field data-disabled={disabled || undefined}>
    <FieldLabel
      htmlFor={id}
      className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
    >
      {label}
    </FieldLabel>
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder || label} />
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  </Field>
);

const UserEditRolesField: React.FC<{ controller: UserManagementController }> = ({ controller }) =>
  controller.canEditAssignedRoles ? (
    <div className="space-y-3">
      <UserAssignedRolesField
        mode="edit"
        roles={controller.roles}
        value={{
          roleIds: controller.state.editAssignedRoleIds,
          primaryRoleId: controller.state.editPrimaryRoleId,
        }}
        onChange={({ roleIds, primaryRoleId }) =>
          controller.dispatch({
            type: 'set',
            values: { editAssignedRoleIds: roleIds, editPrimaryRoleId: primaryRoleId },
          })
        }
        disabled={controller.state.isLoadingEditRoles || Boolean(controller.state.editRolesError)}
      />
      {controller.state.isLoadingEditRoles && (
        <p className="text-xs font-medium text-muted-foreground">
          {controller.t('hr:workforce.loadingRoles')}
        </p>
      )}
      {controller.state.editRolesError && (
        <p className="text-xs font-medium text-destructive">{controller.state.editRolesError}</p>
      )}
    </div>
  ) : (
    <div className="space-y-2">
      <UserRoleSelectField
        id="edit-user-role"
        label={controller.t('hr:workforce.role')}
        options={controller.roleOptions}
        value={controller.state.editRole}
        onChange={(value) => controller.dispatch({ type: 'set', values: { editRole: value } })}
        disabled={controller.isEditingSelf}
      />
      {controller.isEditingSelf && (
        <p className="text-xs text-muted-foreground">
          {controller.t('hr:workforce.cannotChangeOwnRole')}
        </p>
      )}
    </div>
  );

const UserAssignedRolesField: React.FC<{
  mode: 'create' | 'edit';
  roles: Role[];
  value: UserRoleAssignment;
  onChange: (value: UserRoleAssignment) => void;
  disabled?: boolean;
}> = ({ mode, roles, value: { roleIds, primaryRoleId }, onChange, disabled = false }) => {
  const { t } = useTranslation('hr');
  const sorted = roles.slice().sort((a, b) => a.name.localeCompare(b.name));
  const assigned = new Set(roleIds);

  return (
    <div className="space-y-3">
      <FieldSet className="gap-2">
        <FieldLegend
          variant="label"
          className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {t('hr:workforce.assignedRoles')}
        </FieldLegend>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border bg-muted/30 p-1">
          {sorted.map((role) => {
            const checked = assigned.has(role.id);
            const isPrimary = role.id === primaryRoleId;
            const optionId = `${mode}-user-role-option-${role.id}`;
            return (
              <div
                key={role.id}
                className={`flex items-center justify-between gap-3 rounded-md px-3 py-1.5 transition-colors ${
                  checked ? 'bg-background shadow-sm' : 'hover:bg-accent'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Checkbox
                    id={optionId}
                    checked={checked}
                    disabled={disabled || (isPrimary && checked)}
                    onCheckedChange={() => {
                      if (isPrimary && checked) return;
                      const next = checked
                        ? roleIds.filter((id) => id !== role.id)
                        : [...roleIds, role.id];
                      onChange({ roleIds: next, primaryRoleId: primaryRoleId || role.id });
                    }}
                  />
                  <FieldLabel
                    htmlFor={optionId}
                    className="min-w-0 cursor-pointer text-sm font-medium"
                  >
                    <span className="truncate">{role.name}</span>
                  </FieldLabel>
                </div>
                {isPrimary && (
                  <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('hr:workforce.primary')}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <FieldDescription className="text-xs">{t('hr:workforce.primaryRoleHelp')}</FieldDescription>
      </FieldSet>
      <UserRoleSelectField
        id={`${mode}-user-primary-role`}
        label={t('hr:workforce.primaryRole')}
        options={sorted.filter(({ id }) => assigned.has(id))}
        value={primaryRoleId}
        onChange={(id) => onChange({ roleIds, primaryRoleId: id })}
        disabled={disabled || !roleIds.length}
      />
    </div>
  );
};

const UserAssignmentsModal: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => (
  <Modal
    isOpen={Boolean(controller.state.managingUserId)}
    onClose={controller.state.isSavingAssignments ? () => {} : controller.closeAssignments}
    ariaLabel={controller.t('hr:workforce.manageAccess', { name: controller.managingUser?.name })}
    zIndex={50}
    backdropClass="bg-zinc-900/50 backdrop-blur-sm"
  >
    <div className="bg-card rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 animation-duration-200">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/50">
        <h3 className="font-semibold text-lg text-foreground">
          {controller.t('hr:workforce.manageAccess', { name: controller.managingUser?.name })}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={controller.closeAssignments}
          disabled={controller.state.isSavingAssignments}
          aria-label={controller.t('common:buttons.close')}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="p-6 overflow-y-auto flex-1">
        {controller.state.isLoadingAssignments ? (
          <div className="flex items-center justify-center py-12">
            <i className="fa-solid fa-circle-notch fa-spin text-3xl text-praetor"></i>
          </div>
        ) : controller.state.assignmentLoadFailed ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {controller.t('hr:workforce.failedToLoadAssignments')}
            </p>
            <Button
              variant="outline"
              onClick={() =>
                controller.managingUser && controller.openAssignments(controller.managingUser.id)
              }
            >
              {controller.t('common:buttons.retry')}
            </Button>
          </div>
        ) : (
          <UserAssignmentsBody controller={controller} />
        )}
        {controller.state.assignmentSaveConflict && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {controller.t('hr:workforce.staleAssignments')}
          </p>
        )}
      </div>
      <div className="p-6 border-t border-border bg-muted/50 flex justify-end gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={controller.closeAssignments}
          disabled={controller.state.isSavingAssignments}
        >
          {controller.t('common:buttons.cancel')}
        </Button>
        {controller.state.assignmentSaveConflict ? (
          <Button
            onClick={() =>
              controller.managingUser && controller.openAssignments(controller.managingUser.id)
            }
          >
            {controller.t('hr:workforce.reloadAssignments')}
          </Button>
        ) : (
          controller.canEditAssignments && (
            <Button
              onClick={controller.saveAssignments}
              disabled={
                controller.state.isLoadingAssignments ||
                controller.state.assignmentLoadFailed ||
                controller.state.isSavingAssignments ||
                (sameStringSet(
                  controller.state.assignments.clientIds,
                  controller.state.initialAssignments.clientIds,
                ) &&
                  sameStringSet(
                    controller.state.assignments.projectIds,
                    controller.state.initialAssignments.projectIds,
                  ))
              }
            >
              {controller.state.isSavingAssignments
                ? controller.t('common:states.saving')
                : controller.t('hr:workforce.saveAssignments')}
            </Button>
          )
        )}
      </div>
    </div>
  </Modal>
);

const UserAssignmentsBody: React.FC<{ controller: UserManagementController }> = ({
  controller,
}) => {
  const assignedClientIds = new Set(controller.state.assignments.clientIds);
  const assignedProjectIds = new Set(controller.state.assignments.projectIds);
  const clientNameById = new Map(controller.clients.map((client) => [client.id, client.name]));

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <SelectControl
          options={controller.clientFilterOptions}
          value={controller.state.filterClientId}
          onChange={(value) =>
            controller.dispatch({ type: 'set', values: { filterClientId: value as string } })
          }
          placeholder={controller.t('hr:workforce.filterByClient')}
          searchable={true}
          buttonClassName="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm font-semibold text-foreground shadow-sm"
        />
        <SelectControl
          options={controller.projectFilterOptions}
          value={controller.state.filterProjectId}
          onChange={(value) =>
            controller.dispatch({ type: 'set', values: { filterProjectId: value as string } })
          }
          placeholder={controller.t('hr:workforce.filterByProject')}
          searchable={true}
          buttonClassName="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm font-semibold text-foreground shadow-sm"
          disabled={controller.projectFilterOptions.length === 1}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <UserAssignmentColumn
          disabled={!controller.canEditAssignments || controller.state.isSavingAssignments}
          count={controller.state.assignments.clientIds.length}
          empty={controller.t('hr:workforce.noClientsFound')}
          items={controller.visibleClients.map((client) => ({
            id: client.id,
            name: client.name,
            selected: assignedClientIds.has(client.id),
          }))}
          onSearch={(value) =>
            controller.dispatch({ type: 'set', values: { clientSearch: value } })
          }
          onToggle={(id) => controller.toggleAssignment('client', id)}
          placeholder={controller.t('hr:workforce.searchClients')}
          searchValue={controller.state.clientSearch}
          title={controller.t('hr:workforce.clients')}
        />
        <UserAssignmentColumn
          disabled={!controller.canEditAssignments || controller.state.isSavingAssignments}
          count={controller.state.assignments.projectIds.length}
          empty={controller.t('hr:workforce.noProjectsFound')}
          items={controller.visibleProjects.map((project) => ({
            id: project.id,
            name: project.name,
            selected: assignedProjectIds.has(project.id),
            subtitle:
              clientNameById.get(project.clientId) || controller.t('hr:workforce.unknownClient'),
          }))}
          onSearch={(value) =>
            controller.dispatch({ type: 'set', values: { projectSearch: value } })
          }
          onToggle={(id) => controller.toggleAssignment('project', id)}
          placeholder={controller.t('hr:workforce.searchProjects')}
          searchValue={controller.state.projectSearch}
          title="Projects"
        />
      </div>
    </>
  );
};

const UserAssignmentColumn: React.FC<{
  disabled: boolean;
  count: number;
  empty: string;
  items: Array<{ id: string; name: string; selected: boolean; subtitle?: string }>;
  onSearch: (value: string) => void;
  onToggle: (id: string) => void;
  placeholder: string;
  searchValue: string;
  title: string;
}> = ({ disabled, count, empty, items, onSearch, onToggle, placeholder, searchValue, title }) => (
  <div className="space-y-3">
    <div className="sticky top-0 bg-card z-10 pb-2 border-b border-border mb-2">
      <div className="flex items-center justify-between py-2">
        <h4 className="font-semibold text-foreground text-sm uppercase tracking-wider">{title}</h4>
        <span className="text-xs font-bold bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
          {count}
        </span>
      </div>
      <input
        type="text"
        placeholder={placeholder}
        aria-label={placeholder}
        value={searchValue}
        onChange={(event) => onSearch(event.target.value)}
        className="w-full px-3 py-1.5 text-sm border border-border bg-background text-foreground rounded-lg focus:ring-2 focus:ring-praetor outline-none placeholder:text-muted-foreground"
      />
    </div>
    <div className="space-y-2">
      {items.map((item) => (
        <label
          key={item.id}
          className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
            item.selected
              ? 'bg-accent border-border shadow-sm'
              : 'bg-card border-border hover:border-input'
          }`}
        >
          <div className="relative flex items-center justify-center shrink-0">
            <input
              type="checkbox"
              checked={item.selected}
              disabled={disabled}
              onChange={() => onToggle(item.id)}
              aria-label={item.name}
              className="sr-only peer"
            />
            <div className="size-5 rounded-full border-2 border-border relative transition-[background-color,border-color,box-shadow] peer-checked:bg-praetor peer-checked:border-praetor bg-background shadow-sm flex items-center justify-center">
              <div
                className={`size-2 rounded-full transition-[background-color,opacity,transform] duration-200 ${
                  item.selected ? 'bg-white scale-100 opacity-100' : 'bg-zinc-200 scale-0 opacity-0'
                }`}
              ></div>
            </div>
          </div>
          <div className="flex flex-col">
            <span
              className={`text-sm font-semibold ${
                item.selected ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              {item.name}
            </span>
            {item.subtitle && (
              <span className="text-[10px] text-muted-foreground">{item.subtitle}</span>
            )}
          </div>
        </label>
      ))}
      {items.length === 0 && <p className="text-xs text-muted-foreground italic">{empty}</p>}
    </div>
  </div>
);

export default UserManagement;

function hasUserEdits(
  {
    editingUser,
    editFirstName,
    editSurname,
    editEmail,
    editAssignedRoleIds,
    initialEditAssignedRoleIds,
    editPrimaryRoleId,
    initialEditPrimaryRoleId,
    editIsDisabled,
    editRole,
  }: UserManagementState,
  {
    editIdentityReadOnly,
    canEditAssignedRoles,
    canEditRole,
  }: { editIdentityReadOnly: boolean; canEditAssignedRoles: boolean; canEditRole: boolean },
) {
  if (!editingUser) return false;
  const hasIdentityChanges =
    !editIdentityReadOnly &&
    (buildFullName(editFirstName, editSurname) !== editingUser.name ||
      editEmail.trim() !== (editingUser.email || ''));
  const hasAssignedRoleChanges =
    canEditAssignedRoles &&
    (!sameStringSet(editAssignedRoleIds, initialEditAssignedRoleIds) ||
      editPrimaryRoleId !== initialEditPrimaryRoleId);
  return (
    hasIdentityChanges ||
    editIsDisabled !== !!editingUser.isDisabled ||
    (canEditRole && editRole !== editingUser.role) ||
    hasAssignedRoleChanges
  );
}
