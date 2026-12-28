import { Check, CircleAlert, Download, Loader2, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageActionRow } from '@/components/shared/PageActionRow';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAction } from '@/contexts/actionContext';
import { usePagePending } from '@/contexts/PagePendingContext';
import { cn } from '@/lib/utils';
import api from '../../services/api';
import type { GeneralSettings, RilProjectReference, TimeEntry, User } from '../../types';
import { EntryIntents } from '../../utils/entryIntents';
import { formatDecimal } from '../../utils/numbers';
import {
  applyRilDraftToRows,
  calculateRilTotals,
  DEFAULT_RIL_EXIT_TIME,
  DEFAULT_RIL_START_TIME,
  extractRilDraftRows,
  formatRilLunchWindow,
  generateRilRows,
  getCurrentRilMonthKey,
  getRilMonthBounds,
  isRequiredRilWorkday,
  isRilAbsenceRow,
  normalizeRilNoteOptions,
  normalizeRilTransferOptions,
  type RilRow,
  recomputeRilRow,
} from '../../utils/ril';

const EMPTY_SELECT_VALUE = '__empty__';
const RIL_CODE_OPTIONS = [
  { value: 'TR', label: 'Trasferta' },
  { value: 'SD', label: 'Sede Disagiata' },
] as const;
const RIL_MONTH_OPTION_DATE_YEAR = 2020;
// Debounce window for persisting draft edits to the backend after the user stops typing.
const DRAFT_SAVE_DEBOUNCE_MS = 800;

type RilDraftStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
const isConflict = (error: unknown) =>
  error instanceof Error && 'status' in error && error.status === 409;

type RilSelectOption = {
  value: string;
  label: string;
  display?: string;
};

interface RilViewProps {
  currentUser: User;
  availableUsers: User[];
  viewingUserId: string;
  onViewUserChange: (userId: string) => void;
  settings: Pick<
    GeneralSettings,
    | 'rilCompanyName'
    | 'rilDefaultStartTime'
    | 'rilDefaultExitTime'
    | 'rilLunchBreakMinutes'
    | 'rilNoteOptions'
    | 'rilTransferOptions'
  >;
  // Current user's per-weekday default "Trasferta" preference (keys 'monday'..'friday'). Applied
  // only when the user views their own RIL.
  weekdayTransferDefaults?: Record<string, string>;
}

type EditableRilField = 'entrance' | 'exit' | 'notes' | 'transfer' | 'code';

const canEditRilField = (row: RilRow, field: EditableRilField) =>
  Boolean(row.date && (field === 'notes' || field === 'code' || !isRilAbsenceRow(row)));

const RilEditableInput: React.FC<{
  row: RilRow;
  field: EditableRilField;
  label: string;
  onUpdate: (day: number, field: EditableRilField, value: string) => void;
}> = ({ row, field, label, onUpdate }) => (
  <Input
    aria-label={`${label} ${row.day}`}
    type="time"
    value={String(row[field] ?? '')}
    disabled={!canEditRilField(row, field)}
    onChange={(event) => onUpdate(row.day, field, event.target.value)}
    className="h-7 w-full min-w-max px-1.5 text-xs tabular-nums disabled:cursor-not-allowed md:text-xs"
  />
);

const RilComputedValue: React.FC<{
  row: RilRow;
  label: string;
  value: string | number;
}> = ({ row, label, value }) => (
  <output
    aria-label={`${label} ${row.day}`}
    className="block min-h-7 px-1 py-1.5 text-right text-xs tabular-nums"
  >
    {value || '-'}
  </output>
);

const RilSelectControl: React.FC<{
  row: RilRow;
  field: EditableRilField;
  label: string;
  options: ReadonlyArray<RilSelectOption>;
  onUpdate: (day: number, field: EditableRilField, value: string) => void;
}> = ({ row, field, label, options, onUpdate }) => {
  const currentValue = String(row[field] ?? '').trim();
  const selectOptions =
    currentValue && !options.some((option) => option.value === currentValue)
      ? [{ value: currentValue, label: currentValue, display: currentValue }, ...options]
      : options;

  return (
    <Select
      value={currentValue || EMPTY_SELECT_VALUE}
      onValueChange={(value) => onUpdate(row.day, field, value === EMPTY_SELECT_VALUE ? '' : value)}
      disabled={!canEditRilField(row, field)}
    >
      <SelectTrigger
        aria-label={`${label} ${row.day}`}
        className="h-7 w-full min-w-0 px-2 text-xs [contain:inline-size] disabled:cursor-not-allowed [&>svg]:size-3"
      >
        <SelectValue placeholder="-" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EMPTY_SELECT_VALUE}>-</SelectItem>
        {selectOptions.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.display ?? `${option.value} - ${option.label}`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

const normalizeMonthKey = (value: string): string => {
  try {
    return getRilMonthBounds(value).monthKey;
  } catch {
    return getCurrentRilMonthKey();
  }
};

const getLocale = (language: string | undefined) => (language?.startsWith('it') ? 'it' : 'en');

// Key an in-flight draft save by the sheet it targets so a reload can find and await it.
const draftSaveKey = (userId: string, monthKey: string) => `${userId}::${monthKey}`;

type RilValidationError = {
  key: 'ril.missingTimes' | 'ril.invalidTimes' | 'ril.missingTransfer';
  days: string;
};

const validateRilExport = (rows: RilRow[]): RilValidationError | null => {
  const missingTimes: number[] = [];
  const invalidTimes: number[] = [];
  const missingTransfer: number[] = [];
  for (const row of rows) {
    if (!row.date || isRilAbsenceRow(row)) continue;
    const entrance = row.entrance.trim();
    const exit = row.exit.trim();
    if (!isRequiredRilWorkday(row) && !entrance && !exit) continue;
    if (!entrance || !exit) missingTimes.push(row.day);
    else if (exit <= entrance || row.hoursDecimal <= 0) invalidTimes.push(row.day);
    if (!row.transfer.trim()) missingTransfer.push(row.day);
  }
  if (invalidTimes.length) return { key: 'ril.invalidTimes', days: invalidTimes.join(', ') };
  if (missingTimes.length) return { key: 'ril.missingTimes', days: missingTimes.join(', ') };
  if (missingTransfer.length) {
    return { key: 'ril.missingTransfer', days: missingTransfer.join(', ') };
  }
  return null;
};

type RilViewState = {
  monthKey: string;
  rows: RilRow[];
  isLoading: boolean;
  loadedContext: string | null;
  isExporting: boolean;
  draftStatus: RilDraftStatus;
  error: string | RilValidationError | null;
};

type RilViewAction =
  | { type: 'setMonthKey'; monthKey: string }
  | { type: 'loadStart' }
  | { type: 'loadSuccess'; context: string; rows: RilRow[] }
  | { type: 'loadError'; context: string; error: string; rows: RilRow[] }
  | { type: 'setRows'; rows: RilRow[] }
  | { type: 'updateRows'; updater: (rows: RilRow[]) => RilRow[] }
  | { type: 'validationFailed'; error: RilValidationError }
  | { type: 'draftSaveFinished'; rows: RilRow[]; ok: boolean; conflict?: boolean }
  | { type: 'setDraftStatus'; draftStatus: RilDraftStatus }
  | { type: 'exportStart' }
  | { type: 'exportDone'; error?: string };

const refreshRilValidation = (error: RilViewState['error'], rows: RilRow[]) =>
  error && typeof error !== 'string' ? validateRilExport(rows) : error;

const rilViewReducer = (state: RilViewState, action: RilViewAction): RilViewState => {
  switch (action.type) {
    case 'setMonthKey':
      return { ...state, monthKey: action.monthKey, isLoading: true, error: null };
    case 'loadStart':
      return { ...state, isLoading: true, error: null };
    case 'loadSuccess':
      return { ...state, rows: action.rows, isLoading: false, loadedContext: action.context };
    case 'loadError':
      return {
        ...state,
        rows: action.rows,
        isLoading: false,
        loadedContext: action.context,
        error: action.error,
      };
    case 'draftSaveFinished':
      // Only the current snapshot can update the save status and validation.
      if (state.isLoading || action.rows !== state.rows) return state;
      if (!action.ok) return { ...state, draftStatus: action.conflict ? 'conflict' : 'error' };
      return {
        ...state,
        draftStatus: 'saved',
        error: refreshRilValidation(state.error, action.rows),
      };
    case 'setRows':
      return { ...state, rows: action.rows, error: refreshRilValidation(state.error, action.rows) };
    case 'updateRows':
      return { ...state, rows: action.updater(state.rows) };
    case 'validationFailed':
      return { ...state, error: action.error };
    case 'setDraftStatus':
      return { ...state, draftStatus: action.draftStatus };
    case 'exportStart':
      return { ...state, isExporting: true, error: null };
    case 'exportDone':
      return { ...state, isExporting: false, error: action.error ?? state.error };
  }
};

const useRilController = ({
  currentUser,
  availableUsers,
  viewingUserId,
  onViewUserChange,
  settings,
  weekdayTransferDefaults,
}: RilViewProps) => {
  const { t, i18n } = useTranslation('timesheets');
  const canSave = useAction('timesheets.ril.save');
  const canDiscard = useAction('timesheets.ril.discard');
  const canExport = useAction('access.tables.export');
  const [state, dispatch] = useReducer(rilViewReducer, undefined, () => ({
    monthKey: getCurrentRilMonthKey(),
    rows: [],
    isLoading: true,
    loadedContext: null,
    isExporting: false,
    draftStatus: 'idle' as RilDraftStatus,
    error: null,
  }));
  const {
    monthKey,
    rows,
    isLoading: isLoadInFlight,
    loadedContext,
    isExporting,
    draftStatus,
    error,
  } = state;
  const generatedRowsRef = useRef<RilRow[]>([]);
  const projectCatalogRef = useRef<RilProjectReference[]>([]);
  const projectCatalogUserIdRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);
  // Mirror of the latest rows so the debounced save reads current state without re-arming on
  // every keystroke.
  const rowsRef = useRef<RilRow[]>([]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The (user, month) the currently displayed rows belong to. Lets the switch flush target the
  // sheet being left without making the flush depend on reactive values.
  const draftContextRef = useRef<{ userId: string; monthKey: string } | null>(null);
  // In-flight draft saves keyed by `${userId}::${monthKey}`, covering both the debounced autosave
  // and the flush fired when leaving a sheet. A reload awaits the matching context's save before its
  // draft GET so it can't hydrate stale rows behind an uncommitted PUT; handleReset chains its DELETE
  // after the current context's save so a late PUT can't resurrect a just-discarded draft. Lazily
  // created (initializer stays null) so it isn't reallocated on every render.
  const [intents] = useState(() => new EntryIntents());
  const versions = useRef(new Map<string, string>());
  const failed = useRef(
    new Map<
      string,
      {
        rows: ReturnType<typeof extractRilDraftRows>;
        changedDays: number[];
        reset: boolean;
        conflict: boolean;
      }
    >(),
  );
  const [resetting, setResetting] = useState(false);
  const pendingSavesRef = useRef<Map<string, Promise<unknown>> | null>(null);
  const changedDaysRef = useRef<Map<number, number> | null>(null);
  const changedDayRevisionRef = useRef(0);
  const getChangedDays = useCallback(() => {
    if (changedDaysRef.current === null) {
      changedDaysRef.current = new Map();
    }
    return changedDaysRef.current;
  }, []);
  // Gates autosave: stays false until a draft GET succeeds for the active (user, month) so a
  // failed load can't overwrite a draft we never saw, and hydration itself can't trigger a save.
  const draftSyncReadyRef = useRef(false);

  const effectiveUserId = viewingUserId || currentUser.id;
  const selectedUser = availableUsers.find((user) => user.id === effectiveUserId) ?? currentUser;
  const monthBounds = useMemo(() => getRilMonthBounds(normalizeMonthKey(monthKey)), [monthKey]);
  const draftMonthKey = monthBounds.monthKey;
  const loadContext = `${effectiveUserId}::${draftMonthKey}`;
  // A selected user or month can change before the loading effect starts. Treat rows as pending
  // until the reducer confirms they belong to the exact context currently shown in the controls.
  const isLoading = isLoadInFlight || loadedContext !== loadContext;
  const pagePending = usePagePending(isLoading, loadContext);
  const locale = getLocale(i18n.language);
  const defaultStartTime = settings.rilDefaultStartTime || DEFAULT_RIL_START_TIME;
  const defaultExitTime = settings.rilDefaultExitTime || DEFAULT_RIL_EXIT_TIME;
  const lunchBreakMinutes = settings.rilLunchBreakMinutes ?? 60;
  // The per-weekday default transfer is a personal preference, so it only applies to the user's
  // own RIL — not when a manager views someone else's sheet.
  const ownWeekdayTransferDefaults =
    effectiveUserId === currentUser.id ? weekdayTransferDefaults : undefined;
  const selectedMonthValue = String(monthBounds.month).padStart(2, '0');
  const selectedYearValue = String(monthBounds.year);
  const noteOptions = useMemo<RilSelectOption[]>(
    () =>
      normalizeRilNoteOptions(settings.rilNoteOptions).map((option) => ({
        ...option,
        display: `${option.value} - ${option.label}`,
      })),
    [settings.rilNoteOptions],
  );
  const transferOptionValues = useMemo(
    () => normalizeRilTransferOptions(settings.rilTransferOptions),
    [settings.rilTransferOptions],
  );
  const transferOptions = useMemo<RilSelectOption[]>(
    () =>
      transferOptionValues.map((value) => ({
        value,
        label: value,
        display: value,
      })),
    [transferOptionValues],
  );

  const monthOptions = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale === 'it' ? 'it-IT' : 'en-US', {
      month: 'long',
    });
    return Array.from({ length: 12 }, (_, index) => ({
      value: String(index + 1).padStart(2, '0'),
      label: formatter.format(new Date(RIL_MONTH_OPTION_DATE_YEAR, index, 1)),
    }));
  }, [locale]);

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>();
    for (let year = currentYear - 5; year <= currentYear + 1; year += 1) {
      years.add(year);
    }
    years.add(monthBounds.year);
    return Array.from(years).sort((a, b) => a - b);
  }, [monthBounds.year]);

  const updateSelectedMonth = (nextMonth: string) => {
    dispatch({ type: 'setMonthKey', monthKey: `${monthBounds.year}-${nextMonth}` });
  };

  const updateSelectedYear = (nextYear: string) => {
    dispatch({ type: 'setMonthKey', monthKey: `${nextYear}-${selectedMonthValue}` });
  };

  const generateRows = useCallback(
    (entries: TimeEntry[], catalogProjects: RilProjectReference[]) =>
      generateRilRows({
        year: monthBounds.year,
        month: monthBounds.month,
        entries,
        projects: catalogProjects,
        defaultStartTime,
        defaultExitTime,
        lunchBreakMinutes,
        locale,
        noteOptions: normalizeRilNoteOptions(settings.rilNoteOptions),
        transferOptions: transferOptionValues,
        weekdayTransferDefaults: ownWeekdayTransferDefaults,
      }),
    [
      locale,
      defaultStartTime,
      defaultExitTime,
      lunchBreakMinutes,
      monthBounds.month,
      monthBounds.year,
      settings.rilNoteOptions,
      transferOptionValues,
      ownWeekdayTransferDefaults,
    ],
  );

  // Record a save promise under its (user, month) key and auto-evict it once settled, so a later
  // reload of the same sheet can await an in-flight PUT before reading the draft back.
  const trackDraftSave = useCallback(
    (userId: string, monthKey: string, promise: Promise<unknown>) => {
      const key = draftSaveKey(userId, monthKey);
      // Allocate the map on first use only (the initializer stays null to avoid per-render churn).
      const saves = pendingSavesRef.current ?? new Map<string, Promise<unknown>>();
      pendingSavesRef.current = saves;
      saves.set(key, promise);
      void promise.finally(() => {
        if (saves.get(key) === promise) saves.delete(key);
      });
    },
    [],
  );

  // Serialize draft saves per (user, month): chain each PUT after any in-flight save to the same
  // sheet so two never overlap and an older write can't land last and clobber newer rows on the
  // server. Resolves to {ok} (never rejects) so fire-and-forget callers can't leak a rejection.
  const enqueueDraftSave = useCallback(
    (
      userId: string,
      monthKey: string,
      rows: ReturnType<typeof extractRilDraftRows>,
      changedDays: number[],
    ): Promise<{ ok: boolean; conflict?: boolean }> => {
      const prior = pendingSavesRef.current?.get(draftSaveKey(userId, monthKey));
      const run = (async (): Promise<{ ok: boolean; conflict?: boolean }> => {
        if (prior) {
          try {
            await prior;
          } catch {
            // A failed prior save shouldn't block this one — the latest rows still need persisting.
          }
        }
        try {
          const sheet = draftSaveKey(userId, monthKey);
          const version = versions.current.get(sheet) ?? 'empty';
          const key = intents.key(sheet, { rows, changedDays, version });
          const saved = await api.rilDrafts.save(monthKey, rows, userId, changedDays, {
            version,
            key,
          });
          versions.current.set(sheet, saved.version ?? 'empty');
          intents.acknowledge(sheet, key);
          failed.current.delete(sheet);
          return { ok: true };
        } catch (error) {
          const conflict = isConflict(error);
          failed.current.set(draftSaveKey(userId, monthKey), {
            rows,
            changedDays,
            conflict,
            reset: false,
          });
          return { ok: false, conflict };
        }
      })();
      trackDraftSave(userId, monthKey, run);
      return run;
    },
    [trackDraftSave, intents],
  );

  const loadMonthEntries = useCallback(async () => {
    // Switching sheets: flush a pending debounced save for the month we're leaving before its rows
    // get replaced. draftContextRef holds the outgoing (user, month); rowsRef still holds its rows
    // (the new load dispatches asynchronously below). This is not an effect cleanup, so it runs
    // synchronously on the switch path.
    const leaving = draftContextRef.current;
    if (leaving && saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      if (rowsRef.current.length) {
        // Snapshot the leaving sheet's rows now (rowsRef changes when the new sheet loads) and
        // enqueue a serialized save so a quick return awaits it and it can't overlap another save.
        void enqueueDraftSave(
          leaving.userId,
          leaving.monthKey,
          extractRilDraftRows(rowsRef.current),
          Array.from(getChangedDays().keys()),
        );
      }
    }
    draftContextRef.current = { userId: effectiveUserId, monthKey: draftMonthKey };
    changedDaysRef.current = new Map();
    const token = ++loadTokenRef.current;
    // Block autosave until this load's draft GET resolves (hydration must not trigger a save, and a
    // failed GET must not let us clobber a draft we never read).
    draftSyncReadyRef.current = false;
    dispatch({ type: 'loadStart' });
    try {
      const entriesPromise = (async () => {
        const nextEntries: TimeEntry[] = [];
        let cursor: string | null = null;
        let isStale = false;
        do {
          const page = await api.entries.listPage({
            userId: effectiveUserId,
            fromDate: monthBounds.fromDate,
            toDate: monthBounds.toDate,
            cursor,
            limit: 500,
            purpose: 'ril',
          });
          isStale = loadTokenRef.current !== token;
          if (isStale) {
            cursor = null;
          } else {
            nextEntries.push(...page.entries);
            cursor = page.nextCursor;
          }
        } while (cursor);
        return isStale ? null : nextEntries;
      })();
      // A failed draft GET must not abort the load (rows still render from timesheets) but it does
      // disable autosave so we never clobber a draft we couldn't read. First await any save still in
      // flight for this exact (user, month) — e.g. the flush fired when we last left this sheet — so
      // the GET reads committed rows instead of stale ones behind an uncommitted PUT.
      const pendingSave = pendingSavesRef.current?.get(
        draftSaveKey(effectiveUserId, draftMonthKey),
      );
      const draftPromise = (async () => {
        if (pendingSave) {
          try {
            await pendingSave;
          } catch {
            // A failed save shouldn't block the read; fall through and GET whatever is stored.
          }
        }
        return api.rilDrafts.get(draftMonthKey, effectiveUserId);
      })()
        .then((draft) => ({ ok: true as const, draft }))
        .catch(() => ({ ok: false as const, draft: null }));
      const projectCatalogPromise =
        projectCatalogUserIdRef.current === effectiveUserId
          ? Promise.resolve(projectCatalogRef.current)
          : api.projects.listRilCatalog(effectiveUserId);
      const [nextEntries, nextProjects, draftResult] = await Promise.all([
        entriesPromise,
        projectCatalogPromise,
        draftPromise,
      ]);
      if (loadTokenRef.current === token && nextEntries) {
        projectCatalogRef.current = nextProjects;
        projectCatalogUserIdRef.current = effectiveUserId;
        const baseRows = generateRows(nextEntries, nextProjects);
        generatedRowsRef.current = baseRows;
        if (draftResult.ok) {
          const sheet = draftSaveKey(effectiveUserId, draftMonthKey);
          const unsaved = failed.current.get(sheet);
          if (!unsaved) versions.current.set(sheet, draftResult.draft?.version ?? 'empty');
          else
            for (const day of unsaved.changedDays)
              getChangedDays().set(day, ++changedDayRevisionRef.current);
          const merged = applyRilDraftToRows(
            baseRows,
            unsaved?.rows ?? draftResult.draft?.rows,
            lunchBreakMinutes,
          );
          dispatch({ type: 'loadSuccess', context: loadContext, rows: merged });
          dispatch({
            type: 'setDraftStatus',
            draftStatus: unsaved?.conflict
              ? 'conflict'
              : unsaved
                ? 'error'
                : draftResult.draft?.updatedAt
                  ? 'saved'
                  : 'idle',
          });
          draftSyncReadyRef.current = true;
        } else {
          dispatch({ type: 'loadSuccess', context: loadContext, rows: baseRows });
          dispatch({ type: 'setDraftStatus', draftStatus: 'error' });
        }
      }
    } catch (err) {
      if (loadTokenRef.current === token) {
        generatedRowsRef.current = [];
        projectCatalogRef.current = [];
        projectCatalogUserIdRef.current = null;
        dispatch({
          type: 'loadError',
          context: loadContext,
          error: err instanceof Error ? err.message : 'Failed to load RIL data',
          rows: generateRows([], []),
        });
        dispatch({ type: 'setDraftStatus', draftStatus: 'idle' });
      }
    }
  }, [
    effectiveUserId,
    generateRows,
    monthBounds.fromDate,
    monthBounds.toDate,
    draftMonthKey,
    lunchBreakMinutes,
    enqueueDraftSave,
    getChangedDays,
    loadContext,
  ]);

  useEffect(() => {
    void loadMonthEntries();
  }, [loadMonthEntries]);

  // Keep the rows mirror current for the debounced save and the flush-on-switch cleanup.
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const totals = useMemo(() => calculateRilTotals(rows), [rows]);

  // Persist the current month's draft to the backend. Captures (user, month) from the closure so
  // a late-firing save still targets the right sheet.
  const flushDraftSave = useCallback(async () => {
    saveTimerRef.current = null;
    const rowsToSave = rowsRef.current;
    if (!rowsToSave.length) return;
    const changedDayEntries = Array.from(getChangedDays().entries());
    const changedDays = changedDayEntries.map(([day]) => day);
    // Enqueue a serialized save (chained after any in-flight PUT for this sheet) so overlapping
    // saves can't land out of order; the later edit always wins on the server.
    const { ok, conflict } = await enqueueDraftSave(
      effectiveUserId,
      draftMonthKey,
      extractRilDraftRows(rowsToSave),
      changedDays,
    );
    if (
      ok &&
      draftContextRef.current?.userId === effectiveUserId &&
      draftContextRef.current.monthKey === draftMonthKey
    ) {
      for (const [day, revision] of changedDayEntries) {
        const changedDays = getChangedDays();
        if (changedDays.get(day) === revision) changedDays.delete(day);
      }
    }
    dispatch({ type: 'draftSaveFinished', rows: rowsToSave, ok, conflict });
  }, [draftMonthKey, effectiveUserId, enqueueDraftSave, getChangedDays]);

  const scheduleDraftSave = useCallback(() => {
    if (!draftSyncReadyRef.current) return;
    dispatch({ type: 'setDraftStatus', draftStatus: 'saving' });
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void flushDraftSave();
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }, [flushDraftSave]);

  const handleReset = () => {
    if (!draftSyncReadyRef.current || resetting) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const sheet = draftSaveKey(effectiveUserId, draftMonthKey);
    const token = loadTokenRef.current;
    const snapshot = extractRilDraftRows(rowsRef.current);
    const changedDays = Array.from(getChangedDays().keys());
    const pending = pendingSavesRef.current?.get(sheet);
    setResetting(true);
    dispatch({ type: 'setDraftStatus', draftStatus: 'saving' });
    const removal = (async () => {
      if (pending) await pending;
      const version = versions.current.get(sheet) ?? 'empty';
      const key = intents.key(sheet, { reset: true, version });
      try {
        await api.rilDrafts.remove(draftMonthKey, effectiveUserId, { version, key });
        intents.acknowledge(sheet, key);
        failed.current.delete(sheet);
        return true;
      } catch (error) {
        failed.current.set(sheet, {
          rows: snapshot,
          changedDays,
          reset: true,
          conflict: isConflict(error),
        });
        return false;
      }
    })();
    trackDraftSave(effectiveUserId, draftMonthKey, removal);
    void removal.then((ok) => {
      setResetting(false);
      if (loadTokenRef.current !== token) return;
      if (ok) void loadMonthEntries();
      else
        dispatch({
          type: 'setDraftStatus',
          draftStatus: failed.current.get(sheet)?.conflict ? 'conflict' : 'error',
        });
    });
  };

  const updateRow = useCallback(
    (day: number, field: EditableRilField, value: string) => {
      if (!canSave) return;
      const generated = generatedRowsRef.current[day - 1];
      dispatch({
        type: 'updateRows',
        updater: (currentRows) =>
          currentRows.map((row) => {
            if (row.day !== day || !canEditRilField(row, field)) return row;

            const nextRow = { ...row, [field]: value };
            if (field === 'entrance' || field === 'exit' || isRilAbsenceRow(nextRow)) {
              return recomputeRilRow(nextRow, lunchBreakMinutes, generated);
            }
            return nextRow;
          }),
      });
      if (field === 'entrance' || field === 'exit') {
        getChangedDays().set(day, ++changedDayRevisionRef.current);
      }
      scheduleDraftSave();
    },
    [canSave, getChangedDays, lunchBreakMinutes, scheduleDraftSave],
  );

  const handleExport = async () => {
    const validationError = validateRilExport(rows);
    if (validationError) {
      dispatch({ type: 'validationFailed', error: validationError });
      return;
    }

    dispatch({ type: 'exportStart' });
    try {
      const { downloadRilWorkbook } = await import('../../utils/rilExport');
      await downloadRilWorkbook({
        rows,
        employeeName: selectedUser.name,
        companyName: settings.rilCompanyName || '',
        year: monthBounds.year,
        month: monthBounds.month,
        lunchBreakMinutes,
      });
    } catch (err) {
      dispatch({
        type: 'exportDone',
        error: err instanceof Error ? err.message : t('ril.exportFailed'),
      });
      return;
    } finally {
      dispatch({ type: 'exportDone' });
    }
  };

  const tableHeaders = [
    { key: 'entrance', label: t('ril.columns.entrance'), className: 'w-24 min-w-24' },
    { key: 'exit', label: t('ril.columns.exit'), className: 'w-24 min-w-24' },
    { key: 'hours', label: t('ril.columns.hours'), className: 'w-16 min-w-16 text-right' },
    { key: 'picap', label: t('ril.columns.picap'), className: 'w-16 min-w-16 text-right' },
    { key: 'notes', label: t('ril.columns.notes'), className: 'w-32 min-w-32' },
    { key: 'transfer', label: t('ril.columns.transfer'), className: 'w-40 min-w-40' },
    { key: 'code', label: t('ril.columns.code'), className: 'w-32 min-w-32' },
  ];

  const summaryRows = [
    { label: t('ril.summary.workedDays'), value: String(totals.workedDays) },
    { label: t('ril.summary.lunchWindow'), value: formatRilLunchWindow(lunchBreakMinutes) },
    { label: t('ril.summary.extraHours'), value: formatDecimal(totals.extraHours, 1) },
    { label: t('ril.summary.totalHours'), value: formatDecimal(totals.totalHours, 1) },
    { label: t('ril.summary.totalPicap'), value: formatDecimal(totals.totalPicap) },
  ];

  const getRowClassName = useCallback(
    (row: RilRow) =>
      !row.date
        ? 'bg-muted/30 text-muted-foreground hover:bg-muted/30'
        : row.isHoliday
          ? 'bg-amber-50/80 text-amber-950 hover:bg-amber-50 dark:bg-amber-950/30 dark:text-amber-100'
          : row.date && !row.isWorkday
            ? 'bg-zinc-900/85 text-zinc-100 hover:bg-zinc-900 has-aria-expanded:bg-zinc-900 dark:bg-zinc-900/80 dark:text-zinc-100'
            : 'hover:bg-muted/50',
    [],
  );

  return {
    availableUsers,
    currentUser,
    draftStatus,
    effectiveUserId,
    error: error && typeof error !== 'string' ? t(error.key, { days: error.days }) : error,
    getRowClassName,
    canSave,
    canDiscard,
    canExport,
    handleExport,
    handleReset,
    resetting,
    reloadDraft: () => {
      failed.current.delete(draftSaveKey(effectiveUserId, draftMonthKey));
      void loadMonthEntries();
    },
    retryDraft: () => {
      if (!draftSyncReadyRef.current) void loadMonthEntries();
      else if (failed.current.get(draftSaveKey(effectiveUserId, draftMonthKey))?.reset)
        handleReset();
      else void flushDraftSave();
    },
    isExporting,
    isLoading,
    pagePending,
    monthOptions,
    noteOptions,
    onViewUserChange,
    rows,
    selectedMonthValue,
    selectedYearValue,
    summaryRows,
    t,
    tableHeaders,
    transferOptions,
    updateRow,
    updateSelectedMonth,
    updateSelectedYear,
    yearOptions,
  };
};

type RilController = ReturnType<typeof useRilController>;

const RilView: React.FC<RilViewProps> = (props) => {
  const controller = useRilController(props);
  return <RilViewLayout controller={controller} />;
};

const RilViewLayout: React.FC<{ controller: RilController }> = ({ controller }) => (
  <div className="space-y-6">
    <RilHeader controller={controller} />
    {controller.error && <RilErrorMessage message={controller.error} />}
    {controller.pagePending ? (
      <div role="status" aria-label={controller.t('ril.loading')}>
        {controller.pagePending}
      </div>
    ) : controller.isLoading ? (
      <RilLoadingState controller={controller} />
    ) : (
      <fieldset disabled={!controller.canSave || controller.resetting} className="min-w-0">
        <RilDataTable controller={controller} />
      </fieldset>
    )}
  </div>
);

const RilLoadingState: React.FC<{ controller: RilController }> = ({ controller }) => (
  <div
    role="status"
    aria-label={controller.t('ril.loading')}
    className="flex min-h-64 items-center justify-center rounded-md border border-border bg-card text-sm text-muted-foreground"
  >
    <span className="inline-flex items-center gap-2">
      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
      {controller.t('ril.loading')}
    </span>
  </div>
);

const RilHeader: React.FC<{ controller: RilController }> = ({ controller }) => (
  <>
    <PageHeader title={controller.t('ril.title')} />
    <PageActionRow
      action={
        controller.canExport && (
          <Button
            type="button"
            onClick={controller.handleExport}
            disabled={controller.isLoading || controller.isExporting}
          >
            {controller.isExporting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Download />
            )}
            {controller.t('ril.exportExcel')}
          </Button>
        )
      }
    >
      {!controller.isLoading && <RilSummary controller={controller} />}
    </PageActionRow>
    <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <RilHeaderControls controller={controller} />
      <output aria-live="polite" className="block min-h-4 text-xs">
        <RilDraftStatusIndicator controller={controller} />
      </output>
    </div>
  </>
);

const RilDraftStatusIndicator: React.FC<{ controller: RilController }> = ({ controller }) => {
  if (controller.draftStatus === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-3 animate-spin" />
        {controller.t('ril.draft.saving')}
      </span>
    );
  }
  if (controller.draftStatus === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <Check aria-hidden="true" className="size-3 text-emerald-600 dark:text-emerald-400" />
        {controller.t('ril.draft.saved')}
      </span>
    );
  }
  if (controller.draftStatus === 'conflict')
    return (
      <span role="alert" className="inline-flex items-center gap-1.5 text-destructive">
        {controller.t('ril.draft.conflict')}
        <Button variant="outline" size="xs" type="button" onClick={controller.reloadDraft}>
          {controller.t('ril.draft.reload')}
        </Button>
      </span>
    );
  if (controller.draftStatus === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-destructive">
        <CircleAlert aria-hidden="true" className="size-3" />
        {controller.t('ril.draft.saveError')}
        <Button variant="outline" size="xs" type="button" onClick={controller.retryDraft}>
          {controller.t('ril.draft.retry')}
        </Button>
      </span>
    );
  }
  return null;
};

const RilHeaderControls: React.FC<{ controller: RilController }> = ({ controller }) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
    <Field className="min-w-48">
      <FieldLabel htmlFor="ril-user">{controller.t('ril.user')}</FieldLabel>
      <Select value={controller.effectiveUserId} onValueChange={controller.onViewUserChange}>
        <SelectTrigger id="ril-user" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {controller.availableUsers.map((user) => (
            <SelectItem key={user.id} value={user.id}>
              {user.name}
              {user.id === controller.currentUser.id ? ` (${controller.t('tracker.you')})` : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
    <Field className="min-w-40">
      <FieldLabel htmlFor="ril-month-select">{controller.t('ril.month')}</FieldLabel>
      <Select value={controller.selectedMonthValue} onValueChange={controller.updateSelectedMonth}>
        <SelectTrigger id="ril-month-select" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {controller.monthOptions.map((month) => (
              <SelectItem key={month.value} value={month.value}>
                {month.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
    <Field className="min-w-28">
      <FieldLabel htmlFor="ril-year-select">{controller.t('ril.year')}</FieldLabel>
      <Select value={controller.selectedYearValue} onValueChange={controller.updateSelectedYear}>
        <SelectTrigger id="ril-year-select" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {controller.yearOptions.map((year) => (
              <SelectItem key={year} value={String(year)}>
                {year}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
    {controller.canDiscard && (
      <Button
        type="button"
        variant="outline"
        onClick={controller.handleReset}
        disabled={controller.isLoading || controller.resetting}
      >
        <RotateCcw aria-hidden="true" />
        {controller.t('ril.reset')}
      </Button>
    )}
  </div>
);

const RilErrorMessage: React.FC<{ message: string }> = ({ message }) => (
  <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
    {message}
  </div>
);

const RilDataTable: React.FC<{ controller: RilController }> = ({ controller }) => (
  <div className="overflow-x-auto rounded-md border border-border">
    {/* Size columns around native time fields (including AM/PM), independent of select labels. */}
    <Table className="min-w-[49rem] text-xs">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead colSpan={2} className="h-8 w-16 min-w-16 px-2 text-center">
            {controller.t('ril.columns.day')}
          </TableHead>
          {controller.tableHeaders.map((header) => (
            <TableHead key={header.key} className={`h-8 px-2 ${header.className}`}>
              {header.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {controller.rows.map((row) => (
          <RilDataRow key={row.day} controller={controller} row={row} />
        ))}
      </TableBody>
    </Table>
  </div>
);

const RilDataRow: React.FC<{ controller: RilController; row: RilRow }> = ({ controller, row }) => (
  <TableRow className={controller.getRowClassName(row)}>
    <TableCell
      className={cn(
        'w-8 min-w-8 py-1 pr-1 pl-2 text-xs font-normal',
        row.isWorkday && 'text-muted-foreground',
      )}
    >
      {row.weekday || '-'}
    </TableCell>
    <TableCell className="w-8 min-w-8 py-1 pr-2 pl-1 text-right font-medium tabular-nums">
      {row.day}
    </TableCell>
    <TableCell className="w-24 min-w-24 px-2 py-1">
      <RilEditableInput
        row={row}
        field="entrance"
        label={controller.t('ril.columns.entrance')}
        onUpdate={controller.updateRow}
      />
    </TableCell>
    <TableCell className="w-24 min-w-24 px-2 py-1">
      <RilEditableInput
        row={row}
        field="exit"
        label={controller.t('ril.columns.exit')}
        onUpdate={controller.updateRow}
      />
    </TableCell>
    <TableCell className="w-16 min-w-16 px-2 py-1">
      <RilComputedValue row={row} label={controller.t('ril.columns.hours')} value={row.hours} />
    </TableCell>
    <TableCell className="w-16 min-w-16 px-2 py-1">
      <RilComputedValue
        row={row}
        label={controller.t('ril.columns.picap')}
        value={row.worked || row.picap > 0 ? row.picap : ''}
      />
    </TableCell>
    <TableCell className="w-32 min-w-32 px-2 py-1">
      <RilSelectControl
        row={row}
        field="notes"
        label={controller.t('ril.columns.notes')}
        options={controller.noteOptions}
        onUpdate={controller.updateRow}
      />
    </TableCell>
    <TableCell className="w-40 min-w-40 px-2 py-1">
      <RilSelectControl
        row={row}
        field="transfer"
        label={controller.t('ril.columns.transfer')}
        options={controller.transferOptions}
        onUpdate={controller.updateRow}
      />
    </TableCell>
    <TableCell className="w-32 min-w-32 px-2 py-1">
      <RilSelectControl
        row={row}
        field="code"
        label={controller.t('ril.columns.code')}
        options={RIL_CODE_OPTIONS}
        onUpdate={controller.updateRow}
      />
    </TableCell>
  </TableRow>
);

const RilSummary: React.FC<{ controller: RilController }> = ({ controller }) => (
  <dl
    aria-label={controller.t('ril.summary.title')}
    className="flex min-w-0 flex-wrap gap-x-6 gap-y-1"
  >
    {controller.summaryRows.map((row) => (
      <div key={row.label} className="whitespace-nowrap">
        <dt className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          {row.label}
        </dt>
        <dd className="text-lg font-black text-praetor tabular-nums">
          <output aria-label={row.label}>{row.value}</output>
        </dd>
      </div>
    ))}
  </dl>
);

export default RilView;
