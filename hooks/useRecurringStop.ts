import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { createBrowserUuid } from '../utils/browserUuid';
import { toastError } from '../utils/toast';

export type StopAction = 'stop' | 'delete_future' | 'delete_all';
export type ConfirmStop = (
  taskId: string,
  action: StopAction,
  revision: string,
  key: string,
) => Promise<boolean>;

export function useRecurringStop<T>(confirm: ConfirmStop) {
  const { t } = useTranslation('timesheets');
  const [pending, setPending] = useState<{
    target: T;
    taskId: string;
    key: string;
    preview: () => Promise<string | null>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const open = useCallback((target: T, taskId: string, entry?: { id: string; version: number }) => {
    if (submitting.current) return;
    const prepare = () =>
      api.entries
        .prepareStop(taskId, entry)
        .then((result) => result.revision)
        .catch(() => null);
    // Start on open. Retry only failed reads, never advance an already confirmed revision.
    let request: Promise<string | null> | undefined = prepare();
    const preview = async () => {
      const revision = await (request ??= prepare());
      if (!revision) request = undefined;
      return revision;
    };
    setPending({ target, taskId, key: createBrowserUuid(), preview });
  }, []);
  const close = () => {
    if (!submitting.current) setPending(null);
  };
  const submit = async (action: StopAction) => {
    if (!pending || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const revision = await pending.preview();
      if (!revision || !(await confirm(pending.taskId, action, revision, pending.key))) {
        toastError(t('entry.recurrenceIncomplete'));
        return;
      }
      setPending(null);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return { open, close, submit, busy, target: pending?.target };
}
