import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, parseISO } from 'date-fns';

/** YYYY-MM-DD in the browser's own zone. */
export const todayISO = () => format(new Date(), 'yyyy-MM-dd');

/** A `date` column ('2026-10-21') is a calendar day, not an instant: parse it as local. */
export const parseDay = (day: string) => parseISO(day);

export function formatDay(day: string | null | undefined, pattern = 'd MMM yyyy') {
  return day ? format(parseDay(day), pattern) : '';
}

/** "today", "tomorrow", "in 3 days", "2 days overdue". */
export function relativeDay(day: string) {
  const diff = differenceInCalendarDays(parseDay(day), new Date());
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days overdue`;
}

export const isOverdue = (day: string | null) => !!day && differenceInCalendarDays(parseDay(day), new Date()) < 0;
export const isDueSoon = (day: string | null) => !!day && differenceInCalendarDays(parseDay(day), new Date()) <= 0;

export function formatWhen(iso: string | null | undefined) {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (isToday(d)) return `Today, ${format(d, 'h:mm a')}`;
  if (isTomorrow(d)) return `Tomorrow, ${format(d, 'h:mm a')}`;
  return format(d, 'EEE d MMM, h:mm a');
}

export const ago = (iso: string) => formatDistanceToNowStrict(new Date(iso), { addSuffix: true });

/** ISO instant -> value for <input type="datetime-local">, in local time. */
export const toLocalInput = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : '');
/** <input type="datetime-local"> value -> ISO instant with offset. */
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

const compact = (n: number, currency: string) => {
  if (currency === 'INR') {
    if (n >= 1e7) return `${+(n / 1e7).toFixed(2)} Cr`;
    if (n >= 1e5) return `${+(n / 1e5).toFixed(1)} L`;
  }
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
};

/** "₹12 L – 18 L", "$120K+", or '' when nothing was entered. */
export function formatSalary(min: number | string | null, max: number | string | null, currency: string) {
  const symbol = (() => {
    try {
      return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
    } catch {
      return currency;
    }
  })();
  const lo = min == null ? null : Number(min);
  const hi = max == null ? null : Number(max);
  if (lo == null && hi == null) return '';
  if (lo != null && hi != null) return lo === hi ? `${symbol}${compact(lo, currency)}` : `${symbol}${compact(lo, currency)} – ${compact(hi, currency)}`;
  if (lo != null) return `${symbol}${compact(lo, currency)}+`;
  return `up to ${symbol}${compact(hi!, currency)}`;
}

export function hostname(url: string | null) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
