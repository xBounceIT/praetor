import { fetchApi } from './client';

const QUOTE_COMMUNICATION_CHANNEL_ICONS = [
  'comments',
  'envelope',
  'globe',
  'phone',
  'video',
  'whatsapp',
] as const;
export type QuoteCommunicationChannelIcon = (typeof QUOTE_COMMUNICATION_CHANNEL_ICONS)[number];

export interface QuoteCommunicationChannel {
  id: string;
  name: string;
  icon: QuoteCommunicationChannelIcon;
  isDefault: boolean;
  createdAt?: number;
  updatedAt?: number;
  clientQuoteCount: number;
  supplierQuoteCount: number;
  totalQuoteCount: number;
}

export interface ChannelIntent {
  key: string;
  updatedAt?: number;
}
export type ChannelInput = Pick<QuoteCommunicationChannel, 'name' | 'icon'>;
export interface ChannelActions {
  onCreate: (data: ChannelInput, intent: ChannelIntent) => Promise<void>;
  onUpdate: (id: string, data: ChannelInput, intent: ChannelIntent) => Promise<void>;
  onDelete: (id: string, intent: ChannelIntent) => Promise<void>;
}

const base = '/sales/quote-communication-channels';
const options = (intent?: ChannelIntent) =>
  intent ? { headers: { 'Idempotency-Key': intent.key } } : {};
export const quoteCommunicationChannelsApi = {
  list: () => fetchApi<QuoteCommunicationChannel[]>(base),
  create: (data: ChannelInput, intent?: ChannelIntent) =>
    fetchApi<QuoteCommunicationChannel>(base, {
      method: 'POST',
      ...options(intent),
      body: JSON.stringify(data),
    }),
  update: (id: string, data: ChannelInput, intent?: ChannelIntent) =>
    fetchApi<QuoteCommunicationChannel>(base + '/' + encodeURIComponent(id), {
      method: 'PUT',
      ...options(intent),
      body: JSON.stringify({ ...data, updatedAt: intent?.updatedAt }),
    }),
  delete: (id: string, intent?: ChannelIntent) =>
    fetchApi<void>(
      base +
        '/' +
        encodeURIComponent(id) +
        (intent?.updatedAt === undefined ? '' : '?updatedAt=' + intent.updatedAt),
      { method: 'DELETE', ...options(intent) },
    ),
};
