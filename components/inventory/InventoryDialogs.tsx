import { ArrowRight, Pencil, Plus, ChevronLeft, ChevronRight, Search, Trash2 } from 'lucide-react';
import {
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { TablePageSizeContext } from '@/contexts/tablePageSizeContext';
import {
  inventoryApi,
  type Asset,
  type AssetScope,
  type AssetDirectory,
  type CatalogOption,
  type PlacementEvent,
} from '@/services/api/inventory';
import { formatDateOnlyForLocale } from '@/utils/date';
import { saveError } from '@/utils/inventory';
import { isTablePageSize, TABLE_PAGE_SIZES } from '@/utils/tablePageSize';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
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
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '../ui/select';
import { Switch } from '../ui/switch';
import { useInventoryIntent } from './useInventoryIntent';

type DialogProps = { close: () => void };
export function InventoryDialog({
  title,
  children,
  controls,
  cancelEdit,
  footer,
  close,
  error,
  busy = false,
}: DialogProps & {
  title: string;
  children: ReactNode;
  controls?: ReactNode;
  cancelEdit?: () => void;
  footer?: ReactNode;
  error?: ReactNode;
  busy?: boolean;
}) {
  const { t } = useTranslation('inventory');
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) (cancelEdit ?? close)();
      }}
    >
      <ModalContent
        size="xl"
        className={controls ? 'h-[min(45rem,90dvh)] max-h-[90dvh]' : undefined}
      >
        <ModalHeader>
          <ModalTitle className="min-w-0 wrap-anywhere">{title}</ModalTitle>
          <ModalCloseButton disabled={busy} onClick={close} />
        </ModalHeader>
        {controls && <div className="px-6 pt-4 pb-2">{controls}</div>}
        <ModalBody className={controls ? 'min-h-0 flex-1 py-1' : 'space-y-4'}>{children}</ModalBody>
        {error && (
          <p role="alert" className="px-6 pb-3 text-sm text-destructive">
            {typeof error === 'string' ? t(error) : error}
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
  typeActions,
  directory,
  kind,
  scope,
  refresh,
  close,
}: DirectoryProps & {
  typeActions: { add: boolean; edit: boolean; remove: boolean };
  kind: CatalogOption['kind'];
  scope: AssetScope;
}) {
  const { t } = useTranslation('inventory');
  const types = kind === 'type';
  const preferredSize = useContext(TablePageSizeContext);
  const [size, setSize] = useState(preferredSize ?? 10);
  const [savedPage, setPage] = useState(0);
  const [changed, setChanged] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim();
  const searchInput = useRef<HTMLInputElement>(null);
  const [revision, reload] = useReducer((n) => n + 1, 0);

  const [draft, setDraft] = useState<CatalogOption>();
  const [deleting, setDeleting] = useState<CatalogOption>();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const intent = useInventoryIntent();
  const [busy, setBusy] = useState(false);

  const creating = types && draft?.id === '';
  const editing = types && !!draft;
  // A new row always occupies the first slot, independent of the server filter.
  // Keep the previous page until the user changes the search.
  const page = creating ? 0 : savedPage;
  const newOption: CatalogOption = {
    id: '',
    version: 0,
    name: '',
    kind,
    active: true,
    ...(types ? { scope } : {}),
  };

  const request = useMemo(
    () => ({ scope, size, page, query, revision }),
    [scope, size, page, query, revision],
  );
  const [response, setResponse] = useState<{
    request: typeof request;
    data?: Awaited<ReturnType<typeof inventoryApi.types>>;
  }>();
  // Never present the previous rows or count under a different query or page.
  const result = response?.request === request ? response.data : undefined;
  const failed = response?.request === request && !response.data;
  const lastQuery = useRef('');
  useEffect(() => {
    if (!types) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { scope, size, page, query } = request;
    async function load() {
      lastQuery.current = query;
      try {
        const data = await inventoryApi.types(scope, size, page * size, signal, query);
        if (signal.aborted) return;
        const last = Math.max(0, Math.ceil(data.total / size) - 1);
        if (page > last) setPage(last);
        else setResponse({ request, data });
      } catch {
        if (!signal.aborted) setResponse({ request });
      }
    }
    const timer = query && query !== lastQuery.current ? setTimeout(load, 150) : undefined;
    if (timer === undefined) void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [types, request]);

  useEffect(() => {
    if (!draft || busy) return;
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView?.({ block: 'nearest' });
  }, [draft, busy]);

  const rows = types
    ? (result?.items.filter((item) => item.scope === scope && item.kind === 'type') ?? [])
    : directory.catalog.filter((c) => c.kind === kind);
  const visible = creating ? [draft, ...rows.slice(0, size - 1)] : rows;
  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / size));
  function edit(item?: CatalogOption) {
    intent.reset();
    setDraft(item);
    setName(item?.name ?? '');
    setError('');
    if (!item) searchInput.current?.focus();
  }
  async function mutate(item: CatalogOption, remove = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (remove) await inventoryApi.deleteType(scope, item, intent.key([scope, item, remove]));
      else await inventoryApi.saveOption(item, intent.key([scope, item, remove]));
      // Toggling a different recipient or flag does not submit the name field.
      if (types || item.id === (draft?.id ?? '')) edit();
      else intent.reset();
      if (types) {
        setChanged(true);
        reload();
      } else refresh();
    } catch (err) {
      setError(saveError(err));
    } finally {
      setDeleting(undefined);
      setBusy(false);
    }
  }

  const form = (
    <form
      className="flex min-w-0 flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && name.trim()) void mutate({ ...(draft ?? newOption), name: name.trim() });
      }}
    >
      <Input
        ref={input}
        className="min-w-0 flex-1"
        aria-label={t('name')}
        placeholder={t('name')}
        required
        readOnly={busy}
        maxLength={100}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError('');
        }}
      />
      {draft && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => edit()}>
          {t('cancel')}
        </Button>
      )}
      <Button disabled={busy || !name.trim()}>
        {!draft && <Plus />}
        {t(draft ? 'save' : 'add')}
      </Button>
    </form>
  );
  const controls = types && (
    <div className="flex items-center gap-2">
      <InputGroup className="flex-1">
        <InputGroupInput
          ref={searchInput}
          type="search"
          aria-label={t('searchTypes')}
          placeholder={t('searchTypes')}
          maxLength={100}
          value={search}
          readOnly={busy || (editing && !creating)}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
            if (!editing) setError('');
          }}
        />
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
      </InputGroup>
      {typeActions.add && (
        <Button type="button" disabled={busy || editing} onClick={() => edit(newOption)}>
          <Plus />
          {t('add')}
        </Button>
      )}
    </div>
  );
  return (
    <>
      <InventoryDialog
        title={t(
          types
            ? scope === 'personal'
              ? 'personalTypes'
              : 'internalTypes'
            : kind === 'flag'
              ? 'manageFlags'
              : 'manageRecipients',
        )}
        close={() => {
          close();
          // A late register reload must not discard a subsequent draft.
          if (changed) refresh();
        }}
        busy={busy}
        error={error}
        controls={controls}
        cancelEdit={editing ? () => edit() : undefined}
        footer={
          types && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="hidden text-xs sm:inline">
                  {t('common:pagination.rowsPerPage')}
                </span>
                <Select
                  value={String(size)}
                  disabled={busy || editing}
                  onValueChange={(value) => {
                    const next = Number(value);
                    if (isTablePageSize(next)) {
                      setSize(next);
                      setPage(0);
                    }
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label={t('common:pagination.rowsPerPage')}
                    className="text-foreground"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TABLE_PAGE_SIZES.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={busy || editing || !result || page === 0}
                  aria-label={t('common:buttons.previous')}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span aria-live="polite" className="text-sm tabular-nums">
                  {result ? page + 1 + ' / ' + pages : '—'}
                </span>
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={busy || editing || !result || page + 1 >= pages}
                  aria-label={t('common:buttons.next')}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
          )
        }
      >
        {!types && (
          <>
            <p className="text-sm text-muted-foreground">{t('optionHelp')}</p>
            {form}
          </>
        )}
        {failed && (
          <div role="alert">
            {t('loadError')}{' '}
            <Button variant="outline" onClick={reload}>
              {t('retry')}
            </Button>
          </div>
        )}
        {types && !result && !failed && (
          <p role="status" className={creating ? 'sr-only' : undefined}>
            {t('common:states.loading')}
          </p>
        )}
        {visible.length === 0 && (!types || result) && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('empty')}
          </p>
        )}
        {visible.length > 0 && (
          <ul className="divide-y">
            {visible.map((item) =>
              editing && item.id === draft.id ? (
                <li key={item.id} className="flex items-center py-2 px-1">
                  {form}
                </li>
              ) : (
                <li key={item.id} className="flex items-center gap-1 py-2 text-sm">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    <span className="wrap-anywhere">{item.name}</span>
                    {!item.active && <Badge variant="secondary">{t('inactiveOption')}</Badge>}
                  </div>
                  {(!types || typeActions.edit) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || editing}
                      onClick={() => edit(item)}
                      title={t('rename')}
                    >
                      <Pencil />
                      <span className="max-sm:sr-only">{t('rename')}</span>
                    </Button>
                  )}
                  {(!types || (typeActions.edit && !item.active)) && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || editing}
                      onClick={() => void mutate({ ...item, active: !item.active })}
                    >
                      {t(item.active ? 'disable' : 'enable')}
                    </Button>
                  )}
                  {types && typeActions.remove && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={busy || editing}
                      onClick={() => setDeleting(item)}
                      title={t('common:buttons.delete')}
                    >
                      <Trash2 />
                      <span className="max-sm:sr-only">{t('common:buttons.delete')}</span>
                    </Button>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </InventoryDialog>
      {deleting && (
        <DeleteConfirmModal
          isOpen
          zIndex={80}
          title={t('deleteType')}
          description={
            <span className="wrap-anywhere">{t('deleteTypeConfirm', { name: deleting.name })}</span>
          }
          isDeleting={busy}
          onClose={() => {
            if (!busy) setDeleting(undefined);
          }}
          onConfirm={() => void mutate(deleting, true)}
        />
      )}
    </>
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
  const intent = useInventoryIntent();
  const [busy, setBusy] = useState(false);
  const user = directory.people.find((p) => p.id === userId);
  const flags = directory.catalog.filter((c) => c.kind === 'flag');
  async function toggle(id: string, checked: boolean) {
    setBusy(true);
    setError('');
    try {
      const version = user?.flagVersions?.[id] ?? 0;
      await inventoryApi.setFlag(
        userId,
        id,
        checked,
        version,
        intent.key([userId, id, checked, version]),
      );
      intent.reset();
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
