import { z } from 'zod';

/**
 * Shared zod pieces. Optional text fields arrive as '' from a form; they are
 * stored as NULL so "not set" has exactly one spelling in the database.
 */
export const optionalText = (max) =>
  z.string().trim().max(max).nullish().transform((v) => v || null);

export const optionalUrl = optionalText(2000).refine(
  (v) => v === null || /^https?:\/\/\S+$/i.test(v),
  { message: 'Use a full link starting with http:// or https://' },
);

export const optionalDate = z.iso.date().nullish().transform((v) => v ?? null);

export const uuid = z.uuid();

/** A route param that is not a uuid is a 404, not a Postgres cast error. */
export const idParam = z.object({ id: uuid });

/** Turn a camelCase body into a snake_case row, keeping only keys that were sent. */
export function toRow(body, map) {
  const row = {};
  for (const [key, column] of Object.entries(map)) {
    if (body[key] !== undefined) row[column] = body[key];
  }
  return row;
}

export function ianaTimezone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}

/** The browser's own zone, sent as X-Time-Zone. Advisory, so validated. */
export const requestTimezone = (req) => ianaTimezone(String(req.get('X-Time-Zone') ?? 'UTC').slice(0, 64));

/** YYYY-MM-DD for "today" in the given zone. */
export function localDate(tz, offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
