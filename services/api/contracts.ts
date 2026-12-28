import type { TablePageSize } from '../../utils/tablePageSize';

export type RilWeekday = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday';
export type RilWeekdayTransferDefaults = Partial<Record<RilWeekday, string>>;

export type SettingsUpdate = Partial<Settings> & {
  expectedRilWeekdayTransferDefaults?: RilWeekdayTransferDefaults;
  expectedProfile?: Partial<Pick<Settings, 'fullName' | 'email'>>;
};

export interface Settings {
  fullName: string;
  email: string;
  language?: 'en' | 'it' | 'auto';
  rilWeekdayTransferDefaults?: RilWeekdayTransferDefaults;
  density?: 'auto' | 'standard' | 'compact';
  defaultTableRowsPerPage?: TablePageSize | null;
}

// The five user-editable fields of one RIL row, persisted as a draft.
export interface RilDraftRow {
  entrance: string;
  exit: string;
  notes: string;
  transfer: string;
  code: string;
}

export interface RilDraft {
  version?: string;
  monthKey: string;
  // Keyed by day-of-month (stringified 1..31); sparse.
  rows: Record<string, RilDraftRow>;
  updatedAt: string | null;
}

export interface PersonalAccessToken {
  tokenPrefix: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  token?: string;
}

export type ReportChatStreamStartEvent = {
  sessionId: string;
  messageId: string;
};

export type ReportChatStreamDoneEvent = {
  sessionId: string;
  text: string;
  thoughtContent?: string;
  technicalInfo?: import('../../types').ReportChatTechnicalInfo;
};

export type ReportChatStreamHandlers = {
  onStart?: (payload: ReportChatStreamStartEvent) => void;
  onThoughtDelta?: (delta: string) => void;
  onAnswerDelta?: (delta: string) => void;
  onThoughtDone?: () => void;
};
