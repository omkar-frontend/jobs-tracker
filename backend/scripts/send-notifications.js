/*
 * The daily notification.
 *
 * Run on a schedule (the GitHub Action runs it every 30 minutes). Each run asks
 * the database who is due right now - their chosen hour, in their own time
 * zone, nothing sent yet today - and what about, then pushes to each device.
 *
 * It lives outside the API server on purpose: this is the only piece that needs
 * the service-role key, and the process answering browser requests never holds
 * one. It has no rights on any table, only EXECUTE on three SECURITY DEFINER
 * functions from db/04_notifications.sql: due_notifications(),
 * record_notification() and forget_push().
 *
 *   npm run notify
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY,
 *      VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: URL),
 *      APP_URL (where a tapped notification opens), SUPABASE_DB_SCHEMA.
 */
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY,
  VAPID_SUBJECT,
  APP_URL = 'http://localhost:5174',
  SUPABASE_DB_SCHEMA = 'job_tracker',
} = process.env;

const missing = Object.entries({
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT,
}).filter(([, v]) => !v).map(([k]) => k);

if (missing.length) {
  console.error(`Missing env: ${missing.join(', ')}`);
  process.exit(1);
}

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: SUPABASE_DB_SCHEMA },
});

const app = (path = '/') => new URL(path, APP_URL).toString();

/** "2:30 pm", in the recipient's own time zone. */
const timeIn = (iso, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/*
 * What each kind says. Written to be read on a lock screen with the app closed:
 * the useful fact first, no exclamation marks, nothing that scolds.
 *
 * `tag` is per kind, so a follow-up notice cannot silently replace an unread
 * interview reminder, while two of the same kind collapse instead of stacking.
 */
const COPY = {
  interview: (d, tz) => ({
    title: `Interview ${d.day} at ${timeIn(d.at, tz)}`,
    body: `${d.company} - ${d.title}.${d.count > 1 ? ` ${plural(d.count - 1, 'more round')} coming up too.` : ' Good luck.'}`,
    url: app('/interviews'),
  }),
  followups: (d) => ({
    title: d.count === 1 ? 'A follow-up is due' : `${d.count} follow-ups are due`,
    body: `${d.next_action || 'Next step'} - ${d.company}${d.overdue ? ' (overdue)' : ''}.${d.count > 1 ? ` And ${d.count - 1} more.` : ''}`,
    url: app('/'),
  }),
  weekly_recap: (d) => ({
    title: `Last week: ${plural(d.applied, 'application')}`,
    body: d.applied >= d.goal
      ? `Goal of ${d.goal} met. New week starts today.`
      : `Goal was ${d.goal}. A fresh week starts today.`,
    url: app('/'),
  }),
};

const { data: due, error } = await db.rpc('due_notifications');
if (error) {
  console.error('Could not read who is due:', error.message);
  process.exit(1);
}

if (!due?.length) {
  console.log('Nobody is due right now.');
  process.exit(0);
}

let sent = 0;
let dropped = 0;
let failed = 0;
const counts = {};

for (const row of due) {
  const write = COPY[row.kind];
  // A kind the database knows and this deploy does not: skip rather than guess.
  // The device keeps its last_sent_at, so it is simply due again next time.
  if (!write) {
    console.error(`unknown notification kind "${row.kind}", skipping`);
    continue;
  }

  const { title, body, url } = write(row.data ?? {}, row.timezone || 'UTC');
  const payload = JSON.stringify({ title, body, url, tag: `callback-${row.kind}` });

  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      payload,
      // Held at most this long for an offline device: tomorrow's interview
      // reminder arriving the day after is worse than none.
      { TTL: 3 * 60 * 60, urgency: 'normal' },
    );
    await db.rpc('record_notification', { p_id: row.subscription_id, p_ok: true, p_kind: row.kind });
    counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    sent += 1;
  } catch (err) {
    // 404/410: the install is gone for good. Anything else is worth a retry.
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      await db.rpc('forget_push', { p_id: row.subscription_id });
      dropped += 1;
    } else {
      await db.rpc('record_notification', { p_id: row.subscription_id, p_ok: false, p_kind: row.kind });
      failed += 1;
      console.error(`push failed (${err?.statusCode ?? '?'}):`, err?.body ?? err?.message ?? err);
    }
  }
}

const breakdown = Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
console.log(`sent ${sent} (${breakdown}), dropped ${dropped} dead, ${failed} failed, of ${due.length} due.`);
