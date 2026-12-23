import {
  Check,
  Clock,
  FileText,
  Globe,
  Loader2,
  Palette,
  Plus,
  Save,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { usePageTab } from '@/contexts/PageHeaderOutletContext';
import { cn } from '@/lib/utils';
import api from '../../services/api';
import type {
  AiProvider,
  AppBranding,
  GeneralSettings as IGeneralSettings,
  RilNoteOption,
  TimeEntryLocation,
} from '../../types';
import { MASKED_SECRET } from '../../utils/maskedSecret';
import {
  DEFAULT_RIL_EXIT_TIME,
  DEFAULT_RIL_START_TIME,
  normalizeRilNoteOptions,
  normalizeRilTransferOptions,
} from '../../utils/ril';
import SecretField from '../shared/SecretField';
import SelectControl, { type Option } from '../shared/SelectControl';
import Toggle from '../shared/Toggle';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import BrandingSettings from './BrandingSettings';
import DocumentCodeSettings from './DocumentCodeSettings';

export interface GeneralSettingsProps {
  settings: IGeneralSettings;
  onUpdate: (updates: Partial<IGeneralSettings>) => void;
  branding: AppBranding;
  onBrandingChange: (branding: AppBranding) => void;
}

const CURRENCY_OPTIONS: Option[] = [
  { id: '$', name: 'US Dollar ($)' },
  { id: '€', name: 'Euro (€)' },
  { id: '£', name: 'British Pound (£)' },
  { id: '¥', name: 'Japanese Yen (¥)' },
  { id: 'CHF', name: 'Swiss Franc (CHF)' },
  { id: 'A$', name: 'Australian Dollar (A$)' },
  { id: 'C$', name: 'Canadian Dollar (C$)' },
  { id: 'kr', name: 'Swedish Krona (kr)' },
  { id: 'NZ$', name: 'New Zealand Dollar (NZ$)' },
  { id: 'R$', name: 'Brazilian Real (R$)' },
  { id: '₹', name: 'Indian Rupee (₹)' },
  { id: '₽', name: 'Russian Ruble (₽)' },
  { id: 'R', name: 'South African Rand (R)' },
  { id: '₩', name: 'South Korean Won (₩)' },
  { id: '₺', name: 'Turkish Lira (₺)' },
  { id: '₫', name: 'Vietnamese Dong (₫)' },
  { id: '฿', name: 'Thai Baht (฿)' },
  { id: '₪', name: 'Israeli New Shekel (₪)' },
  { id: '₱', name: 'Philippine Peso (₱)' },
  { id: 'zł', name: 'Polish Zloty (zł)' },
];

type ModelCheckState = 'idle' | 'checking' | 'ok' | 'not_found' | 'error';

const TABS = [
  { id: 'localization', Icon: Globe, labelKey: 'general.tabs.localization' },
  { id: 'tracking', Icon: Clock, labelKey: 'general.tabs.tracking' },
  { id: 'ai', Icon: Sparkles, labelKey: 'general.tabs.ai' },
  { id: 'documentCodes', Icon: FileText, labelKey: 'general.tabs.documentCodes' },
  { id: 'branding', Icon: Palette, labelKey: 'general.tabs.branding' },
] as const;

const AI_PROVIDER_FIELDS = {
  gemini: { apiKey: 'geminiApiKey', modelId: 'geminiModelId' },
  openrouter: { apiKey: 'openrouterApiKey', modelId: 'openrouterModelId' },
  anthropic: { apiKey: 'anthropicApiKey', modelId: 'anthropicModelId' },
  openai: { apiKey: 'openaiApiKey', modelId: 'openaiModelId' },
  local: { apiKey: 'localApiKey', modelId: 'localModelId' },
} as const satisfies Record<AiProvider, { apiKey: string; modelId: string }>;

type TabId = (typeof TABS)[number]['id'];
type EditableRilNoteOption = RilNoteOption & { draftId: string };
type EditableRilTransferOption = { draftId: string; value: string };

let rilDraftIdSequence = 0;

const createRilDraftId = (prefix: string) => {
  rilDraftIdSequence += 1;
  return `${prefix}-${rilDraftIdSequence}`;
};

const toEditableRilNoteOptions = (value: unknown): EditableRilNoteOption[] =>
  normalizeRilNoteOptions(value).map((option) => ({
    ...option,
    draftId: `note-${option.value}`,
  }));

const toPersistedRilNoteOptions = (options: EditableRilNoteOption[]): RilNoteOption[] =>
  options.map(({ value, label }) => ({ value, label }));

const toEditableRilTransferOptions = (value: unknown): EditableRilTransferOption[] =>
  normalizeRilTransferOptions(value).map((option) => ({
    value: option,
    draftId: `transfer-${option}`,
  }));

const toPersistedRilTransferOptions = (options: EditableRilTransferOption[]): string[] =>
  options.map((option) => option.value);

const areRilNoteOptionsEqual = (left: RilNoteOption[], right: unknown): boolean =>
  JSON.stringify(normalizeRilNoteOptions(left)) === JSON.stringify(normalizeRilNoteOptions(right));

const areRilTransferOptionsEqual = (left: string[], right: unknown): boolean =>
  JSON.stringify(normalizeRilTransferOptions(left)) ===
  JSON.stringify(normalizeRilTransferOptions(right));

const createGeneralSettingsPatch = (settings: IGeneralSettings): Partial<GeneralSettingsState> => ({
  currency: settings.currency,
  dailyLimit: settings.dailyLimit,
  startOfWeek: settings.startOfWeek,
  treatSaturdayAsHoliday: settings.treatSaturdayAsHoliday,
  allowWeekendSelection: settings.allowWeekendSelection ?? true,
  defaultLocation: settings.defaultLocation || 'remote',
  rilCompanyName: settings.rilCompanyName || '',
  rilDefaultStartTime: settings.rilDefaultStartTime || DEFAULT_RIL_START_TIME,
  rilDefaultExitTime: settings.rilDefaultExitTime || DEFAULT_RIL_EXIT_TIME,
  rilLunchBreakMinutes: settings.rilLunchBreakMinutes ?? 60,
  rilNoteOptions: toEditableRilNoteOptions(settings.rilNoteOptions),
  rilTransferOptions: toEditableRilTransferOptions(settings.rilTransferOptions),
  enableAiReporting: settings.enableAiReporting,
  geminiApiKey: settings.geminiApiKey || '',
  aiProvider: settings.aiProvider || 'gemini',
  openrouterApiKey: settings.openrouterApiKey || '',
  anthropicApiKey: settings.anthropicApiKey || '',
  openaiApiKey: settings.openaiApiKey || '',
  localApiKey: settings.localApiKey || '',
  localBaseUrl: settings.localBaseUrl || '',
  geminiModelId: settings.geminiModelId || '',
  openrouterModelId: settings.openrouterModelId || '',
  anthropicModelId: settings.anthropicModelId || '',
  openaiModelId: settings.openaiModelId || '',
  localModelId: settings.localModelId || '',
  modelCheck: { state: 'idle' },
});

const createGeneralSettingsUpdate = (state: GeneralSettingsState): Partial<IGeneralSettings> => ({
  currency: state.currency,
  dailyLimit: state.dailyLimit,
  startOfWeek: state.startOfWeek,
  treatSaturdayAsHoliday: state.treatSaturdayAsHoliday,
  allowWeekendSelection: state.allowWeekendSelection,
  defaultLocation: state.defaultLocation,
  rilCompanyName: state.rilCompanyName,
  rilDefaultStartTime: state.rilDefaultStartTime,
  rilDefaultExitTime: state.rilDefaultExitTime,
  rilLunchBreakMinutes: state.rilLunchBreakMinutes,
  rilNoteOptions: normalizeRilNoteOptions(toPersistedRilNoteOptions(state.rilNoteOptions)),
  rilTransferOptions: normalizeRilTransferOptions(
    toPersistedRilTransferOptions(state.rilTransferOptions),
  ),
  enableAiReporting: state.enableAiReporting,
  geminiApiKey: state.geminiApiKey,
  aiProvider: state.aiProvider,
  openrouterApiKey: state.openrouterApiKey,
  anthropicApiKey: state.anthropicApiKey,
  openaiApiKey: state.openaiApiKey,
  localApiKey: state.localApiKey,
  localBaseUrl: state.localBaseUrl,
  geminiModelId: state.geminiModelId,
  openrouterModelId: state.openrouterModelId,
  anthropicModelId: state.anthropicModelId,
  openaiModelId: state.openaiModelId,
  localModelId: state.localModelId,
});

const hasGeneralSettingsChanges = (
  state: GeneralSettingsState,
  settings: IGeneralSettings,
): boolean =>
  state.currency !== settings.currency ||
  state.dailyLimit !== settings.dailyLimit ||
  state.startOfWeek !== settings.startOfWeek ||
  state.treatSaturdayAsHoliday !== settings.treatSaturdayAsHoliday ||
  state.allowWeekendSelection !== (settings.allowWeekendSelection ?? true) ||
  state.defaultLocation !== (settings.defaultLocation || 'remote') ||
  state.rilCompanyName !== (settings.rilCompanyName || '') ||
  state.rilDefaultStartTime !== (settings.rilDefaultStartTime || DEFAULT_RIL_START_TIME) ||
  state.rilDefaultExitTime !== (settings.rilDefaultExitTime || DEFAULT_RIL_EXIT_TIME) ||
  state.rilLunchBreakMinutes !== (settings.rilLunchBreakMinutes ?? 60) ||
  !areRilNoteOptionsEqual(
    toPersistedRilNoteOptions(state.rilNoteOptions),
    settings.rilNoteOptions,
  ) ||
  !areRilTransferOptionsEqual(
    toPersistedRilTransferOptions(state.rilTransferOptions),
    settings.rilTransferOptions,
  ) ||
  state.enableAiReporting !== settings.enableAiReporting ||
  state.geminiApiKey !== (settings.geminiApiKey || '') ||
  state.aiProvider !== (settings.aiProvider || 'gemini') ||
  state.openrouterApiKey !== (settings.openrouterApiKey || '') ||
  state.anthropicApiKey !== (settings.anthropicApiKey || '') ||
  state.openaiApiKey !== (settings.openaiApiKey || '') ||
  state.localApiKey !== (settings.localApiKey || '') ||
  state.localBaseUrl !== (settings.localBaseUrl || '') ||
  state.geminiModelId !== (settings.geminiModelId || '') ||
  state.openrouterModelId !== (settings.openrouterModelId || '') ||
  state.anthropicModelId !== (settings.anthropicModelId || '') ||
  state.openaiModelId !== (settings.openaiModelId || '') ||
  state.localModelId !== (settings.localModelId || '');

interface GeneralSettingsState {
  currency: string;
  dailyLimit: number;
  startOfWeek: IGeneralSettings['startOfWeek'];
  treatSaturdayAsHoliday: boolean;
  allowWeekendSelection: boolean;
  defaultLocation: TimeEntryLocation;
  rilCompanyName: string;
  rilDefaultStartTime: string;
  rilDefaultExitTime: string;
  rilLunchBreakMinutes: number;
  rilNoteOptions: EditableRilNoteOption[];
  rilTransferOptions: EditableRilTransferOption[];
  enableAiReporting: boolean;
  geminiApiKey: string;
  aiProvider: AiProvider;
  openrouterApiKey: string;
  anthropicApiKey: string;
  openaiApiKey: string;
  localApiKey: string;
  localBaseUrl: string;
  geminiModelId: string;
  openrouterModelId: string;
  anthropicModelId: string;
  openaiModelId: string;
  localModelId: string;
  modelCheck: { state: ModelCheckState; message?: string };
  activeTab: TabId;
  isSaving: boolean;
  isSaved: boolean;
}

const INITIAL_GENERAL_SETTINGS_STATE: GeneralSettingsState = {
  currency: '',
  dailyLimit: 8,
  startOfWeek: 'Monday',
  treatSaturdayAsHoliday: false,
  allowWeekendSelection: true,
  defaultLocation: 'remote',
  rilCompanyName: '',
  rilDefaultStartTime: DEFAULT_RIL_START_TIME,
  rilDefaultExitTime: DEFAULT_RIL_EXIT_TIME,
  rilLunchBreakMinutes: 60,
  rilNoteOptions: toEditableRilNoteOptions(undefined),
  rilTransferOptions: toEditableRilTransferOptions(undefined),
  enableAiReporting: false,
  geminiApiKey: '',
  aiProvider: 'gemini',
  openrouterApiKey: '',
  anthropicApiKey: '',
  openaiApiKey: '',
  localApiKey: '',
  localBaseUrl: '',
  geminiModelId: '',
  openrouterModelId: '',
  anthropicModelId: '',
  openaiModelId: '',
  localModelId: '',
  modelCheck: { state: 'idle' },
  activeTab: 'localization',
  isSaving: false,
  isSaved: false,
};

type GeneralSettingsAction =
  | { type: 'merge'; patch: Partial<GeneralSettingsState> }
  | {
      type: 'setRilNoteOptions';
      updater: (prev: EditableRilNoteOption[]) => EditableRilNoteOption[];
    }
  | {
      type: 'setRilTransferOptions';
      updater: (prev: EditableRilTransferOption[]) => EditableRilTransferOption[];
    };

const generalSettingsReducer = (
  state: GeneralSettingsState,
  action: GeneralSettingsAction,
): GeneralSettingsState => {
  switch (action.type) {
    case 'merge':
      return { ...state, ...action.patch };
    case 'setRilNoteOptions':
      return { ...state, rilNoteOptions: action.updater(state.rilNoteOptions) };
    case 'setRilTransferOptions':
      return { ...state, rilTransferOptions: action.updater(state.rilTransferOptions) };
    default:
      return state;
  }
};

interface ToggleSettingRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  contentClassName?: string;
}

const ToggleSettingRow: React.FC<ToggleSettingRowProps> = ({
  label,
  description,
  checked,
  onChange,
  contentClassName,
}) => (
  <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-muted/40 p-4">
    <div className={contentClassName}>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <p className="text-xs text-muted-foreground mt-1">{description}</p>
    </div>
    <Toggle checked={checked} onChange={onChange} />
  </div>
);

const GeneralSettingsTabs: React.FC<{
  activeTab: TabId;
  onTabChange: (id: TabId) => void;
}> = ({ activeTab, onTabChange }) => {
  const { t } = useTranslation('settings');

  const selected = TABS.find(({ id }) => id === activeTab);
  usePageTab(selected && t(selected.labelKey));

  return (
    <div className="flex gap-5 overflow-x-auto border-b border-border sm:gap-8">
      {TABS.map(({ id, Icon, labelKey }) => {
        const isActive = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onTabChange(id)}
            className={cn(
              'pb-4 text-sm font-bold transition-colors relative inline-flex shrink-0 items-center gap-2',
              isActive ? 'text-praetor' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            {t(labelKey)}
            {isActive && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-praetor rounded-full" />
            )}
          </button>
        );
      })}
    </div>
  );
};

const LocalizationSettingsPanel: React.FC<{
  animationClass: string;
  currency: string;
  dispatch: React.Dispatch<GeneralSettingsAction>;
}> = ({ animationClass, currency, dispatch }) => {
  const { t } = useTranslation('settings');

  return (
    <Card
      className={cn(
        'gap-0 overflow-hidden rounded-lg border-border bg-background py-0',
        animationClass,
      )}
    >
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <Globe aria-hidden="true" className="size-4 text-praetor" />
          {t('general.localizationDisplay')}
        </CardTitle>
        <CardDescription>{t('general.localizationDisplayDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="p-6">
        <Field className="max-w-xs">
          <FieldLabel htmlFor="general-currency">{t('general.currencyLabel')}</FieldLabel>
          <SelectControl
            id="general-currency"
            options={CURRENCY_OPTIONS}
            value={currency}
            onChange={(val) => dispatch({ type: 'merge', patch: { currency: val as string } })}
            searchable={true}
            placeholder={t('general.currencyLabel')}
          />
          <FieldDescription>{t('general.currencyDescription')}</FieldDescription>
        </Field>
      </CardContent>
    </Card>
  );
};

const RilOptionEditors: React.FC<{
  rilNoteOptions: EditableRilNoteOption[];
  rilTransferOptions: EditableRilTransferOption[];
  onUpdateNote: (index: number, field: keyof RilNoteOption, value: string) => void;
  onAddNote: () => void;
  onRemoveNote: (index: number) => void;
  onUpdateTransfer: (index: number, value: string) => void;
  onAddTransfer: () => void;
  onRemoveTransfer: (index: number) => void;
}> = ({
  rilNoteOptions,
  rilTransferOptions,
  onUpdateNote,
  onAddNote,
  onRemoveNote,
  onUpdateTransfer,
  onAddTransfer,
  onRemoveTransfer,
}) => {
  const { t } = useTranslation('settings');

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      <Field>
        <div className="flex items-center justify-between gap-3">
          <FieldLabel id="general-ril-note-options-label">
            {t('general.rilNoteOptionsLabel')}
          </FieldLabel>
          <Button type="button" variant="outline" size="sm" onClick={onAddNote}>
            <Plus aria-hidden="true" />
            {t('general.rilAddNoteOption')}
          </Button>
        </div>
        <fieldset aria-labelledby="general-ril-note-options-label" className="space-y-2">
          <div className="grid grid-cols-[5rem_minmax(0,1fr)_2rem] gap-2 px-1 text-xs font-medium text-muted-foreground">
            <span>{t('general.rilOptionCodeLabel')}</span>
            <span>{t('general.rilOptionNameLabel')}</span>
            <span className="sr-only">{t('general.actions')}</span>
          </div>
          {rilNoteOptions.map((option, index) => (
            <div
              key={option.draftId}
              className="grid grid-cols-[5rem_minmax(0,1fr)_2rem] items-center gap-2"
            >
              <Input
                aria-label={`${t('general.rilOptionCodeLabel')} ${index + 1}`}
                value={option.value}
                onChange={(event) => onUpdateNote(index, 'value', event.target.value)}
                className="h-8 font-mono text-xs"
              />
              <Input
                aria-label={`${t('general.rilOptionNameLabel')} ${index + 1}`}
                value={option.label}
                onChange={(event) => onUpdateNote(index, 'label', event.target.value)}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => onRemoveNote(index)}
                disabled={rilNoteOptions.length <= 1}
                aria-label={`${t('general.rilRemoveNoteOption')} ${index + 1}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
        </fieldset>
      </Field>

      <Field>
        <div className="flex items-center justify-between gap-3">
          <FieldLabel id="general-ril-transfer-options-label">
            {t('general.rilTransferOptionsLabel')}
          </FieldLabel>
          <Button type="button" variant="outline" size="sm" onClick={onAddTransfer}>
            <Plus aria-hidden="true" />
            {t('general.rilAddTransferOption')}
          </Button>
        </div>
        <fieldset aria-labelledby="general-ril-transfer-options-label" className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_2rem] gap-2 px-1 text-xs font-medium text-muted-foreground">
            <span>{t('general.rilOptionNameLabel')}</span>
            <span className="sr-only">{t('general.actions')}</span>
          </div>
          {rilTransferOptions.map((option, index) => (
            <div
              key={option.draftId}
              className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-2"
            >
              <Input
                aria-label={`${t('general.rilTransferOptionNameLabel')} ${index + 1}`}
                value={option.value}
                onChange={(event) => onUpdateTransfer(index, event.target.value)}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => onRemoveTransfer(index)}
                disabled={rilTransferOptions.length <= 1}
                aria-label={`${t('general.rilRemoveTransferOption')} ${index + 1}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
        </fieldset>
      </Field>
    </div>
  );
};

const TrackingSettingsPanel: React.FC<{
  animationClass: string;
  state: Pick<
    GeneralSettingsState,
    | 'dailyLimit'
    | 'startOfWeek'
    | 'treatSaturdayAsHoliday'
    | 'allowWeekendSelection'
    | 'defaultLocation'
    | 'rilCompanyName'
    | 'rilDefaultStartTime'
    | 'rilDefaultExitTime'
    | 'rilLunchBreakMinutes'
    | 'rilNoteOptions'
    | 'rilTransferOptions'
  >;
  dispatch: React.Dispatch<GeneralSettingsAction>;
  onUpdateNote: (index: number, field: keyof RilNoteOption, value: string) => void;
  onAddNote: () => void;
  onRemoveNote: (index: number) => void;
  onUpdateTransfer: (index: number, value: string) => void;
  onAddTransfer: () => void;
  onRemoveTransfer: (index: number) => void;
}> = ({
  animationClass,
  state,
  dispatch,
  onUpdateNote,
  onAddNote,
  onRemoveNote,
  onUpdateTransfer,
  onAddTransfer,
  onRemoveTransfer,
}) => {
  const { t } = useTranslation('settings');

  return (
    <Card
      className={cn(
        'gap-0 overflow-hidden rounded-lg border-border bg-background py-0',
        animationClass,
      )}
    >
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <Clock aria-hidden="true" className="size-4 text-praetor" />
          {t('general.globalTrackingPreferences')}
        </CardTitle>
        <CardDescription>{t('general.globalTrackingPreferencesDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-8 p-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Field>
            <FieldLabel htmlFor="general-daily-limit">{t('general.dailyHourLimit')}</FieldLabel>
            <ValidatedNumberInput
              id="general-daily-limit"
              step="0.5"
              value={state.dailyLimit}
              onValueChange={(value) => {
                const parsed = parseFloat(value);
                dispatch({
                  type: 'merge',
                  patch: { dailyLimit: value === '' || Number.isNaN(parsed) ? 0 : parsed },
                });
              }}
            />
            <FieldDescription>{t('general.dailyLimitDescription')}</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="general-start-of-week">{t('general.startOfWeek')}</FieldLabel>
            <SelectControl
              id="general-start-of-week"
              options={[
                { id: 'Monday', name: t('general.monday') },
                { id: 'Sunday', name: t('general.sunday') },
              ]}
              value={state.startOfWeek}
              onChange={(val) =>
                dispatch({ type: 'merge', patch: { startOfWeek: val as 'Monday' | 'Sunday' } })
              }
            />
            <FieldDescription>{t('general.startOfWeekDescription')}</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="general-default-location">
              {t('general.defaultLocationLabel')}
            </FieldLabel>
            <SelectControl
              id="general-default-location"
              options={[
                { id: 'office', name: t('general.locationTypes.office') },
                { id: 'customer_premise', name: t('general.locationTypes.customerPremise') },
                { id: 'remote', name: t('general.locationTypes.remote') },
                { id: 'transfer', name: t('general.locationTypes.transfer') },
              ]}
              value={state.defaultLocation}
              onChange={(val) =>
                dispatch({ type: 'merge', patch: { defaultLocation: val as TimeEntryLocation } })
              }
            />
            <FieldDescription>{t('general.defaultLocationDescription')}</FieldDescription>
          </Field>
        </div>

        <ToggleSettingRow
          label={t('general.treatSaturdayAsHolidayLabel')}
          description={t('general.treatSaturdayAsHolidayDescription')}
          checked={state.treatSaturdayAsHoliday}
          onChange={(checked) =>
            dispatch({ type: 'merge', patch: { treatSaturdayAsHoliday: checked } })
          }
        />

        <ToggleSettingRow
          label={t('general.allowWeekendSelectionLabel')}
          description={t('general.allowWeekendSelectionDescription')}
          checked={state.allowWeekendSelection}
          onChange={(checked) =>
            dispatch({ type: 'merge', patch: { allowWeekendSelection: checked } })
          }
        />

        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {t('general.rilSettingsTitle')}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('general.rilSettingsDescription')}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="general-ril-company-name">
                {t('general.rilCompanyNameLabel')}
              </FieldLabel>
              <Input
                id="general-ril-company-name"
                value={state.rilCompanyName}
                onChange={(event) =>
                  dispatch({ type: 'merge', patch: { rilCompanyName: event.target.value } })
                }
              />
              <FieldDescription>{t('general.rilCompanyNameDescription')}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="general-ril-default-start-time">
                {t('general.rilDefaultStartTimeLabel')}
              </FieldLabel>
              <Input
                id="general-ril-default-start-time"
                type="time"
                value={state.rilDefaultStartTime}
                onChange={(event) =>
                  dispatch({ type: 'merge', patch: { rilDefaultStartTime: event.target.value } })
                }
              />
              <FieldDescription>{t('general.rilDefaultStartTimeDescription')}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="general-ril-default-exit-time">
                {t('general.rilDefaultExitTimeLabel')}
              </FieldLabel>
              <Input
                id="general-ril-default-exit-time"
                type="time"
                value={state.rilDefaultExitTime}
                onChange={(event) =>
                  dispatch({ type: 'merge', patch: { rilDefaultExitTime: event.target.value } })
                }
              />
              <FieldDescription>{t('general.rilDefaultExitTimeDescription')}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="general-ril-lunch-break-minutes">
                {t('general.rilLunchBreakMinutesLabel')}
              </FieldLabel>
              <ValidatedNumberInput
                id="general-ril-lunch-break-minutes"
                step="1"
                min={0}
                max={240}
                value={state.rilLunchBreakMinutes}
                onValueChange={(value) => {
                  const parsed = parseInt(value, 10);
                  dispatch({
                    type: 'merge',
                    patch: {
                      rilLunchBreakMinutes: value === '' || Number.isNaN(parsed) ? 0 : parsed,
                    },
                  });
                }}
              />
              <FieldDescription>{t('general.rilLunchBreakMinutesDescription')}</FieldDescription>
            </Field>
          </div>

          <RilOptionEditors
            rilNoteOptions={state.rilNoteOptions}
            rilTransferOptions={state.rilTransferOptions}
            onUpdateNote={onUpdateNote}
            onAddNote={onAddNote}
            onRemoveNote={onRemoveNote}
            onUpdateTransfer={onUpdateTransfer}
            onAddTransfer={onAddTransfer}
            onRemoveTransfer={onRemoveTransfer}
          />
        </div>
      </CardContent>
    </Card>
  );
};

interface AiSettingsPanelProps {
  animationClass: string;
  aiProviderOptions: Option[];
  currentApiKey: string;
  currentBaseUrl: string;
  currentModelId: string;
  isApiKeyStored: boolean;
  validation: {
    isAnyAiEnabled: boolean;
    isApiKeyMissing: boolean;
    isBaseUrlMissing: boolean;
    isModelMissing: boolean;
    isModelNotFound: boolean;
  };
  state: Pick<GeneralSettingsState, 'aiProvider' | 'modelCheck' | 'enableAiReporting'>;
  dispatch: React.Dispatch<GeneralSettingsAction>;
  onProviderChange: (provider: AiProvider) => void;
  onApiKeyChange: (value: string) => void;
  onBaseUrlChange: (value: string) => void;
  onModelIdChange: (value: string) => void;
  onCheckModel: () => void;
}
const AiSettingsPanel: React.FC<AiSettingsPanelProps> = ({
  animationClass,
  aiProviderOptions,
  currentApiKey,
  currentBaseUrl,
  currentModelId,
  isApiKeyStored,
  validation,
  state,
  dispatch,
  onProviderChange,
  onApiKeyChange,
  onBaseUrlChange,
  onModelIdChange,
  onCheckModel,
}) => {
  const { t } = useTranslation('settings');
  const providerUi = {
    gemini: {
      apiKeyLabel: t('general.geminiApiKey'),
      apiKeyPlaceholder: t('general.apiKeyPlaceholder'),
      apiKeyDescription: t('general.apiKeyDescription'),
      dashboardLabel: t('general.googleAiStudio'),
      dashboardUrl: 'https://makersuite.google.com/app/apikey',
      modelsUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
    },
    openrouter: {
      apiKeyLabel: t('general.openrouterApiKey'),
      apiKeyPlaceholder: t('general.openrouterApiKeyPlaceholder'),
      apiKeyDescription: t('general.openrouterApiKeyDescription'),
      dashboardLabel: t('general.openrouterDashboard'),
      dashboardUrl: 'https://openrouter.ai/keys',
      modelsUrl: 'https://openrouter.ai/models',
    },
    anthropic: {
      apiKeyLabel: t('general.anthropicApiKey'),
      apiKeyPlaceholder: t('general.anthropicApiKeyPlaceholder'),
      apiKeyDescription: t('general.anthropicApiKeyDescription'),
      dashboardLabel: t('general.anthropicConsole'),
      dashboardUrl: 'https://console.anthropic.com/settings/keys',
      modelsUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview',
    },
    openai: {
      apiKeyLabel: t('general.openaiApiKey'),
      apiKeyPlaceholder: t('general.openaiApiKeyPlaceholder'),
      apiKeyDescription: t('general.openaiApiKeyDescription'),
      dashboardLabel: t('general.openaiDashboard'),
      dashboardUrl: 'https://platform.openai.com/api-keys',
      modelsUrl: 'https://developers.openai.com/api/docs/models',
    },
    local: {
      apiKeyLabel: t('general.localApiKey'),
      apiKeyPlaceholder: t('general.localApiKeyPlaceholder'),
      apiKeyDescription: t('general.localApiKeyDescription'),
      dashboardLabel: '',
      dashboardUrl: '',
      modelsUrl: '',
    },
  }[state.aiProvider];

  return (
    <Card
      className={cn(
        'gap-0 overflow-hidden rounded-lg border-border bg-background py-0',
        animationClass,
      )}
    >
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <Sparkles aria-hidden="true" className="size-4 text-praetor" />
          {t('general.aiCapabilities')}
        </CardTitle>
        <CardDescription>{t('general.aiCapabilitiesDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 p-6">
        <ToggleSettingRow
          label={t('general.enableAiReportingLabel')}
          description={t('general.enableAiReportingDescription')}
          checked={state.enableAiReporting}
          onChange={(checked) => dispatch({ type: 'merge', patch: { enableAiReporting: checked } })}
          contentClassName="max-w-md"
        />

        {validation.isAnyAiEnabled && (
          <div className="space-y-6 rounded-md border border-border bg-muted/40 p-4 animate-in fade-in slide-in-from-top-2">
            <Field className="max-w-md">
              <FieldLabel htmlFor="general-ai-provider">{t('general.aiProviderLabel')}</FieldLabel>
              <SelectControl
                id="general-ai-provider"
                options={aiProviderOptions}
                value={state.aiProvider}
                onChange={(val) => onProviderChange(val as AiProvider)}
              />
              <FieldDescription>{t('general.aiProviderDescription')}</FieldDescription>
            </Field>

            {state.aiProvider === 'local' && (
              <Field data-invalid={validation.isBaseUrlMissing ? 'true' : undefined}>
                <FieldLabel htmlFor="general-ai-base-url" required>
                  {t('general.localBaseUrl')}
                </FieldLabel>
                <Input
                  id="general-ai-base-url"
                  type="url"
                  value={currentBaseUrl}
                  onChange={(event) => onBaseUrlChange(event.target.value)}
                  placeholder={t('general.localBaseUrlPlaceholder')}
                  aria-invalid={validation.isBaseUrlMissing || undefined}
                />
                {validation.isBaseUrlMissing && (
                  <p className="text-xs font-medium text-destructive">
                    {t('general.localBaseUrlRequired')}
                  </p>
                )}
                <FieldDescription>{t('general.localBaseUrlDescription')}</FieldDescription>
              </Field>
            )}

            <div className="space-y-2">
              <SecretField
                id="general-ai-api-key"
                label={providerUi.apiKeyLabel}
                value={currentApiKey}
                onChange={onApiKeyChange}
                isStored={isApiKeyStored}
                isReplacing={isApiKeyStored && currentApiKey !== MASKED_SECRET}
                onStartReplace={() => onApiKeyChange('')}
                onCancelReplace={() => onApiKeyChange(MASKED_SECRET)}
                storedLabel={t('general.apiKeyStored')}
                storedHelp={t('general.apiKeyStoredHelp')}
                placeholder={providerUi.apiKeyPlaceholder}
                required={state.aiProvider !== 'local'}
                error={validation.isApiKeyMissing ? t('general.apiKeyRequired') : undefined}
                testId="general-ai-api-key"
              />
              <FieldDescription>
                {providerUi.apiKeyDescription}
                {providerUi.dashboardUrl && (
                  <>
                    {' '}
                    <a
                      href={providerUi.dashboardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-praetor hover:underline"
                    >
                      {providerUi.dashboardLabel}
                    </a>
                    .
                  </>
                )}
              </FieldDescription>
            </div>

            <AiModelField
              state={state}
              validation={validation}
              currentModelId={currentModelId}
              currentBaseUrl={currentBaseUrl}
              currentApiKey={currentApiKey}
              modelsUrl={providerUi.modelsUrl}
              onModelIdChange={onModelIdChange}
              onCheckModel={onCheckModel}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const GeneralSettingsSubmit: React.FC<{
  disabled: boolean;
  isSaving: boolean;
  isSaved: boolean;
}> = ({ disabled, isSaving, isSaved }) => {
  const { t } = useTranslation('settings');
  const {
    Icon: SubmitIcon,
    iconClass,
    label,
  } = isSaving
    ? { Icon: Loader2, iconClass: 'animate-spin', label: t('general.saving') }
    : isSaved
      ? { Icon: Check, iconClass: undefined, label: t('general.changesSaved') }
      : { Icon: Save, iconClass: undefined, label: t('general.saveConfiguration') };

  return (
    <div className="flex justify-end pt-4">
      <Button type="submit" disabled={disabled}>
        <SubmitIcon aria-hidden="true" className={iconClass} />
        {label}
      </Button>
    </div>
  );
};

const createRilOptionActions = (dispatch: React.Dispatch<GeneralSettingsAction>) => ({
  updateNote: (index: number, field: keyof RilNoteOption, value: string) => {
    dispatch({
      type: 'setRilNoteOptions',
      updater: (prev) =>
        prev.map((option, optionIndex) =>
          optionIndex === index ? { ...option, [field]: value } : option,
        ),
    });
  },
  addNote: () => {
    dispatch({
      type: 'setRilNoteOptions',
      updater: (prev) => [...prev, { value: '', label: '', draftId: createRilDraftId('note') }],
    });
  },
  removeNote: (index: number) => {
    dispatch({
      type: 'setRilNoteOptions',
      updater: (prev) =>
        prev.length > 1 ? prev.filter((_, optionIndex) => optionIndex !== index) : prev,
    });
  },
  updateTransfer: (index: number, value: string) => {
    dispatch({
      type: 'setRilTransferOptions',
      updater: (prev) =>
        prev.map((option, optionIndex) => (optionIndex === index ? { ...option, value } : option)),
    });
  },
  addTransfer: () => {
    dispatch({
      type: 'setRilTransferOptions',
      updater: (prev) => [...prev, { value: '', draftId: createRilDraftId('transfer') }],
    });
  },
  removeTransfer: (index: number) => {
    dispatch({
      type: 'setRilTransferOptions',
      updater: (prev) =>
        prev.length > 1 ? prev.filter((_, optionIndex) => optionIndex !== index) : prev,
    });
  },
});

const GeneralSettings: React.FC<GeneralSettingsProps> = ({
  settings,
  onUpdate,
  branding,
  onBrandingChange,
}) => {
  const { t } = useTranslation('settings');
  const AI_PROVIDER_OPTIONS: Option[] = [
    { id: 'gemini', name: t('general.aiProviders.gemini') },
    { id: 'openrouter', name: t('general.aiProviders.openrouter') },
    { id: 'anthropic', name: t('general.aiProviders.anthropic') },
    { id: 'openai', name: t('general.aiProviders.openai') },
    { id: 'local', name: t('general.aiProviders.local') },
  ];
  const [state, dispatch] = useReducer(generalSettingsReducer, INITIAL_GENERAL_SETTINGS_STATE);
  const modelCheckRequestIdRef = useRef(0);
  const modelCheckTargetRef = useRef<{
    provider: AiProvider;
    apiKey?: string;
    baseUrl?: string;
    modelId: string;
  } | null>(null);
  const {
    currency,
    dailyLimit,
    startOfWeek,
    treatSaturdayAsHoliday,
    allowWeekendSelection,
    defaultLocation,
    rilCompanyName,
    rilDefaultStartTime,
    rilDefaultExitTime,
    rilLunchBreakMinutes,
    rilNoteOptions,
    rilTransferOptions,
    enableAiReporting,
    aiProvider,
    modelCheck,
    activeTab,
    isSaving,
    isSaved,
  } = state;
  const [loadedSettings, setLoadedSettings] = useState<IGeneralSettings | null>(null);

  const handleTabChange = (id: TabId) => {
    if (id === activeTab) return;
    dispatch({
      type: 'merge',
      patch: { activeTab: id },
    });
  };

  if (loadedSettings !== settings) {
    // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- React-supported prop snapshot adjustment; no updater callback is involved.
    setLoadedSettings(settings);
    dispatch({
      type: 'merge',
      patch: createGeneralSettingsPatch(settings),
    });
  }

  const providerFields = AI_PROVIDER_FIELDS[aiProvider];
  const currentApiKey = state[providerFields.apiKey];
  const isApiKeyStored = settings[providerFields.apiKey] === MASKED_SECRET;
  const currentBaseUrl = aiProvider === 'local' ? state.localBaseUrl : '';
  const currentModelId = state[providerFields.modelId];

  useEffect(() => {
    modelCheckTargetRef.current = {
      provider: aiProvider,
      ...(currentApiKey === MASKED_SECRET ? {} : { apiKey: currentApiKey }),
      baseUrl: aiProvider === 'local' ? currentBaseUrl : undefined,
      modelId: currentModelId,
    };
  }, [aiProvider, currentApiKey, currentBaseUrl, currentModelId]);

  const invalidateModelCheck = () => {
    modelCheckRequestIdRef.current += 1;
  };

  const handleProviderChange = (provider: AiProvider) => {
    invalidateModelCheck();
    dispatch({
      type: 'merge',
      patch: { aiProvider: provider, modelCheck: { state: 'idle' } },
    });
  };

  const handleApiKeyChange = (value: string) => {
    invalidateModelCheck();
    dispatch({
      type: 'merge',
      patch: {
        [providerFields.apiKey]: value,
        modelCheck: { state: 'idle' },
      },
    });
  };

  const handleModelIdChange = (value: string) => {
    invalidateModelCheck();
    dispatch({
      type: 'merge',
      patch: {
        [providerFields.modelId]: value,
        modelCheck: { state: 'idle' },
      },
    });
  };

  const handleBaseUrlChange = (value: string) => {
    invalidateModelCheck();
    dispatch({
      type: 'merge',
      patch: { localBaseUrl: value, modelCheck: { state: 'idle' } },
    });
  };

  const {
    isApiKeyMissing,
    isBaseUrlMissing,
    isModelMissing,
    isModelNotFound,
    isAnyAiEnabled,
    invalid,
  } = getAiValidation({
    enableAiReporting,
    aiProvider,
    currentApiKey,
    currentBaseUrl,
    currentModelId,
    modelCheck,
  });

  const handleCheckModel = async () => {
    if (
      (aiProvider !== 'local' && !currentApiKey.trim()) ||
      (aiProvider === 'local' && !currentBaseUrl.trim()) ||
      !currentModelId.trim()
    )
      return;
    const requestId = modelCheckRequestIdRef.current + 1;
    modelCheckRequestIdRef.current = requestId;
    const target = {
      provider: aiProvider,
      ...(currentApiKey === MASKED_SECRET ? {} : { apiKey: currentApiKey }),
      ...(aiProvider === 'local' ? { baseUrl: currentBaseUrl } : {}),
      modelId: currentModelId,
    };
    const isCurrentRequest = () => {
      const currentTarget = modelCheckTargetRef.current;
      return (
        modelCheckRequestIdRef.current === requestId &&
        currentTarget?.provider === target.provider &&
        currentTarget.apiKey === target.apiKey &&
        currentTarget.baseUrl === target.baseUrl &&
        currentTarget.modelId === target.modelId
      );
    };
    dispatch({ type: 'merge', patch: { modelCheck: { state: 'checking' } } });
    try {
      const res = await api.ai.validateModel(target);
      if (!isCurrentRequest()) return;
      if (res.ok) {
        dispatch({ type: 'merge', patch: { modelCheck: { state: 'ok' } } });
      } else if (res.code === 'NOT_FOUND') {
        dispatch({
          type: 'merge',
          patch: { modelCheck: { state: 'not_found', message: res.message || '' } },
        });
      } else {
        dispatch({
          type: 'merge',
          patch: { modelCheck: { state: 'error', message: res.message || '' } },
        });
      }
    } catch (err) {
      if (!isCurrentRequest()) return;
      dispatch({
        type: 'merge',
        patch: { modelCheck: { state: 'error', message: (err as Error).message } },
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    dispatch({ type: 'merge', patch: { isSaving: true } });
    try {
      await onUpdate(createGeneralSettingsUpdate(state));
      dispatch({ type: 'merge', patch: { isSaved: true } });
      setTimeout(() => dispatch({ type: 'merge', patch: { isSaved: false } }), 3000);
    } catch (err) {
      console.error('Failed to save general settings:', err);
    } finally {
      dispatch({ type: 'merge', patch: { isSaving: false } });
    }
  };

  const hasChanges = hasGeneralSettingsChanges(state, settings);

  const submitDisabled = isSaving || invalid || (!hasChanges && !isSaved);
  const rilOptionActions = createRilOptionActions(dispatch);

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <PageHeader title={t('general.pageTitle')} />

      <GeneralSettingsTabs activeTab={activeTab} onTabChange={handleTabChange} />

      <form onSubmit={handleSave} className="space-y-8">
        {activeTab === 'localization' && (
          <LocalizationSettingsPanel animationClass="" currency={currency} dispatch={dispatch} />
        )}

        {activeTab === 'tracking' && (
          <TrackingSettingsPanel
            animationClass=""
            state={{
              dailyLimit,
              startOfWeek,
              treatSaturdayAsHoliday,
              allowWeekendSelection,
              defaultLocation,
              rilCompanyName,
              rilDefaultStartTime,
              rilDefaultExitTime,
              rilLunchBreakMinutes,
              rilNoteOptions,
              rilTransferOptions,
            }}
            dispatch={dispatch}
            onUpdateNote={rilOptionActions.updateNote}
            onAddNote={rilOptionActions.addNote}
            onRemoveNote={rilOptionActions.removeNote}
            onUpdateTransfer={rilOptionActions.updateTransfer}
            onAddTransfer={rilOptionActions.addTransfer}
            onRemoveTransfer={rilOptionActions.removeTransfer}
          />
        )}

        {activeTab === 'ai' && (
          <AiSettingsPanel
            animationClass=""
            aiProviderOptions={AI_PROVIDER_OPTIONS}
            currentApiKey={currentApiKey}
            currentBaseUrl={currentBaseUrl}
            currentModelId={currentModelId}
            isApiKeyStored={isApiKeyStored}
            validation={{
              isAnyAiEnabled,
              isApiKeyMissing: isApiKeyMissing,
              isBaseUrlMissing: isBaseUrlMissing,
              isModelMissing: isModelMissing,
              isModelNotFound,
            }}
            state={{ aiProvider, modelCheck, enableAiReporting }}
            dispatch={dispatch}
            onProviderChange={handleProviderChange}
            onApiKeyChange={handleApiKeyChange}
            onBaseUrlChange={handleBaseUrlChange}
            onModelIdChange={handleModelIdChange}
            onCheckModel={handleCheckModel}
          />
        )}

        {(activeTab === 'localization' || activeTab === 'tracking' || activeTab === 'ai') && (
          <GeneralSettingsSubmit disabled={submitDisabled} isSaving={isSaving} isSaved={isSaved} />
        )}
      </form>

      {activeTab === 'documentCodes' && <DocumentCodeSettings animationClass="" />}

      {activeTab === 'branding' && (
        <BrandingSettings branding={branding} onChange={onBrandingChange} animationClass="" />
      )}
    </div>
  );
};

export default GeneralSettings;

function getAiValidation({
  enableAiReporting,
  aiProvider,
  currentApiKey,
  currentBaseUrl,
  currentModelId,
  modelCheck,
}: {
  enableAiReporting: boolean;
  aiProvider: string;
  currentApiKey: string;
  currentBaseUrl: string;
  currentModelId: string;
  modelCheck: { state: ModelCheckState; message?: string };
}) {
  const isAnyAiEnabled = enableAiReporting;
  const isApiKeyMissing = isAnyAiEnabled && aiProvider !== 'local' && !currentApiKey.trim();
  const isBaseUrlMissing = isAnyAiEnabled && aiProvider === 'local' && !currentBaseUrl.trim();
  const isModelMissing = isAnyAiEnabled && !currentModelId.trim();
  const isModelNotFound = isAnyAiEnabled && modelCheck.state === 'not_found';
  return {
    isApiKeyMissing,
    isBaseUrlMissing,
    isModelMissing,
    isModelNotFound,
    isAnyAiEnabled,
    invalid: isApiKeyMissing || isBaseUrlMissing || isModelMissing || isModelNotFound,
  };
}

function AiModelField({
  state,
  validation,
  currentModelId,
  currentBaseUrl,
  currentApiKey,
  modelsUrl,
  onModelIdChange,
  onCheckModel,
}: Pick<
  AiSettingsPanelProps,
  | 'state'
  | 'validation'
  | 'currentModelId'
  | 'currentBaseUrl'
  | 'currentApiKey'
  | 'onModelIdChange'
  | 'onCheckModel'
> & { modelsUrl?: string | null }) {
  const { t } = useTranslation('settings');
  const invalidModel = validation.isModelMissing || validation.isModelNotFound;
  const checking = state.modelCheck.state === 'checking';
  const providerTarget = state.aiProvider === 'local' ? currentBaseUrl : currentApiKey;
  return (
    <Field data-invalid={invalidModel ? 'true' : undefined}>
      <FieldLabel htmlFor="general-ai-model" required>
        {t('general.modelIdLabel')}
      </FieldLabel>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="general-ai-model"
          type="text"
          value={currentModelId}
          onChange={(e) => onModelIdChange(e.target.value)}
          placeholder={t('general.modelIdPlaceholder')}
          aria-invalid={invalidModel || undefined}
          className={cn(
            (validation.isModelMissing || state.modelCheck.state === 'not_found') &&
              'border-destructive focus-visible:ring-destructive/30',
            state.modelCheck.state === 'ok' &&
              'border-emerald-500 focus-visible:ring-emerald-500/30',
            state.modelCheck.state === 'error' &&
              'border-amber-500 focus-visible:ring-amber-500/30',
          )}
        />
        <Button
          type="button"
          variant="outline"
          onClick={onCheckModel}
          disabled={checking || !providerTarget.trim() || !currentModelId.trim()}
        >
          {checking ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Sparkles aria-hidden="true" />
          )}
          {checking ? t('general.checkingModel') : t('general.checkModel')}
        </Button>
      </div>
      <ModelCheckFeedback missing={validation.isModelMissing} status={state.modelCheck.state} />
      <FieldDescription>
        {t('general.modelIdDescription')}
        {modelsUrl && (
          <>
            {' '}
            <a
              href={modelsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-praetor hover:underline"
            >
              {t('general.modelIdHelpLink')}
            </a>
            .
          </>
        )}
      </FieldDescription>
    </Field>
  );
}

function ModelCheckFeedback({ missing, status }: { missing: boolean; status: ModelCheckState }) {
  const { t } = useTranslation('settings');
  return (
    <>
      {' '}
      {missing && (
        <p className="text-xs font-medium text-destructive">{t('general.modelIdRequired')}</p>
      )}
      {status === 'ok' && (
        <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
          <Check aria-hidden="true" className="size-3.5" />
          {t('general.modelVerified')}
        </p>
      )}
      {status === 'not_found' && (
        <p className="text-xs font-medium text-destructive">{t('general.modelNotFound')}</p>
      )}
      {status === 'error' && (
        <p className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
          <TriangleAlert aria-hidden="true" className="size-3.5" />
          {t('general.modelCheckError')}
        </p>
      )}
    </>
  );
}
