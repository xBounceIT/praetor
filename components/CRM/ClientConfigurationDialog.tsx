import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import DeleteConfirmModal from '@/components/shared/DeleteConfirmModal';
import Modal from '@/components/shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/shared/ModalLayout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TablePageSizeContext } from '@/contexts/tablePageSizeContext';
import { ApiError } from '@/services/api/client';
import type { ClientConfigurationOption as Option } from '@/types';
import { isTablePageSize, TABLE_PAGE_SIZES } from '@/utils/tablePageSize';

type OptionTab = {
  actions: { add: boolean; rename: boolean; remove: boolean };
  id: string;
  label: string;
  search: string;
  deleteTitle: string;
  duplicate: string;
  inUse: string;
  options: Option[];
  onChange: (options: Option[]) => void;
  save: (name: string, id?: string) => Promise<Option>;
  remove: (id: string) => Promise<void>;
};

export function ClientConfigurationDialog({
  tabs,
  close,
}: {
  tabs: OptionTab[];
  close: () => void;
}) {
  const { t } = useTranslation(['crm', 'common']);
  const preferredSize = useContext(TablePageSizeContext);
  const [size, setSize] = useState(preferredSize ?? 10);
  const [page, setPage] = useState(0);
  const [active, setActive] = useState(tabs[0].id);
  const tab = tabs.find((item) => item.id === active) ?? tabs[0];
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Option>();
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<Option>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const query = search.trim().toLocaleLowerCase();
  const filtered = tab.options.filter((option) => option.name.toLocaleLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const creating = draft?.id === '';
  const current = creating ? 0 : Math.min(page, pages - 1);
  const visible = creating
    ? [draft, ...filtered.slice(0, size - 1)]
    : filtered.slice(current * size, (current + 1) * size);

  useEffect(() => {
    if (!draft || busy) return;
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [draft, busy]);

  function edit(option?: Option) {
    setDraft(option);
    setName(option?.name ?? '');
    setError('');
    if (!option) searchInput.current?.focus();
  }

  async function commit() {
    if (busy || (!deleting && (!draft || !name.trim()))) return;
    setBusy(true);
    setError('');
    try {
      if (deleting) {
        await tab.remove(deleting.id);
        tab.onChange(tab.options.filter((item) => item.id !== deleting.id));
      } else {
        const saved = await tab.save(name.trim(), draft?.id || undefined);
        const options = tab.options
          .filter((item) => item.id !== saved.id)
          .concat(saved)
          .sort((a, b) => a.name.localeCompare(b.name));
        tab.onChange(options);
        setSearch('');
        setPage(Math.floor(options.indexOf(saved) / size));
        edit();
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.errorCode : undefined;
      setError(
        code === 'duplicate'
          ? tab.duplicate
          : code === 'in_use'
            ? tab.inUse
            : t('crm:clients.classificationSaveError'),
      );
    } finally {
      setBusy(false);
      setDeleting(undefined);
    }
  }

  return (
    <>
      <Modal
        isOpen
        onClose={() => {
          if (!busy && !deleting) draft ? edit() : close();
        }}
        ariaLabel={null}
      >
        <ModalContent size="xl" className="h-[min(45rem,90dvh)] max-h-[90dvh]">
          <ModalHeader>
            <ModalTitle>{t('crm:clients.configuration')}</ModalTitle>
            <ModalCloseButton disabled={busy} onClick={close} />
          </ModalHeader>
          <Tabs
            className="min-h-0 flex-1"
            value={active}
            onValueChange={(value) => {
              setActive(value);
              setSearch('');
              setPage(0);
              setError('');
            }}
          >
            <TabsList className="mx-6 mt-4">
              {tabs.map((item) => (
                <TabsTrigger key={item.id} value={item.id} disabled={busy || !!draft}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value={tab.id} className="flex min-h-0 flex-col">
              <div className="flex items-center gap-2 px-6 py-2">
                <InputGroup className="flex-1">
                  <InputGroupInput
                    ref={searchInput}
                    type="search"
                    aria-label={tab.search}
                    placeholder={tab.search}
                    maxLength={120}
                    value={search}
                    readOnly={busy || !!draft?.id}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(0);
                      if (!draft) setError('');
                    }}
                  />
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                </InputGroup>
                {tab.actions.add && (
                  <Button
                    type="button"
                    disabled={busy || !!draft}
                    onClick={() => edit({ id: '', name: '', isDefault: false })}
                  >
                    <Plus />
                    {t('common:buttons.add')}
                  </Button>
                )}
              </div>
              <ModalBody className="min-h-0 flex-1 py-1">
                {!visible.length && (
                  <p role="status" className="text-sm text-muted-foreground">
                    {t('common:emptyStates.noResults')}
                  </p>
                )}
                <ul className="divide-y">
                  {visible.map((item) => (
                    <li key={item.id} className="flex items-center gap-1 py-2 text-sm">
                      {draft?.id === item.id ? (
                        <form
                          className="flex min-w-0 flex-1 items-center gap-2 px-1"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void commit();
                          }}
                        >
                          <Input
                            ref={input}
                            className="min-w-0 flex-1"
                            required
                            readOnly={busy}
                            maxLength={120}
                            aria-label={t('crm:clients.optionName')}
                            placeholder={t('crm:clients.optionName')}
                            value={name}
                            onChange={(event) => {
                              setName(event.target.value);
                              setError('');
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => edit()}
                          >
                            {t('common:buttons.cancel')}
                          </Button>
                          <Button type="submit" disabled={busy || !name.trim()}>
                            {t('common:buttons.save')}
                          </Button>
                        </form>
                      ) : (
                        <>
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            <span className="wrap-anywhere">{item.name}</span>
                            {item.isDefault && (
                              <Badge variant="secondary">
                                {t('crm:clients.defaultClassification')}
                              </Badge>
                            )}
                          </div>
                          {tab.actions.rename && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy || !!draft}
                              onClick={() => edit(item)}
                            >
                              <Pencil />
                              {t('common:buttons.edit')}
                            </Button>
                          )}
                          {tab.actions.remove && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              disabled={busy || !!draft || item.isDefault}
                              onClick={() => setDeleting(item)}
                            >
                              <Trash2 />
                              {t('common:buttons.delete')}
                            </Button>
                          )}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </ModalBody>
              {error && (
                <p role="alert" className="px-6 pb-3 text-sm text-destructive">
                  {error}
                </p>
              )}
              <ModalFooter>
                <div className="flex w-full items-center justify-between gap-2 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2 text-xs">
                    {t('common:pagination.rowsPerPage')}
                    <Select
                      value={String(size)}
                      disabled={busy || !!draft}
                      onValueChange={(value) => {
                        const next = Number(value);
                        if (isTablePageSize(next)) {
                          setPage(0);
                          setSize(next);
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
                      disabled={busy || !!draft || !current}
                      aria-label={t('common:buttons.previous')}
                      onClick={() => setPage(current - 1)}
                    >
                      <ChevronLeft />
                    </Button>
                    <span aria-live="polite" className="tabular-nums">
                      {current + 1} / {pages}
                    </span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      disabled={busy || !!draft || current + 1 >= pages}
                      aria-label={t('common:buttons.next')}
                      onClick={() => setPage(current + 1)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              </ModalFooter>
            </TabsContent>
          </Tabs>
        </ModalContent>
      </Modal>
      {deleting && (
        <DeleteConfirmModal
          isOpen
          zIndex={80}
          title={tab.deleteTitle}
          description={
            <span className="wrap-anywhere">
              {t('common:messages.deleteConfirmNamed', { name: deleting.name })}
            </span>
          }
          isDeleting={busy}
          onClose={() => {
            if (!busy) setDeleting(undefined);
          }}
          onConfirm={() => void commit()}
        />
      )}
    </>
  );
}
