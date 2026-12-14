import { ArrowRight, Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  inventoryApi,
  type Asset,
  type AssetDirectory,
  type CatalogOption,
  type PlacementEvent,
} from '@/services/api/inventory';
import { formatDateOnlyForLocale } from '@/utils/date';
import { saveError } from '@/utils/inventory';
import Modal from '../shared/Modal';
import {
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
} from '../shared/ModalLayout';
import SelectControl from '../shared/SelectControl';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';

type DialogProps = { close: () => void };
export function InventoryDialog({
  title,
  children,
  footer,
  close,
  error,
  busy = false,
}: DialogProps & {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  error?: string;
  busy?: boolean;
}) {
  const { t } = useTranslation('inventory');
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) close();
      }}
    >
      <ModalContent size="xl">
        <ModalHeader>
          <ModalTitle className="min-w-0 wrap-anywhere">{title}</ModalTitle>
          <ModalCloseButton disabled={busy} onClick={close} />
        </ModalHeader>
        <ModalBody className="space-y-4">{children}</ModalBody>
        {error && (
          <p role="alert" className="px-6 pb-3 text-sm text-destructive">
            {t(error)}
          </p>
        )}
        {footer && <ModalFooter>{footer}</ModalFooter>}
      </ModalContent>
    </Modal>
  );
}

export function HistoryDialog({ asset, close }: DialogProps & { asset: Asset }) {
  const { t, i18n } = useTranslation('inventory');
  const [events, setEvents] = useState<PlacementEvent[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    inventoryApi
      .history(asset.id, controller.signal)
      .then(setEvents)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [asset.id]);
  const target = (e: PlacementEvent) => {
    if (e.placement === 'personal')
      return e.assigned ? (e.userName ?? t('restricted')) : t('available');
    return [t(e.placement === 'internal' ? 'internalUse' : 'transferred'), e.destination]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <InventoryDialog
      title={t('history') + ' · ' + asset.code}
      close={close}
      error={failed ? 'loadError' : ''}
    >
      {!events && !failed && t('common:states.loading')}
      <ol className="divide-y">
        {events?.map((e, index) => {
          const prev = events[index + 1];
          return (
            <li key={e.version} className="space-y-2 py-3 text-sm wrap-anywhere">
              <time className="text-xs font-semibold text-muted-foreground">
                {formatDateOnlyForLocale(e.effectiveOn, i18n.language)}
              </time>
              <div className="flex flex-wrap items-center gap-2">
                {prev ? target(prev) : t('initial')}
                <ArrowRight className="size-4 text-muted-foreground" />
                <strong>{target(e)}</strong>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('by', {
                  name: e.automatic ? t('automatic') : (e.actorName ?? t('restricted')),
                  date: new Date(e.recordedAt).toLocaleString(i18n.language),
                })}
              </p>
            </li>
          );
        })}
      </ol>
    </InventoryDialog>
  );
}

type DirectoryProps = DialogProps & { directory: AssetDirectory; refresh: () => void };
export function CatalogDialog({
  directory,
  kind,
  refresh,
  close,
}: DirectoryProps & { kind: CatalogOption['kind'] }) {
  const { t } = useTranslation('inventory');
  const [draft, setDraft] = useState<CatalogOption>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function edit(item?: CatalogOption) {
    setDraft(item);
    setName(item?.name ?? '');
    setError('');
  }
  async function save(option: CatalogOption) {
    setBusy(true);
    try {
      await inventoryApi.saveOption(option);
      edit();
      refresh();
    } catch (err) {
      setError(saveError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <InventoryDialog
      title={t(
        kind === 'flag' ? 'manageFlags' : kind === 'type' ? 'manageTypes' : 'manageRecipients',
      )}
      close={close}
      busy={busy}
      error={error}
    >
      <p className="text-sm text-muted-foreground">{t('optionHelp')}</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            ...(draft ?? { id: '', version: 0, kind, active: true }),
            name: name.trim(),
          });
        }}
      >
        <Input
          className="min-w-32 flex-1"
          aria-label={t('name')}
          placeholder={t('name')}
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {draft && (
          <Button type="button" variant="outline" onClick={() => edit()}>
            {t('cancel')}
          </Button>
        )}
        <Button disabled={busy || !name.trim()}>
          {!draft && <Plus />}
          {t(draft ? 'save' : 'add')}
        </Button>
      </form>
      <ul className="divide-y">
        {directory.catalog
          .filter((c) => c.kind === kind)
          .map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-32 flex-1 wrap-anywhere">{item.name}</span>
              {!item.active && <Badge variant="secondary">{t('inactiveOption')}</Badge>}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => edit(item)}>
                <Pencil />
                {t('rename')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void save({ ...item, active: !item.active })}
              >
                {t(item.active ? 'disable' : 'enable')}
              </Button>
            </li>
          ))}
      </ul>
    </InventoryDialog>
  );
}

export function FlagsDialog({
  directory,
  initialUserId,
  canUpdate,
  refresh,
  close,
}: DirectoryProps & { initialUserId: string; canUpdate: boolean }) {
  const { t } = useTranslation('inventory');
  const [userId, setUserId] = useState(initialUserId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const user = directory.people.find((p) => p.id === userId);
  const flags = directory.catalog.filter((c) => c.kind === 'flag');
  async function toggle(id: string, checked: boolean) {
    setBusy(true);
    setError('');
    try {
      await inventoryApi.setFlag(userId, id, checked);
      refresh();
    } catch (err) {
      setError(saveError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <InventoryDialog
      title={user ? t('flags') + ' · ' + user.name : t('flags')}
      close={close}
      busy={busy}
      error={error}
    >
      <p className="text-sm text-muted-foreground">{t('flagHelp')}</p>
      <SelectControl
        id="flag-person"
        label={t('person')}
        searchable
        options={directory.people}
        value={userId}
        onChange={(v) => setUserId(String(v))}
        disabled={busy}
      />
      {!flags.length && <p>{t('noFlags')}</p>}
      <ul className="divide-y">
        {flags.map((flag) => (
          <li key={flag.id} className="flex items-center gap-3 py-3 text-sm">
            <span className="flex-1 wrap-anywhere">{flag.name}</span>
            {!flag.active && <Badge variant="secondary">{t('inactiveOption')}</Badge>}
            <Switch
              aria-label={flag.name}
              checked={user?.flagIds.includes(flag.id) ?? false}
              disabled={busy || !canUpdate || !user?.enabled || !flag.active}
              onCheckedChange={(v) => void toggle(flag.id, v)}
            />
          </li>
        ))}
      </ul>
    </InventoryDialog>
  );
}
