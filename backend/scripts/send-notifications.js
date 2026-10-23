/*
 * Callback's notifications. Each run sends two things, in this order:
 *
 *   1. Interview reminders - about 12 hours before each round, moved to 10 pm
 *      the evening before when that would land in quiet hours (10 pm - 8 am).
 *   2. The daily notification - at each person's chosen hour, in their own time
 *      zone, at most once a day, only when there is something to act on.
 *
 * Run on a schedule (the GitHub Action runs it every 30 minutes).
 *
 * It lives outside the API server on purpose: this is the only piece that needs
 * the service-role key, and the process answering browser requests never holds
 * one. It has no rights on any table, only EXECUTE on SECURITY DEFINER
 * functions from db/04_notifications.sql.
 *
 *   npm run notify            # as the schedule would
 *   npm run notify -- --now   # daily notification ignores the time of day
 *
 * --now (or NOTIFY_IGNORE_TIME=true, which a manual "Run workflow" sets) only
 * skips the time-of-day check of the daily notification. Once a day still
 * holds, and interview reminders always follow their own timing.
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

const ignoreTime = process.argv.includes('--now') || process.env.NOTIFY_IGNORE_TIME === 'true';

const app = (path = '/') => new URL(path, APP_URL).toString();

/** "2:30 pm", in the recipient's own time zone. */
const timeIn = (iso, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "today" / "tomorrow" / "on Mon 26 Oct", as the recipient's calendar sees it. */
function dayWord(iso, timeZone) {
  const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const at = new Date(iso);
  if (ymd(at) === ymd(new Date())) return 'today';
  if (ymd(at) === ymd(new Date(Date.now() + 864e5))) return 'tomorrow';
  return `on ${new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at)}`;
}

/** "in about 12 hours" / "in about 45 minutes". */
function startsIn(iso) {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  return minutes >= 90 ? `in about ${plural(Math.round(minutes / 60), 'hour')}` : `in about ${plural(minutes, 'minute')}`;
}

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

/*
 * How long the push service keeps trying an offline phone (TTL, seconds), and
 * how hard it pushes an idle one (urgency).
 *
 * The push service accepts the message on our behalf, so a phone that stays
 * offline past the TTL never gets it and we never hear about it. The TTL is
 * therefore set to when the message stops being useful:
 *   - an interview reminder lives until the interview starts, so a phone that
 *     comes back online late still gets it, and one that comes back after the
 *     interview never shows a stale reminder;
 *   - the daily notification lives until midnight in the person's own zone.
 *
 * Reminders go as `high`, which Android and iOS deliver straight away even to a
 * phone dozing in battery saver; the daily notification can wait for the next
 * wake-up, so it stays `normal` and spares the battery.
 */
const MIN_TTL = 60;

const secondsUntil = (iso) => Math.max(MIN_TTL, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));

function secondsUntilLocalMidnight(timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, Number(p.value)]),
  );
  return Math.max(MIN_TTL, 86_400 - (parts.hour * 3600 + parts.minute * 60 + parts.second));
}

/** Encrypts and sends one push. Returns what happened, and forgets dead devices. */
async function push(row, message, kind, { ttl, urgency }) {
  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      JSON.stringify(message),
      { TTL: ttl, urgency },
    );
    return 'sent';
  } catch (err) {
    // 404/410: the install is gone for good. Anything else is worth a retry.
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      await db.rpc('forget_push', { p_id: row.subscription_id });
      return 'dropped';
    }
    await db.rpc('record_notification', { p_id: row.subscription_id, p_ok: false, p_kind: kind });
    console.error(`push failed (${err?.statusCode ?? '?'}):`, err?.body ?? err?.message ?? err);
    return 'failed';
  }
}

const tally = { sent: 0, dropped: 0, failed: 0 };
const counts = {};
const note = (outcome, kind) => {
  tally[outcome] += 1;
  if (outcome === 'sent') counts[kind] = (counts[kind] ?? 0) + 1;
};

/* -- 1. Interview reminders -------------------------------------------------- */

const { data: reminders, error: remindersError } = await db.rpc('due_interview_reminders');
if (remindersError) {
  console.error('Could not read interview reminders:', remindersError.message);
  process.exit(1);
}

for (const row of reminders ?? []) {
  const tz = row.timezone || 'UTC';
  const message = {
    title: `Interview ${dayWord(row.scheduled_at, tz)} at ${timeIn(row.scheduled_at, tz)}`,
    body: `${row.company} - ${row.title}. Starts ${startsIn(row.scheduled_at)}.`,
    url: app('/interviews'),
    // Per interview, so it never replaces (or is replaced by) another notification.
    tag: `callback-interview-${row.interview_id}`,
  };
  const outcome = await push(row, message, 'interview_reminder', {
    ttl: secondsUntil(row.scheduled_at),
    urgency: 'high',
  });
  if (outcome === 'sent') {
    await db.rpc('record_interview_reminder', {
      p_interview_id: row.interview_id,
      p_subscription_id: row.subscription_id,
      p_scheduled_at: row.scheduled_at,
    });
  }
  note(outcome, 'interview_reminder');
}

/* -- 2. The daily notification ---------------------------------------------- */

// Read after the reminders, so a device dropped above is not tried again.
const { data: due, error } = await db.rpc('due_notifications', { p_ignore_hour: ignoreTime });
if (error) {
  console.error('Could not read who is due:', error.message);
  process.exit(1);
}

for (const row of due ?? []) {
  const write = COPY[row.kind];
  // A kind the database knows and this deploy does not: skip rather than guess.
  // The device keeps its last_sent_at, so it is simply due again next time.
  if (!write) {
    console.error(`unknown notification kind "${row.kind}", skipping`);
    continue;
  }

  const { title, body, url } = write(row.data ?? {}, row.timezone || 'UTC');
  const outcome = await push(row, { title, body, url, tag: `callback-${row.kind}` }, row.kind, {
    ttl: secondsUntilLocalMidnight(row.timezone || 'UTC'),
    urgency: 'normal',
  });
  if (outcome === 'sent') {
    await db.rpc('record_notification', { p_id: row.subscription_id, p_ok: true, p_kind: row.kind });
  }
  note(outcome, row.kind);
}

const total = (reminders?.length ?? 0) + (due?.length ?? 0);
if (total === 0) {
  console.log(ignoreTime
    ? 'Nothing to send: no interview reminders are due, and nobody has something new today (or they were already notified).'
    : 'Nobody is due right now.');
} else {
  const breakdown = Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  console.log(`sent ${tally.sent} (${breakdown}), dropped ${tally.dropped} dead, ${tally.failed} failed, of ${total} due.`);
}
if (ignoreTime) console.log('(manual run: the daily notification ignored the time of day)');
