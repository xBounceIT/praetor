import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import HeaderAddButton from '@/components/shared/HeaderAddButton';
import { PageActionRow } from '@/components/shared/PageActionRow';
import SelectControl from '@/components/shared/SelectControl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { tasksApi } from '@/services/api/tasks';
import type { User } from '@/types';
import { createBrowserUuid } from '../../utils/browserUuid';

type UserOption = { id: string; name: string };

function AddUserDialog({
  options,
  onAdd,
  onClose,
  onRestoreFocus,
}: {
  options: UserOption[];
  onAdd: (userId: string, key: string) => Promise<void>;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useTranslation(['projects', 'common']);
  const fieldId = useId();
  const emptyId = useId();
  const [userId, setUserId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const intent = useRef<{ userId: string; key: string } | null>(null);
  const canSubmit = options.some((option) => option.id === userId);

  const addUser = async () => {
    if (!canSubmit || isSaving) return;
    setIsSaving(true);
    setFailed(false);
    try {
      if (intent.current?.userId !== userId) intent.current = { userId, key: createBrowserUuid() };
      await onAdd(userId, intent.current.key);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent
        className="z-[71]"
        overlayClassName="z-[70]"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
        aria-describedby={options.length ? undefined : emptyId}
      >
        <DialogHeader>
          <DialogTitle>{t('tasks.users.addUser')}</DialogTitle>
        </DialogHeader>
        {options.length ? (
          <SelectControl
            id={fieldId}
            label={t('common:labels.user')}
            placeholder={t('common:assignment.searchUsers')}
            searchable
            options={options}
            value={userId}
            onChange={(value) => setUserId(value as string)}
            disabled={isSaving}
          />
        ) : (
          <DialogDescription id={emptyId}>
            {t('common:assignment.noUsersToAssign')}
          </DialogDescription>
        )}
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {t('tasks.users.addFailed')}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={isSaving}>
              {t('common:buttons.cancel')}
            </Button>
          </DialogClose>
          <Button disabled={!canSubmit || isSaving} onClick={addUser}>
            {isSaving ? t('common:states.saving') : t('common:buttons.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TaskUsersPanel({
  taskId,
  onAssignmentsSaved,
  directory,
  assignableUsers,
  canAdd,
}: {
  taskId: string;
  onAssignmentsSaved?: (id: string) => Promise<void>;
  directory: User[];
  assignableUsers: User[];
  canAdd: boolean;
}) {
  const { t } = useTranslation(['projects', 'common']);
  const [assignedIds, setAssignedIds] = useState<string[] | null>();
  const [retry, setRetry] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  // Retry reloads the same task.
  useEffect(() => {
    const controller = new AbortController();
    tasksApi.getUsers(taskId, controller.signal).then(
      (ids) => {
        if (!controller.signal.aborted) setAssignedIds(ids);
      },
      () => {
        if (!controller.signal.aborted) setAssignedIds(null);
      },
    );
    return () => controller.abort();
  }, [taskId, retry]);

  if (assignedIds === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('common:states.loading')}
      </p>
    );
  }
  if (assignedIds === null) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-destructive">
          {t('common:assignment.loadFailed')}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            setAssignedIds(undefined);
            setRetry((count) => count + 1);
          }}
        >
          {t('common:buttons.retry')}
        </Button>
      </div>
    );
  }

  const assigned = new Set(assignedIds);
  const assignedUsers = directory.filter((user) => assigned.has(user.id));
  const nameCounts = new Map<string, number>();
  for (const user of directory) {
    const name = user.name.trim().toLowerCase();
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const userLabel = (user: User) =>
    (nameCounts.get(user.name.trim().toLowerCase()) ?? 0) > 1
      ? `${user.name} (${user.username})`
      : user.name;

  return (
    <div className="space-y-4">
      {canAdd && (
        <PageActionRow
          action={
            <HeaderAddButton ref={addButton} onClick={() => setIsAdding(true)}>
              {t('common:buttons.add')}
            </HeaderAddButton>
          }
        />
      )}
      {assignedUsers.length ? (
        <ul
          aria-label={t('tasks.users.tab')}
          className="divide-y divide-border rounded-lg border border-border"
        >
          {assignedUsers.map((user) => (
            <li key={user.id} className="wrap-anywhere px-4 py-3 text-sm font-medium">
              {userLabel(user)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {t(assigned.size ? 'tasks.users.noVisibleUsers' : 'tasks.users.empty')}
        </p>
      )}
      {isAdding && canAdd && (
        <AddUserDialog
          options={assignableUsers
            .filter((user) => !assigned.has(user.id))
            .map((user) => ({ id: user.id, name: userLabel(user) }))}
          onClose={() => setIsAdding(false)}
          onRestoreFocus={() => addButton.current?.focus()}
          onAdd={async (userId, key) => {
            await tasksApi.addUser(taskId, userId, key);
            setRetry((count) => count + 1);
            await onAssignmentsSaved?.(taskId);
          }}
        />
      )}
    </div>
  );
}
