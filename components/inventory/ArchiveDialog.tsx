import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type ArchiveRow, type ArchivedAsset } from '@/services/api/inventory';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Textarea } from '../ui/textarea';
import { InventoryDialog } from './InventoryDialogs';

function parseRows(value: string): ArchiveRow[] | null {
  const lines = value.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length || lines.length > 200) return null;
  const rows: ArchiveRow[] = [];
  for (const line of lines) {
    const [code, employee, start, end, ...extra] = line.split('\t').map((cell) => cell.trim());
    if (
      !code ||
      extra.length ||
      code.length > 100 ||
      employee?.length > 255 ||
      (start && end && end < start)
    )
      return null;
    rows.push({
      code,
      employee: employee || null,
      effectiveOn: start || null,
      returnedOn: end || null,
    });
  }
  return rows;
}

export default function ArchiveDialog({
  close,
  canCreate,
}: {
  close: () => void;
  canCreate: boolean;
}) {
  const { t, i18n } = useTranslation('inventory');
  const [draft, setDraft] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ items: ArchivedAsset[]; nextOffset: number | null }>();
  const [result, setResult] = useState<{ inserted: number; duplicates: number }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const editing = draft !== null;
  useEffect(() => {
    if (editing) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      inventoryApi
        .archive(search.trim(), offset, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setPage(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) setError('loadError');
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, offset, editing]);
  function reset() {
    setError('');
    setPage(undefined);
    setOffset(0);
    setSearch('');
    setResult(undefined);
  }
  async function save() {
    const rows = parseRows(draft ?? '');
    if (!rows) return setError('archiveInvalid');
    setBusy(true);
    try {
      const counts = await inventoryApi.importArchive(rows);
      reset();
      setResult(counts);
      setDraft(null);
    } catch {
      setError('archiveInvalid');
    } finally {
      setBusy(false);
    }
  }
  const date = (day: string | null) =>
    day ? new Date(day).toLocaleDateString(i18n.language, { timeZone: 'UTC' }) : t('unknown');
  return (
    <InventoryDialog
      title={t(editing ? 'archiveImport' : 'archive')}
      close={close}
      error={error}
      busy={busy}
      controls={
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('archiveHelp')}</p>
          {editing ? (
            <p className="text-sm">{t('archiveFormat')}</p>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Input
                  aria-label={t('archiveSearch')}
                  placeholder={t('archiveSearch')}
                  maxLength={255}
                  value={search}
                  onChange={(event) => {
                    reset();
                    setSearch(event.target.value);
                  }}
                />
                {canCreate && (
                  <Button
                    onClick={() => {
                      reset();
                      setDraft('');
                    }}
                  >
                    {t('archiveImport')}
                  </Button>
                )}
              </div>
              {result && (
                <p role="status" className="text-sm font-medium">
                  {t('archiveResult', { inserted: result.inserted, duplicates: result.duplicates })}
                </p>
              )}
            </>
          )}
        </div>
      }
      footer={
        editing ? (
          <>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                reset();
                setDraft(null);
              }}
            >
              {t('cancel')}
            </Button>
            <Button disabled={!draft.trim() || busy || !canCreate} onClick={save}>
              {t('archiveSave')}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              disabled={!offset}
              onClick={() => {
                setPage(undefined);
                setError('');
                setOffset(offset - 25);
              }}
            >
              {t('archivePrev')}
            </Button>
            <Button
              variant="outline"
              disabled={page?.nextOffset == null}
              onClick={() => {
                if (page?.nextOffset != null) {
                  setOffset(page.nextOffset);
                  setPage(undefined);
                }
              }}
            >
              {t('archiveNext')}
            </Button>
          </>
        )
      }
    >
      {editing ? (
        <Textarea
          className="min-h-64 font-mono text-sm"
          disabled={busy}
          aria-label={t('archiveImport')}
          placeholder={'PC-037\tAda Rossi\t2019-03-01\nMON-021'}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError('');
          }}
        />
      ) : (
        page &&
        (page.items.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                {['code', 'archiveEmployee', 'assignedOn', 'archiveReturn'].map((key) => (
                  <TableHead key={key}>{t(key)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{row.code}</TableCell>
                  <TableCell>{row.employee || '—'}</TableCell>
                  <TableCell>{date(row.effectiveOn)}</TableCell>
                  <TableCell>{date(row.returnedOn)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="py-6 text-center text-muted-foreground">{t('empty')}</p>
        ))
      )}
    </InventoryDialog>
  );
}
