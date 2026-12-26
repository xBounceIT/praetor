const padDatePart = (value: number) => String(value).padStart(2, '0');

const DATE_TIME_SEPARATOR = /[T ]/;
const datePartsFormatters = new Map<string, Intl.DateTimeFormat>();

export const getDatePartsFormatter = (timeZone: string) => {
  const cached = datePartsFormatters.get(timeZone);
  if (cached) return cached;
  // react-doctor-disable-next-line react-doctor/js-hoist-intl -- The formatter cannot be static because the time zone is dynamic; this cache constructs it only once per zone.
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  datePartsFormatters.set(timeZone, formatter);
  return formatter;
};

export const isoDateInTimeZone = (now: Date, timeZone?: string): string => {
  if (!timeZone) return now.toISOString().slice(0, 10);
  const parts = getDatePartsFormatter(timeZone).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};

const extractDateOnlyString = (value: string) => {
  const separatorIndex = value.search(DATE_TIME_SEPARATOR);
  return separatorIndex >= 0 ? value.slice(0, separatorIndex) : value;
};

export const formatLocalDateOnly = (date: Date) => {
  const year = date.getFullYear();
  const month = padDatePart(date.getMonth() + 1);
  const day = padDatePart(date.getDate());
  return `${year}-${month}-${day}`;
};

export const parseLocalDateOnly = (dateOnly: string): Date => {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(year, month - 1, day);
};

export const normalizeNullableDateOnly = (value: unknown, fieldName: string) => {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return formatLocalDateOnly(value);
  if (typeof value === 'string') return extractDateOnlyString(value);
  throw new TypeError(`Invalid date value for ${fieldName}`);
};

export const requireDateOnly = (value: unknown, fieldName: string): string => {
  const normalized = normalizeNullableDateOnly(value, fieldName);
  if (!normalized) throw new TypeError(`Invalid date value for ${fieldName}`);
  return normalized;
};

export const todayLocalDateOnly = (now: Date = new Date()) => formatLocalDateOnly(now);

export const isPastLocalDate = (dateOnly: string, now: Date = new Date()) =>
  extractDateOnlyString(dateOnly) < formatLocalDateOnly(now);
