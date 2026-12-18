import {
  AlertCircle,
  CalendarDays,
  Check,
  CircleHelp,
  Contrast,
  Globe,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  type LucideIcon,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { siModelcontextprotocol } from 'simple-icons';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import praetorFaviconUrl from '../praetor-favicon.png';
import type {
  CreatedMcpToken,
  McpToken,
  McpTokenScope,
  PersonalAccessToken,
  RilWeekday,
  RilWeekdayTransferDefaults,
  Settings,
} from '../services/api';
import type { UserAuthMethod } from '../types';
import { applyLanguagePreference } from '../utils/language';
import { isTablePageSize, TABLE_PAGE_SIZES } from '../utils/tablePageSize';
import { applyTheme, getTheme, THEMES, type Theme } from '../utils/theme';

export interface UserSettingsProps {
  settings: Settings;
  loginEmail?: string;
  authMethod?: UserAuthMethod;
  authProviderName?: string | null;
  isLoading?: boolean;
  // Available RIL "Trasferta" values (from general settings). Empty hides the RIL tab — e.g. for
  // users without RIL access or when no options are configured.
  rilTransferOptions?: string[];
  selectedTab?: UserSettingsTab;
  onSelectedTabChange?: (tab: UserSettingsTab) => void;
  onUpdate: (updates: Partial<Settings>) => void | Promise<void>;
  onUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onListMcpTokens: () => Promise<McpToken[]>;
  onCreateMcpToken: (name: string, scope: McpTokenScope) => Promise<CreatedMcpToken>;
  onRevokeMcpToken: (id: string) => Promise<unknown>;
  onGetPersonalAccessToken: () => Promise<PersonalAccessToken>;
  onRenewPersonalAccessToken: () => Promise<PersonalAccessToken>;
}

type LanguagePreference = NonNullable<Settings['language']>;
const USE_TABLE_DEFAULT = 'table-default';
type ThemeSwatchVariant = 'default' | 'praetor';

const THEME_OPTION_META: Record<
  Theme,
  {
    swatchClassName: string;
    Icon?: LucideIcon;
    swatchVariant: ThemeSwatchVariant;
  }
> = {
  light: {
    swatchClassName:
      'bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-praetor',
    Icon: Sun,
    swatchVariant: 'default',
  },
  dark: {
    swatchClassName:
      'bg-zinc-900 border border-zinc-700 shadow-sm flex items-center justify-center text-white',
    Icon: Moon,
    swatchVariant: 'default',
  },
  zebra: {
    swatchClassName:
      'bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-praetor',
    Icon: Contrast,
    swatchVariant: 'default',
  },
  praetor: {
    swatchClassName: 'bg-white border border-zinc-200 shadow-sm flex items-center justify-center',
    swatchVariant: 'praetor',
  },
  auto: {
    swatchClassName:
      'bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-praetor',
    Icon: SunMoon,
    swatchVariant: 'default',
  },
};

const ThemeSwatchContent: React.FC<{ option: (typeof THEME_OPTION_META)[Theme] }> = ({
  option,
}) => {
  if (option.swatchVariant === 'praetor') {
    return <img src={praetorFaviconUrl} alt="" className="size-12 max-w-none object-cover" />;
  }

  const Icon = option.Icon;
  return Icon ? <Icon aria-hidden="true" className="size-4" strokeWidth={2.25} /> : null;
};

const McpRevokeIcon: React.FC<{ isRevoking: boolean }> = ({ isRevoking }) =>
  isRevoking ? (
    <i className="fa-solid fa-circle-notch fa-spin"></i>
  ) : (
    <Trash2 aria-hidden="true" className="size-3.5" />
  );

const mcpTokenDateFormatter = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const formatMcpTokenDate = (value: number | null) => {
  if (!value) return 'Never';
  return mcpTokenDateFormatter.format(new Date(value));
};

const getMcpEndpointUrl = () => {
  if (typeof window === 'undefined') return '/api/mcp';
  const origin = window.location.origin;
  if (!origin || origin === 'null') return '/api/mcp';
  try {
    return new URL('/api/mcp', origin).toString();
  } catch {
    return '/api/mcp';
  }
};

const McpIcon = ({ className }: { className?: string }) => (
  <svg aria-hidden="true" className={className} role="img" viewBox="0 0 24 24" fill="currentColor">
    <path d={siModelcontextprotocol.path} />
  </svg>
);

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: LanguagePreference;
  icon: React.ReactNode;
  titleKey: string;
  descriptionKey: string;
}> = [
  {
    value: 'auto',
    icon: <Globe aria-hidden="true" className="size-5" />,
    titleKey: 'language.auto',
    descriptionKey: 'language.autoDesc',
  },
  {
    value: 'en',
    icon: <span aria-hidden="true" className="fi fi-gb text-xl" />,
    titleKey: 'language.english',
    descriptionKey: 'language.englishDesc',
  },
  {
    value: 'it',
    icon: <span aria-hidden="true" className="fi fi-it text-xl" />,
    titleKey: 'language.italian',
    descriptionKey: 'language.italianDesc',
  },
];

// Stable empty default for the optional rilTransferOptions prop — a fresh `[]` literal as the
// default would change identity each render and defeat downstream memoization.
const EMPTY_RIL_TRANSFER_OPTIONS: string[] = [];

// Radix Select forbids an empty-string item value, so "no default" gets a sentinel.
const RIL_NONE_TRANSFER_VALUE = '__none__';
// Ordered weekday keys (match the stored preference). Labels are derived per-locale at render.
const RIL_WEEKDAY_KEYS: readonly RilWeekday[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
];

export type UserSettingsTab =
  | 'profile'
  | 'appearance'
  | 'language'
  | 'preferences'
  | 'security'
  | 'mcp'
  | 'ril';

const SETTINGS_SECTIONS = [
  { tab: 'profile', namespace: 'userProfile', Icon: User },
  { tab: 'appearance', namespace: 'appearance', Icon: Palette },
  { tab: 'language', namespace: 'language', Icon: Languages },
  { tab: 'preferences', namespace: 'preferences', Icon: SlidersHorizontal },
  { tab: 'security', namespace: 'security', Icon: Lock },
  { tab: 'mcp', namespace: 'mcp', Icon: McpIcon },
  { tab: 'ril', namespace: 'ril', Icon: CalendarDays },
] as const;

const normalizeSettingsSearch = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

type StateUpdate<T> = T | ((prev: T) => T);

type UserSettingsState = {
  fullName: string;
  email: string;
  language: LanguagePreference;
  currentTheme: Theme;
  activeTab: UserSettingsTab;
  rilWeekdayTransferDefaults: RilWeekdayTransferDefaults;
  isSaving: boolean;
  isSaved: boolean;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  isSavingPassword: boolean;
  passwordError: string;
  passwordSuccess: boolean;
  mcpTokens: McpToken[];
  mcpTokenName: string;
  mcpTokenScope: McpTokenScope;
  rawMcpToken: string;
  mcpError: string;
  isLoadingMcpTokens: boolean;
  isCreatingMcpToken: boolean;
  revokingMcpTokenId: string | null;
  personalAccessToken: PersonalAccessToken | null;
  isLoadingToken: boolean;
  isRenewingToken: boolean;
  tokenError: string;
};

type UserSettingsStateValue = UserSettingsState[keyof UserSettingsState];
type UserSettingsStateUpdater = StateUpdate<UserSettingsStateValue>;

type UserSettingsAction =
  | {
      type: 'setField';
      field: keyof UserSettingsState;
      update: UserSettingsStateUpdater;
    }
  | { type: 'patch'; values: Partial<UserSettingsState> };

const resolveStateUpdate = <T,>(current: T, update: StateUpdate<T>): T =>
  typeof update === 'function' ? (update as (prev: T) => T)(current) : update;

const createUserSettingsInitialState = (settings: Settings): UserSettingsState => ({
  fullName: settings.fullName,
  email: settings.email,
  language: settings.language || 'auto',
  currentTheme: getTheme(),
  activeTab: 'profile',
  rilWeekdayTransferDefaults: settings.rilWeekdayTransferDefaults ?? {},
  isSaving: false,
  isSaved: false,
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
  isSavingPassword: false,
  passwordError: '',
  passwordSuccess: false,
  mcpTokens: [],
  mcpTokenName: '',
  mcpTokenScope: 'full',
  rawMcpToken: '',
  mcpError: '',
  isLoadingMcpTokens: false,
  isCreatingMcpToken: false,
  revokingMcpTokenId: null,
  personalAccessToken: null,
  isLoadingToken: false,
  isRenewingToken: false,
  tokenError: '',
});

const userSettingsReducer = (
  state: UserSettingsState,
  action: UserSettingsAction,
): UserSettingsState => {
  switch (action.type) {
    case 'setField':
      return {
        ...state,
        [action.field]: resolveStateUpdate(
          state[action.field],
          action.update as StateUpdate<(typeof state)[typeof action.field]>,
        ),
      };
    case 'patch':
      return { ...state, ...action.values };
  }
};

const useUserSettingsController = ({
  settings,
  loginEmail,
  authMethod = 'local',
  authProviderName = null,
  rilTransferOptions = EMPTY_RIL_TRANSFER_OPTIONS,
  selectedTab,
  onSelectedTabChange,
  onUpdate,
  onUpdatePassword,
  onListMcpTokens,
  onCreateMcpToken,
  onRevokeMcpToken,
  onGetPersonalAccessToken,
  onRenewPersonalAccessToken,
}: UserSettingsProps) => {
  const { t, i18n } = useTranslation(['settings', 'common']);
  const [isSavingRowsPerPage, setIsSavingRowsPerPage] = useState(false);
  const translateRef = useRef(t);
  const isLocalAuth = authMethod === 'local';
  const identityProviderLabel = isLocalAuth
    ? ''
    : authProviderName || t(`settings:identityProviders.${authMethod}`);

  const [userSettingsState, dispatchUserSettings] = useReducer(
    userSettingsReducer,
    settings,
    createUserSettingsInitialState,
  );
  const setUserSettingsField = useCallback(
    <K extends keyof UserSettingsState>(field: K, update: StateUpdate<UserSettingsState[K]>) => {
      dispatchUserSettings({ type: 'setField', field, update: update as UserSettingsStateUpdater });
    },
    [],
  );
  const {
    fullName,
    email,
    language,
    currentTheme,
    activeTab: internalActiveTab,
    rilWeekdayTransferDefaults,
    isSaving,
    isSaved,
    currentPassword,
    newPassword,
    confirmPassword,
    isSavingPassword,
    passwordError,
    passwordSuccess,
    mcpTokens,
    mcpTokenName,
    mcpTokenScope,
    rawMcpToken,
    mcpError,
    isLoadingMcpTokens,
    isCreatingMcpToken,
    revokingMcpTokenId,
    personalAccessToken,
    isLoadingToken,
    isRenewingToken,
    tokenError,
  } = userSettingsState;
  const activeTab = selectedTab ?? internalActiveTab;
  const setFullName = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('fullName', update),
    [setUserSettingsField],
  );
  const setEmail = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('email', update),
    [setUserSettingsField],
  );
  const setLanguage = useCallback(
    (update: StateUpdate<LanguagePreference>) => setUserSettingsField('language', update),
    [setUserSettingsField],
  );
  const setCurrentTheme = useCallback(
    (update: StateUpdate<Theme>) => setUserSettingsField('currentTheme', update),
    [setUserSettingsField],
  );
  const setActiveTab = useCallback(
    (update: StateUpdate<UserSettingsTab>) => setUserSettingsField('activeTab', update),
    [setUserSettingsField],
  );
  const setRilWeekdayTransferDefaults = useCallback(
    (update: StateUpdate<RilWeekdayTransferDefaults>) =>
      setUserSettingsField('rilWeekdayTransferDefaults', update),
    [setUserSettingsField],
  );
  const setIsSaving = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isSaving', update),
    [setUserSettingsField],
  );
  const setIsSaved = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isSaved', update),
    [setUserSettingsField],
  );
  const setCurrentPassword = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('currentPassword', update),
    [setUserSettingsField],
  );
  const setNewPassword = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('newPassword', update),
    [setUserSettingsField],
  );
  const setConfirmPassword = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('confirmPassword', update),
    [setUserSettingsField],
  );
  const setIsSavingPassword = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isSavingPassword', update),
    [setUserSettingsField],
  );
  const setPasswordError = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('passwordError', update),
    [setUserSettingsField],
  );
  const setPasswordSuccess = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('passwordSuccess', update),
    [setUserSettingsField],
  );
  const setMcpTokens = useCallback(
    (update: StateUpdate<McpToken[]>) => setUserSettingsField('mcpTokens', update),
    [setUserSettingsField],
  );
  const setMcpTokenName = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('mcpTokenName', update),
    [setUserSettingsField],
  );
  const setMcpTokenScope = useCallback(
    (update: StateUpdate<McpTokenScope>) => setUserSettingsField('mcpTokenScope', update),
    [setUserSettingsField],
  );
  const setRawMcpToken = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('rawMcpToken', update),
    [setUserSettingsField],
  );
  const setMcpError = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('mcpError', update),
    [setUserSettingsField],
  );
  const setIsLoadingMcpTokens = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isLoadingMcpTokens', update),
    [setUserSettingsField],
  );
  const setIsCreatingMcpToken = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isCreatingMcpToken', update),
    [setUserSettingsField],
  );
  const setRevokingMcpTokenId = useCallback(
    (update: StateUpdate<string | null>) => setUserSettingsField('revokingMcpTokenId', update),
    [setUserSettingsField],
  );
  const setPersonalAccessToken = useCallback(
    (update: StateUpdate<PersonalAccessToken | null>) =>
      setUserSettingsField('personalAccessToken', update),
    [setUserSettingsField],
  );
  const setIsLoadingToken = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isLoadingToken', update),
    [setUserSettingsField],
  );
  const setIsRenewingToken = useCallback(
    (update: StateUpdate<boolean>) => setUserSettingsField('isRenewingToken', update),
    [setUserSettingsField],
  );
  const setTokenError = useCallback(
    (update: StateUpdate<string>) => setUserSettingsField('tokenError', update),
    [setUserSettingsField],
  );
  const showRilPreferences = rilTransferOptions.length > 0;
  // Tail of the weekday-default save chain: each update waits for the previous one so two quick
  // edits can't land out of order and overwrite the server with a stale map.
  const rilWeekdaySaveRef = useRef<Promise<unknown> | null>(null);
  // Synchronous mirror of the weekday defaults. A queued save reads this at send time (not a map
  // captured before the prior save settled), so a write chained behind a failed save won't re-send
  // a value the UI already rolled back.
  const rilWeekdayMapRef = useRef<RilWeekdayTransferDefaults>(rilWeekdayTransferDefaults);
  const rilWeekdayDefs = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(i18n.language?.startsWith('it') ? 'it-IT' : 'en-US', {
      weekday: 'long',
    });
    // 2024-01-01 is a Monday, so +0..+4 yields Monday..Friday in the active locale.
    return RIL_WEEKDAY_KEYS.map((key, index) => {
      const label = formatter.format(new Date(2024, 0, 1 + index));
      return { key, label: label.charAt(0).toUpperCase() + label.slice(1) };
    });
  }, [i18n.language]);
  const mcpEndpointUrl = useMemo(getMcpEndpointUrl, []);
  const mcpSetupPrompt = useMemo(
    () =>
      [
        'Configure Praetor as a remote MCP server for this AI agent.',
        '',
        `MCP server URL: ${mcpEndpointUrl}`,
        `Authorization bearer token: ${rawMcpToken || '<paste your Praetor MCP token here>'}`,
        'Transport: Streamable HTTP',
        'Server name: praetor',
        '',
        'Use the bearer token only for the MCP server connection. Do not send it in chat messages, logs, or tool arguments.',
        'After configuring the server, initialize the MCP connection and list tools to verify that Praetor is available.',
      ].join('\n'),
    [mcpEndpointUrl, rawMcpToken],
  );

  const tokenLoadInFlightRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  useEffect(() => {
    if (activeTab !== 'security' || personalAccessToken || tokenLoadInFlightRef.current) return;

    const loadToken = async () => {
      tokenLoadInFlightRef.current = true;
      setIsLoadingToken(true);
      setTokenError('');
      try {
        const tokenMetadata = await onGetPersonalAccessToken();
        if (isMountedRef.current) setPersonalAccessToken(tokenMetadata);
      } catch (err: unknown) {
        console.error('Failed to load personal access token:', err);
        if (isMountedRef.current) {
          setTokenError((err as Error).message || translateRef.current('security.tokenLoadFailed'));
        }
      } finally {
        tokenLoadInFlightRef.current = false;
        if (isMountedRef.current) setIsLoadingToken(false);
      }
    };

    void loadToken();
  }, [
    activeTab,
    onGetPersonalAccessToken,
    personalAccessToken,
    setIsLoadingToken,
    setPersonalAccessToken,
    setTokenError,
  ]);

  const handleThemeChange = (theme: Theme) => {
    if (theme === currentTheme) return;
    setCurrentTheme(theme);
    applyTheme(theme);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    // Profile fields are mastered by the identity provider for non-local users.
    if (!isLocalAuth) return;
    // Prevent double-submission when the user mashes Enter / clicks Save twice
    // in quick succession — `onUpdate` is async and a second call would race.
    if (isSaving) return;
    setIsSaving(true);
    try {
      await onUpdate({
        fullName,
        email,
        language,
      });
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    } catch (err) {
      console.error('Failed to save settings:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLanguageChange = async (lang: LanguagePreference) => {
    if (lang === language) return;
    const previousLang = language;
    applyLanguagePreference(lang);
    setLanguage(lang);
    try {
      // Send only the language so this still works for non-local users
      // (the backend rejects fullName/email updates for them).
      await onUpdate({ language: lang });
    } catch (err) {
      console.error('Failed to update language:', err);
      // Roll the optimistic update back so the user can retry the same option.
      applyLanguagePreference(previousLang);
      setLanguage(previousLang);
    }
  };

  const handleRowsPerPageChange = async (value: string) => {
    const size = value === USE_TABLE_DEFAULT ? null : Number(value);
    if (isSavingRowsPerPage || (size !== null && !isTablePageSize(size))) return;
    setIsSavingRowsPerPage(true);
    try {
      await onUpdate({ defaultTableRowsPerPage: size });
    } catch {
      // The settings handler reports the error and the select retains the saved value.
    } finally {
      setIsSavingRowsPerPage(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess(false);

    if (newPassword !== confirmPassword) {
      setPasswordError(t('password.passwordsDoNotMatch'));
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError(t('password.sameAsCurrent'));
      return;
    }

    if (!newPassword.trim() || newPassword.length > 128) {
      setPasswordError(t('common:validation.passwordLength'));
      return;
    }

    setIsSavingPassword(true);
    try {
      await onUpdatePassword(currentPassword, newPassword);
      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setPasswordSuccess(false), 3000);
    } catch (err: unknown) {
      console.error('Failed to update password:', err);
      setPasswordError((err as Error).message || 'Failed to update password');
    } finally {
      setIsSavingPassword(false);
    }
  };

  const loadMcpTokens = useCallback(async () => {
    setIsLoadingMcpTokens(true);
    setMcpError('');
    try {
      setMcpTokens(await onListMcpTokens());
    } catch (err) {
      console.error('Failed to load MCP tokens:', err);
      setMcpError(translateRef.current('mcp.loadFailed'));
    } finally {
      setIsLoadingMcpTokens(false);
    }
  }, [onListMcpTokens, setIsLoadingMcpTokens, setMcpError, setMcpTokens]);

  const handleTabChange = useCallback(
    (tab: UserSettingsTab) => {
      if (selectedTab === undefined) setActiveTab(tab);
      onSelectedTabChange?.(tab);
      if (tab === 'mcp') void loadMcpTokens();
    },
    [loadMcpTokens, onSelectedTabChange, selectedTab, setActiveTab],
  );

  // Persist the per-weekday default optimistically (same UX as the language picker): apply
  // locally, push to the backend, and roll back on failure.
  const handleWeekdayTransferChange = (day: RilWeekday, value: string) => {
    const previousValue = rilWeekdayMapRef.current[day];
    const next = { ...rilWeekdayMapRef.current };
    if (value === RIL_NONE_TRANSFER_VALUE) delete next[day];
    else next[day] = value;
    rilWeekdayMapRef.current = next;
    setRilWeekdayTransferDefaults(next);
    // Serialize the save behind any in-flight one so two quick edits can't complete out of order
    // and overwrite the server with a stale map. The PUT reads the live map at send time, so the
    // last edit wins and a write queued behind a failed save drops the rolled-back day.
    const prior = rilWeekdaySaveRef.current;
    const run = (async () => {
      if (prior) {
        try {
          await prior;
        } catch {
          // A failed prior save shouldn't block this one.
        }
      }
      try {
        await onUpdate({ rilWeekdayTransferDefaults: rilWeekdayMapRef.current });
      } catch (err) {
        console.error('Failed to update RIL transfer defaults:', err);
        // Roll back only this day (in the live map and rendered state) before this run settles, so
        // the next queued save reads the reverted map and won't re-send the failed value. Other
        // weekday edits are preserved.
        const reverted = { ...rilWeekdayMapRef.current };
        if (previousValue === undefined) delete reverted[day];
        else reverted[day] = previousValue;
        rilWeekdayMapRef.current = reverted;
        setRilWeekdayTransferDefaults(reverted);
      }
    })();
    rilWeekdaySaveRef.current = run;
    void run.finally(() => {
      if (rilWeekdaySaveRef.current === run) rilWeekdaySaveRef.current = null;
    });
  };

  const handleCreateMcpToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = mcpTokenName.trim();
    if (!name) return;
    setIsCreatingMcpToken(true);
    setMcpError('');
    setRawMcpToken('');
    try {
      const created = await onCreateMcpToken(name, mcpTokenScope);
      setMcpTokens((prev) => [created.token, ...prev]);
      setRawMcpToken(created.rawToken);
      setMcpTokenName('');
      setMcpTokenScope('full');
    } catch (err) {
      console.error('Failed to create MCP token:', err);
      setMcpError(t('mcp.createFailed'));
    } finally {
      setIsCreatingMcpToken(false);
    }
  };

  const handleRevokeMcpToken = async (id: string) => {
    setRevokingMcpTokenId(id);
    setMcpError('');
    try {
      await onRevokeMcpToken(id);
      setMcpTokens((prev) => prev.filter((token) => token.id !== id));
    } catch (err) {
      console.error('Failed to revoke MCP token:', err);
      setMcpError(t('mcp.revokeFailed'));
    } finally {
      setRevokingMcpTokenId(null);
    }
  };

  const handleRenewPersonalAccessToken = async () => {
    setIsRenewingToken(true);
    setTokenError('');
    try {
      const renewed = await onRenewPersonalAccessToken();
      setPersonalAccessToken(renewed);
    } catch (err: unknown) {
      console.error('Failed to renew personal access token:', err);
      setTokenError((err as Error).message || t('security.tokenRenewFailed'));
    } finally {
      setIsRenewingToken(false);
    }
  };

  const formatPersonalAccessTokenDate = (value: string | null) =>
    value ? new Date(value).toLocaleString() : t('security.neverUsed');

  const tokenDisplayValue = personalAccessToken
    ? (personalAccessToken.token ?? `${personalAccessToken.tokenPrefix}********`)
    : '';

  const hasChanges =
    fullName !== settings.fullName ||
    email !== settings.email ||
    language !== (settings.language || 'auto');

  return {
    activeTab,
    authMethod,
    loginEmail,
    confirmPassword,
    currentPassword,
    currentTheme,
    defaultTableRowsPerPage: settings.defaultTableRowsPerPage,
    email,
    formatPersonalAccessTokenDate,
    fullName,
    handleCreateMcpToken,
    handleLanguageChange,
    handlePasswordUpdate,
    handleRenewPersonalAccessToken,
    handleRevokeMcpToken,
    handleRowsPerPageChange,
    handleSave,
    handleTabChange,
    handleThemeChange,
    handleWeekdayTransferChange,
    hasChanges,
    identityProviderLabel,
    isCreatingMcpToken,
    isLoadingMcpTokens,
    isLoadingToken,
    isLocalAuth,
    isRenewingToken,
    isSaved,
    isSaving,
    isSavingPassword,
    isSavingRowsPerPage,
    language,
    mcpEndpointUrl,
    mcpError,
    mcpSetupPrompt,
    mcpTokenName,
    mcpTokenScope,
    mcpTokens,
    newPassword,
    passwordError,
    passwordSuccess,
    personalAccessToken,
    rawMcpToken,
    revokingMcpTokenId,
    rilTransferOptions,
    rilWeekdayDefs,
    rilWeekdayTransferDefaults,
    setConfirmPassword,
    setCurrentPassword,
    setEmail,
    setFullName,
    setMcpTokenName,
    setMcpTokenScope,
    setNewPassword,
    setTokenError,
    showRilPreferences,
    t,
    tokenDisplayValue,
    tokenError,
  };
};

type UserSettingsController = ReturnType<typeof useUserSettingsController>;

const LoadedUserSettings: React.FC<UserSettingsProps> = (props) => {
  const controller = useUserSettingsController(props);
  return (
    <div className="grid min-h-0 content-start overflow-y-auto md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
      <UserSettingsNavigation controller={controller} />
      <div key={controller.activeTab} className="min-w-0 p-3 sm:p-6 md:overflow-y-auto">
        <UserSettingsActivePanel controller={controller} />
      </div>
    </div>
  );
};

const UserSettingsLoading: React.FC = () => {
  const { t } = useTranslation('common');
  return (
    <div role="status" className="flex items-center justify-center py-20">
      <div className="text-center">
        <Loader2 aria-hidden="true" className="mx-auto mb-3 size-7 animate-spin text-primary" />
        <p className="font-medium text-muted-foreground">{t('common:states.loading')}</p>
      </div>
    </div>
  );
};

type UserSettingsDialogProps = UserSettingsProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: React.ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
};

const UserSettingsDialog: React.FC<UserSettingsDialogProps> = ({
  open,
  onOpenChange,
  onCloseAutoFocus,
  ...props
}) => {
  const { t } = useTranslation('settings');
  const titleRef = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          if (!titleRef.current) return;
          event.preventDefault();
          titleRef.current.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        className="shadcn-theme-bridge grid h-[min(43rem,calc(100dvh-1rem))] max-w-[calc(100%-1rem)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 data-[state=closed]:animate-none sm:max-w-[min(62rem,calc(100%-2rem))]"
      >
        <DialogHeader className="relative gap-1 border-b border-border px-4 py-4 pr-14 text-left sm:px-6 sm:pr-14">
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('dialog.close')}
              className="absolute top-3 right-3"
            >
              <X aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogHeader>
        {props.isLoading ? <UserSettingsLoading /> : <LoadedUserSettings {...props} />}
      </DialogContent>
    </Dialog>
  );
};

const UserSettingsNavigation: React.FC<{ controller: UserSettingsController }> = ({
  controller: { activeTab, handleTabChange, showRilPreferences, t },
}) => {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const terms = normalizeSettingsSearch(query).trim().split(/\s+/).filter(Boolean);
  const sections = SETTINGS_SECTIONS.filter(({ tab, namespace }) => {
    if (tab === 'ril' && !showRilPreferences) return false;
    if (!terms.length) return true;
    const searchText = normalizeSettingsSearch(
      `${t(`${namespace}.title`)} ${t(`dialog.searchTerms.${tab}`)}`,
    );
    return terms.every((term) => searchText.includes(term));
  });

  return (
    <nav
      aria-label={t('dialog.sections')}
      className="min-w-0 border-b border-border bg-muted/30 p-3 md:overflow-y-auto md:border-r md:border-b-0 md:p-4"
    >
      <InputGroup className="mb-3 bg-background">
        <InputGroupInput
          ref={searchRef}
          type="search"
          aria-label={t('dialog.search')}
          placeholder={t('dialog.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="[&::-webkit-search-cancel-button]:appearance-none"
        />
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        {query && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-sm"
              aria-label={t('dialog.clearSearch')}
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {sections.length > 0 ? (
        <ul className="grid grid-cols-2 gap-1 md:grid-cols-1">
          {sections.map(({ tab, namespace, Icon }) => (
            <li key={tab} className="min-w-0">
              <Button
                type="button"
                variant="ghost"
                aria-current={activeTab === tab ? 'true' : undefined}
                onClick={() => handleTabChange(tab)}
                className="h-auto min-h-9 w-full justify-start whitespace-normal break-words text-left font-normal aria-[current=true]:bg-accent aria-[current=true]:font-semibold aria-[current=true]:text-accent-foreground"
              >
                <Icon className="size-4" />
                {t(`${namespace}.title`)}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="px-2 py-1 text-sm text-muted-foreground">
          {t('dialog.noResults')}
        </p>
      )}
    </nav>
  );
};

const UserSettingsActivePanel: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => {
  if (controller.activeTab === 'profile') return <ProfileSettingsPanel controller={controller} />;
  if (controller.activeTab === 'appearance') {
    return <AppearanceSettingsPanel controller={controller} />;
  }
  if (controller.activeTab === 'language') return <LanguageSettingsPanel controller={controller} />;
  if (controller.activeTab === 'preferences') {
    return <PreferencesSettingsPanel controller={controller} />;
  }
  if (controller.activeTab === 'security') return <SecuritySettingsPanel controller={controller} />;
  if (controller.activeTab === 'mcp') return <McpSettingsPanel controller={controller} />;
  if (controller.activeTab === 'ril' && controller.showRilPreferences) {
    return <RilSettingsPanel controller={controller} />;
  }
  return null;
};

const PreferencesSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => {
  const { defaultTableRowsPerPage, handleRowsPerPageChange, isSavingRowsPerPage, t } = controller;

  return (
    <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <SlidersHorizontal aria-hidden="true" className="size-4 text-praetor" />
          {t('preferences.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-6">
        <Field className="max-w-sm">
          <FieldLabel htmlFor="default-table-rows-per-page">
            {t('preferences.defaultRowsPerPage')}
          </FieldLabel>
          <Select
            value={defaultTableRowsPerPage?.toString() ?? USE_TABLE_DEFAULT}
            onValueChange={(value) => void handleRowsPerPageChange(value)}
            disabled={isSavingRowsPerPage}
          >
            <SelectTrigger
              id="default-table-rows-per-page"
              aria-describedby="default-table-rows-per-page-description"
              className="w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={USE_TABLE_DEFAULT}>{t('preferences.useTableDefault')}</SelectItem>
              {TABLE_PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription id="default-table-rows-per-page-description">
            {t('preferences.defaultRowsPerPageDescription')}
          </FieldDescription>
        </Field>
      </CardContent>
    </Card>
  );
};

const ProfileSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
    <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <User aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('userProfile.title')}
      </CardTitle>
      <CardDescription>{controller.t('userProfile.description')}</CardDescription>
    </CardHeader>
    <form onSubmit={controller.handleSave}>
      <CardContent className="space-y-6 p-6">
        {controller.loginEmail && (
          <Field>
            <FieldLabel htmlFor="profile-login-email">
              {controller.t('userProfile.loginEmail')}
            </FieldLabel>
            <Input id="profile-login-email" value={controller.loginEmail} readOnly />
          </Field>
        )}
        {!controller.isLocalAuth && (
          <LockedSettingsBanner
            icon={<Lock aria-hidden="true" className="size-4" />}
            message={controller.t('userProfile.lockedBanner', {
              provider: controller.identityProviderLabel,
            })}
          />
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Field>
            <FieldLabel htmlFor="profile-full-name" required={controller.isLocalAuth}>
              {controller.t('userProfile.fullName')}
            </FieldLabel>
            <Input
              id="profile-full-name"
              type="text"
              value={controller.fullName}
              onChange={(event) => controller.setFullName(event.target.value)}
              disabled={!controller.isLocalAuth}
              readOnly={!controller.isLocalAuth}
              aria-readonly={!controller.isLocalAuth}
              required={controller.isLocalAuth}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-email" required={controller.isLocalAuth}>
              {controller.t('userProfile.email')}
            </FieldLabel>
            <Input
              id="profile-email"
              type="email"
              value={controller.email}
              onChange={(event) => controller.setEmail(event.target.value)}
              disabled={!controller.isLocalAuth}
              readOnly={!controller.isLocalAuth}
              aria-readonly={!controller.isLocalAuth}
              required={controller.isLocalAuth}
            />
          </Field>
        </div>
      </CardContent>
      {controller.isLocalAuth && (
        <CardFooter className="justify-end border-t border-border px-6 py-4 [.border-t]:pt-4">
          <ProfileSaveButton controller={controller} />
        </CardFooter>
      )}
    </form>
  </Card>
);

const LockedSettingsBanner: React.FC<{ icon: React.ReactNode; message: string }> = ({
  icon,
  message,
}) => (
  <output
    aria-live="polite"
    className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-4 text-sm font-medium text-muted-foreground"
  >
    {icon}
    {message}
  </output>
);

const ProfileSaveButton: React.FC<{ controller: UserSettingsController }> = ({ controller }) => {
  const state = controller.isSaving
    ? { Icon: Loader2, iconClass: 'animate-spin', label: controller.t('general.saving') }
    : controller.isSaved
      ? { Icon: Check, iconClass: undefined, label: controller.t('general.changesSaved') }
      : { Icon: Save, iconClass: undefined, label: controller.t('general.saveChanges') };
  return (
    <Button type="submit" disabled={controller.isSaving || !controller.hasChanges}>
      <state.Icon aria-hidden="true" className={state.iconClass} />
      {state.label}
    </Button>
  );
};

const AppearanceSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => (
  <Card className="gap-0 overflow-hidden rounded-lg bg-background py-0">
    <CardHeader className="border-b bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <Palette aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('appearance.title')}
      </CardTitle>
      <CardDescription>{controller.t('appearance.description')}</CardDescription>
    </CardHeader>
    <CardContent className="p-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {THEMES.map((theme) => (
          <ThemeOptionCard key={theme} controller={controller} theme={theme} />
        ))}
      </div>
    </CardContent>
  </Card>
);

const ThemeOptionCard: React.FC<{ controller: UserSettingsController; theme: Theme }> = ({
  controller,
  theme,
}) => {
  const isSelected = controller.currentTheme === theme;
  const option = THEME_OPTION_META[theme];
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onClick={() => controller.handleThemeChange(theme)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          controller.handleThemeChange(theme);
        }
      }}
      className={cn(
        'flex-row items-start gap-3 p-4 cursor-pointer transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isSelected && 'border-primary ring-2 ring-primary/40',
      )}
    >
      <div className="relative shrink-0">
        <div className={cn('size-10 overflow-hidden rounded-full', option.swatchClassName)}>
          <ThemeSwatchContent option={option} />
        </div>
        {isSelected && <SelectedOptionCheck />}
      </div>
      <div className="min-w-0">
        <h4 className="font-semibold text-foreground">
          {controller.t(`appearance.${theme}.name`)}
        </h4>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {controller.t(`appearance.${theme}.description`)}
        </p>
      </div>
    </Card>
  );
};

const SelectedOptionCheck: React.FC = () => (
  <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground">
    <Check aria-hidden="true" className="size-2.5" strokeWidth={3} />
  </span>
);

const LanguageSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => (
  <Card className="gap-0 overflow-hidden rounded-lg bg-background py-0">
    <CardHeader className="border-b bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <Languages aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('language.title')}
      </CardTitle>
      <CardDescription>{controller.t('language.description')}</CardDescription>
    </CardHeader>
    <CardContent className="p-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {LANGUAGE_OPTIONS.map((option) => (
          <LanguageOptionCard key={option.value} controller={controller} option={option} />
        ))}
      </div>
    </CardContent>
  </Card>
);

const LanguageOptionCard: React.FC<{
  controller: UserSettingsController;
  option: (typeof LANGUAGE_OPTIONS)[number];
}> = ({ controller, option }) => {
  const active = controller.language === option.value;
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-pressed={active}
      onClick={() => controller.handleLanguageChange(option.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          controller.handleLanguageChange(option.value);
        }
      }}
      className={cn(
        'flex-row items-start gap-3 p-4 cursor-pointer transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active && 'border-primary ring-2 ring-primary/40',
      )}
    >
      <div className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {option.icon}
        {active && <SelectedOptionCheck />}
      </div>
      <div className="min-w-0">
        <h4 className="font-semibold text-foreground">{controller.t(option.titleKey)}</h4>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {controller.t(option.descriptionKey)}
        </p>
      </div>
    </Card>
  );
};

const SecuritySettingsPanel: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => (
  <div className="space-y-6">
    <PasswordSettingsCard controller={controller} />
    <PersonalAccessTokenCard controller={controller} />
  </div>
);

const PasswordSettingsCard: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
    <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <Lock aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('password.title')}
      </CardTitle>
      <CardDescription>{controller.t('password.description')}</CardDescription>
    </CardHeader>
    {controller.isLocalAuth ? (
      <form onSubmit={controller.handlePasswordUpdate}>
        <CardContent className="space-y-6 p-6">
          {controller.passwordError && (
            <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-4 text-sm font-medium text-destructive animate-in fade-in slide-in-from-top-2">
              <AlertCircle aria-hidden="true" className="size-4" />
              {controller.passwordError}
            </div>
          )}
          <PasswordFields controller={controller} />
        </CardContent>
        <CardFooter className="justify-end border-t border-border px-6 py-4 [.border-t]:pt-4">
          <PasswordSubmitButton controller={controller} />
        </CardFooter>
      </form>
    ) : (
      <CardContent className="p-6">
        <LockedSettingsBanner
          icon={<Lock aria-hidden="true" className="size-4" />}
          message={controller.t('password.lockedBanner', {
            provider: controller.identityProviderLabel,
          })}
        />
      </CardContent>
    )}
  </Card>
);

const PasswordFields: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
    <Field>
      <FieldLabel htmlFor="security-current-password" required>
        {controller.t('password.currentPassword')}
      </FieldLabel>
      <Input
        id="security-current-password"
        type="password"
        value={controller.currentPassword}
        onChange={(event) => controller.setCurrentPassword(event.target.value)}
        placeholder="••••••••"
        required
      />
    </Field>
    <Field className="md:col-start-1">
      <FieldLabel htmlFor="security-new-password" required>
        {controller.t('password.newPassword')}
      </FieldLabel>
      <Input
        id="security-new-password"
        type="password"
        value={controller.newPassword}
        onChange={(event) => controller.setNewPassword(event.target.value)}
        placeholder="••••••••"
        required
      />
    </Field>
    <Field>
      <FieldLabel htmlFor="security-confirm-password" required>
        {controller.t('password.confirmNewPassword')}
      </FieldLabel>
      <Input
        id="security-confirm-password"
        type="password"
        value={controller.confirmPassword}
        onChange={(event) => controller.setConfirmPassword(event.target.value)}
        placeholder="••••••••"
        required
      />
    </Field>
  </div>
);

const PasswordSubmitButton: React.FC<{ controller: UserSettingsController }> = ({ controller }) => {
  const state = controller.isSavingPassword
    ? { Icon: Loader2, iconClass: 'animate-spin', label: controller.t('password.updating') }
    : controller.passwordSuccess
      ? { Icon: Check, iconClass: undefined, label: controller.t('password.passwordUpdated') }
      : { Icon: KeyRound, iconClass: undefined, label: controller.t('password.updatePassword') };
  return (
    <Button
      type="submit"
      disabled={
        controller.isSavingPassword ||
        !controller.currentPassword ||
        !controller.newPassword ||
        !controller.confirmPassword
      }
    >
      <state.Icon aria-hidden="true" className={state.iconClass} />
      {state.label}
    </Button>
  );
};

const PersonalAccessTokenCard: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => (
  <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
    <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <Shield aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('security.personalAccessToken.title')}
      </CardTitle>
      <CardDescription>{controller.t('security.personalAccessToken.description')}</CardDescription>
      <CardAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={controller.handleRenewPersonalAccessToken}
          disabled={controller.isLoadingToken || controller.isRenewingToken}
        >
          <RefreshCw
            aria-hidden="true"
            className={controller.isRenewingToken ? 'animate-spin' : undefined}
          />
          {controller.isRenewingToken
            ? controller.t('security.personalAccessToken.renewing')
            : controller.t('security.personalAccessToken.renew')}
        </Button>
      </CardAction>
    </CardHeader>
    <CardContent className="space-y-4 p-6">
      {controller.tokenError && (
        <div className="rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
          {controller.tokenError}
        </div>
      )}
      <PersonalAccessTokenField controller={controller} />
      <PersonalAccessTokenMetadata controller={controller} />
    </CardContent>
  </Card>
);

const PersonalAccessTokenField: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => (
  <Field>
    <FieldLabel htmlFor="security-pat-token">
      {controller.t('security.personalAccessToken.tokenLabel')}
    </FieldLabel>
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input
        id="security-pat-token"
        value={
          controller.isLoadingToken
            ? controller.t('security.personalAccessToken.loading')
            : controller.tokenDisplayValue
        }
        readOnly
        className="font-mono text-sm"
      />
      <CopyButton
        variant="secondary"
        value={controller.personalAccessToken?.token ?? ''}
        disabled={!controller.personalAccessToken?.token}
        label={controller.t('security.personalAccessToken.copy')}
        copiedLabel={controller.t('security.personalAccessToken.copied')}
        onCopyError={() => controller.setTokenError(controller.t('security.copyFailed'))}
      />
    </div>
    <FieldDescription>
      {controller.personalAccessToken?.token
        ? controller.t('security.personalAccessToken.visibleOnce')
        : controller.t('security.personalAccessToken.masked')}
    </FieldDescription>
  </Field>
);

const PersonalAccessTokenMetadata: React.FC<{ controller: UserSettingsController }> = ({
  controller,
}) => {
  if (!controller.personalAccessToken) return null;
  return (
    <dl className="grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
      {(['createdAt', 'updatedAt', 'lastUsedAt'] as const).map((field) => (
        <div key={field}>
          <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {controller.t(`security.personalAccessToken.${field}`)}
          </dt>
          <dd className="mt-1 text-foreground">
            {controller.formatPersonalAccessTokenDate(
              controller.personalAccessToken?.[field] ?? null,
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const McpSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <section className="overflow-hidden rounded-lg border border-border bg-background shadow-sm">
    <div className="border-b border-border bg-muted/40 px-6 py-4">
      <div className="flex items-center gap-3">
        <McpIcon className="size-4 text-praetor" />
        <h3 className="font-semibold text-foreground">{controller.t('mcp.title')}</h3>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{controller.t('mcp.description')}</p>
    </div>
    <div className="p-6 space-y-6">
      {controller.mcpError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-4 text-sm font-medium text-destructive">
          <i className="fa-solid fa-circle-exclamation"></i>
          {controller.mcpError}
        </div>
      )}
      <McpEndpointField controller={controller} />
      <McpSetupPromptField controller={controller} />
      <McpTokenCreateForm controller={controller} />
      <McpRawTokenNotice controller={controller} />
      <McpTokenList controller={controller} />
    </div>
  </section>
);

const McpEndpointField: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <Field>
    <FieldLabel htmlFor="mcp-endpoint-url">{controller.t('mcp.urlLabel')}</FieldLabel>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
      <Input id="mcp-endpoint-url" readOnly value={controller.mcpEndpointUrl} />
      <CopyButton
        variant="outline"
        value={controller.mcpEndpointUrl}
        label={controller.t('mcp.copyUrl')}
        copiedLabel={controller.t('mcp.copyUrlCopied')}
      />
    </div>
    <FieldDescription>{controller.t('mcp.urlDescription')}</FieldDescription>
  </Field>
);

const McpSetupPromptField: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <Field>
    <FieldLabel htmlFor="mcp-setup-prompt">{controller.t('mcp.promptLabel')}</FieldLabel>
    <Textarea
      id="mcp-setup-prompt"
      readOnly
      value={controller.mcpSetupPrompt}
      className="min-h-44 resize-y font-mono text-xs"
    />
    <div className="flex justify-end">
      <CopyButton
        variant="outline"
        value={controller.mcpSetupPrompt}
        label={controller.t('mcp.copyPrompt')}
        copiedLabel={controller.t('mcp.copyPromptCopied')}
      />
    </div>
    <FieldDescription>{controller.t('mcp.promptDescription')}</FieldDescription>
  </Field>
);

const McpTokenCreateForm: React.FC<{ controller: UserSettingsController }> = ({ controller }) => {
  const [isScopeHelpOpen, setIsScopeHelpOpen] = useState(false);
  const scopeDescription =
    controller.mcpTokenScope === 'read_only'
      ? controller.t('mcp.scopeReadOnlyDescription')
      : controller.t('mcp.scopeFullDescription');

  return (
    <form
      onSubmit={controller.handleCreateMcpToken}
      className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(10rem,1fr)_auto]"
    >
      <Field>
        <FieldLabel htmlFor="mcp-token-name" className="min-h-6" required>
          {controller.t('mcp.nameLabel')}
        </FieldLabel>
        <Input
          id="mcp-token-name"
          type="text"
          value={controller.mcpTokenName}
          onChange={(event) => controller.setMcpTokenName(event.target.value)}
          placeholder={controller.t('mcp.namePlaceholder')}
          maxLength={120}
        />
      </Field>
      <Field>
        <div className="flex items-center gap-1">
          <FieldLabel htmlFor="mcp-token-scope">{controller.t('mcp.scopeLabel')}</FieldLabel>
          <Popover open={isScopeHelpOpen} onOpenChange={setIsScopeHelpOpen}>
            <Tooltip disabled={isScopeHelpOpen}>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={scopeDescription}
                  >
                    <CircleHelp aria-hidden="true" className="size-3.5" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>{scopeDescription}</TooltipContent>
            </Tooltip>
            <PopoverContent align="start" className="w-72 p-3 text-sm">
              {scopeDescription}
            </PopoverContent>
          </Popover>
        </div>
        <Select
          value={controller.mcpTokenScope}
          onValueChange={(value) => controller.setMcpTokenScope(value as McpTokenScope)}
        >
          <SelectTrigger id="mcp-token-scope">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="full">{controller.t('mcp.scopeFull')}</SelectItem>
            <SelectItem value="read_only">{controller.t('mcp.scopeReadOnly')}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Button
        type="submit"
        disabled={controller.isCreatingMcpToken || !controller.mcpTokenName.trim()}
        className="self-end"
      >
        {controller.isCreatingMcpToken ? (
          <i className="fa-solid fa-circle-notch fa-spin"></i>
        ) : (
          <McpIcon className="size-4" />
        )}
        {controller.t('mcp.create')}
      </Button>
    </form>
  );
};

const McpRawTokenNotice: React.FC<{ controller: UserSettingsController }> = ({ controller }) => {
  if (!controller.rawMcpToken) return null;
  return (
    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {controller.t('mcp.rawTokenTitle')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {controller.t('mcp.rawTokenDescription')}
          </p>
        </div>
        <CopyButton
          variant="outline"
          size="sm"
          value={controller.rawMcpToken}
          label={controller.t('mcp.copy')}
          copiedLabel={controller.t('mcp.copied')}
          className="shrink-0"
        />
      </div>
      <code className="mt-3 block rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground break-all">
        {controller.rawMcpToken}
      </code>
    </div>
  );
};

const McpTokenList: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <div className="space-y-3">
    {controller.isLoadingMcpTokens ? (
      <div className="text-sm text-zinc-500 font-medium flex items-center gap-2">
        <i className="fa-solid fa-circle-notch fa-spin"></i>
        {controller.t('mcp.loading')}
      </div>
    ) : controller.mcpTokens.length === 0 ? (
      <div className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">
        {controller.t('mcp.empty')}
      </div>
    ) : (
      controller.mcpTokens.map((token) => (
        <McpTokenRow key={token.id} controller={controller} token={token} />
      ))
    )}
  </div>
);

const McpTokenRow: React.FC<{ controller: UserSettingsController; token: McpToken }> = ({
  controller,
  token,
}) => {
  const isRevoking = controller.revokingMcpTokenId === token.id;
  return (
    <div className="flex flex-col justify-between gap-4 rounded-md border border-border p-4 md:flex-row md:items-center">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-foreground">{token.name}</p>
          <span
            className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
            data-scope={token.scope}
          >
            {token.scope === 'read_only'
              ? controller.t('mcp.scopeReadOnly')
              : controller.t('mcp.scopeFull')}
          </span>
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          {token.tokenPrefix}... · {controller.t('mcp.created')}{' '}
          {formatMcpTokenDate(token.createdAt)} · {controller.t('mcp.lastUsed')}{' '}
          {formatMcpTokenDate(token.lastUsedAt)} ·{' '}
          <span data-role={token.roleId}>
            {controller.t('mcp.role')}: {token.roleName}
          </span>
        </p>
      </div>
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" variant="destructive" size="sm" disabled={isRevoking}>
            <McpRevokeIcon isRevoking={isRevoking} />
            {controller.t('mcp.revoke')}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{controller.t('mcp.revokeDialogTitle')}</DialogTitle>
            <DialogDescription>
              {controller.t('mcp.revokeDialogDescription', { name: token.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isRevoking}>
                {controller.t('common:buttons.cancel')}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void controller.handleRevokeMcpToken(token.id)}
              disabled={isRevoking}
            >
              <McpRevokeIcon isRevoking={isRevoking} />
              {controller.t('mcp.revokeConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const RilSettingsPanel: React.FC<{ controller: UserSettingsController }> = ({ controller }) => (
  <Card className="gap-0 overflow-hidden rounded-lg bg-background py-0">
    <CardHeader className="border-b bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <CalendarDays aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('ril.title')}
      </CardTitle>
      <CardDescription>{controller.t('ril.description')}</CardDescription>
    </CardHeader>
    <CardContent className="p-6">
      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {controller.rilWeekdayDefs.map(({ key, label }) => (
          <RilWeekdayTransferField key={key} controller={controller} dayKey={key} label={label} />
        ))}
      </fieldset>
      <FieldDescription className="mt-4">
        {controller.t('ril.weekdayDefaultsHint')}
      </FieldDescription>
    </CardContent>
  </Card>
);

const RilWeekdayTransferField: React.FC<{
  controller: UserSettingsController;
  dayKey: RilWeekday;
  label: string;
}> = ({ controller, dayKey, label }) => {
  const current = controller.rilWeekdayTransferDefaults[dayKey];
  const options =
    current && !controller.rilTransferOptions.includes(current)
      ? [current, ...controller.rilTransferOptions]
      : controller.rilTransferOptions;

  return (
    <Field>
      <FieldLabel htmlFor={`ril-transfer-${dayKey}`}>{label}</FieldLabel>
      <Select
        value={current ?? RIL_NONE_TRANSFER_VALUE}
        onValueChange={(value) => void controller.handleWeekdayTransferChange(dayKey, value)}
      >
        <SelectTrigger id={`ril-transfer-${dayKey}`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={RIL_NONE_TRANSFER_VALUE}>{controller.t('ril.noDefault')}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
};

export default UserSettingsDialog;
