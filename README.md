# 📞 Callback - job tracker

Track every application from wishlist to offer: a kanban board you drag cards
across, interview rounds and recruiter contacts per application, follow-up
reminders, and a dashboard that shows which channels actually get you replies.
Light, dark, and follow-the-system themes.

```
JT/
├── backend/          Express 5 API  ·  verifies tokens, talks to the `job_tracker` schema
│   ├── db/           the SQL you paste into Supabase
│   └── src/
└── frontend/         React 19 · Vite 8 · Tailwind v4 · shadcn/ui · supabase-js
```

Same architecture as radius (`GT/`), on the **same Supabase project**:

* **The browser owns the session.** Sign-up, sign-in, sign-out and refresh all
  happen in `supabase.auth`. The API never sees a password.
* **The API only verifies.** It checks the bearer token with Supabase (cached
  60s), then forwards the same token to PostgREST, so every query runs as you.
* **RLS does the enforcing.** No service-role key anywhere. If the API has a bug,
  the database still holds the line.
* **The frontend never queries tables directly.** `supabase-js` in the browser is
  for auth only; all data goes through the API.

An account you already have for radius or jb works here as-is.

---

## 1. Set up the database

Open **Supabase → SQL Editor**, paste **`backend/db/00_all_in_one.sql`**, run it.
It's idempotent, so running it again later is safe.

(It is `01_schema.sql` + `02_functions.sql` + `03_rls.sql` + `04_notifications.sql`
concatenated; run those four in order instead if you prefer.)

> **Already ran an earlier copy?** Run the current `00_all_in_one.sql` again. It
> upgrades in place: it adds the notification columns and table, and changes no
> existing rows.

### ⚠️ Then expose the schema - nothing works until you do

**Project Settings → API → Exposed schemas → add `job_tracker`** (keep `gym`,
`jobs_board` and the rest). Until then every request fails with
`PGRST106 - Invalid schema: job_tracker`.

### Shared-project safety

* Everything lives in its own `job_tracker` schema, so the blanket `REVOKE`s in
  `03_rls.sql` can't touch radius's `gym` or jb's `jobs_board` grants.
* The only object outside the schema is a trigger on `auth.users`, and it is named
  **`on_auth_user_created_job_tracker`**, not `on_auth_user_created`. radius already
  owns that name, and reusing it would have silently dropped radius's trigger.
* Existing users get a profile backfilled when the SQL runs; anyone else gets one
  on first visit.

### Schema

| table | what it holds |
|---|---|
| `profiles` | 1:1 with `auth.users`: `display_name`, `weekly_goal` |
| `applications` | company, role, link, location, work mode, source, **status** (the kanban column), priority, salary range + currency, applied date, next step + due date, notes, `position` (order in column), `archived` |
| `status_events` | every column change with a timestamp, written by a trigger |
| `interviews` | rounds per application: title, type, when, duration, meeting link, outcome, notes |
| `contacts` | recruiters / referrers, optionally linked to an application |

Statuses: `wishlist → applied → screening → interview → offer`, plus the
endings `rejected` and `ghosted`.

### Permissions (GRANT + POLICY - a request must pass both)

| table | `authenticated` may | policy |
|---|---|---|
| `profiles` | select, insert, update | `auth.uid() = id` |
| `applications` | select, insert, update, delete | `auth.uid() = user_id` |
| `interviews` | select, insert, update, delete | `auth.uid() = user_id` |
| `contacts` | select, insert, update, delete | `auth.uid() = user_id` |
| `status_events` | **select only** | `auth.uid() = user_id` |

`anon` has `USAGE` on the schema (PostgREST needs it) and nothing else: no table,
no function.

Two things go beyond "owner only":

* **History can't be forged.** `status_events` has no INSERT/UPDATE/DELETE grant
  and no policy for them. Rows come only from the `tg_log_status` trigger
  (`SECURITY DEFINER`) when an application's status changes, and they leave with
  the application. So the funnel ("reached interview") is something the
  database recorded, not something a client claimed.
* **No hanging rows on someone else's application.** `applications` has
  `unique (id, user_id)` and the child tables reference **`(application_id,
  user_id)`** together. Even with your own `user_id`, you can't attach an
  interview or contact to another person's application id; the foreign key has
  no such row.

Also: an application's `user_id` can't be changed (`freeze_owner` trigger),
moving a card to *applied* or beyond stamps `applied_on` if it's empty, and RLS
is enabled but not forced (so the definer triggers can write).

### Functions

| function | security | callable by | purpose |
|---|---|---|---|
| `pipeline_stats(p_tz)` | invoker | authenticated | everything the dashboard draws, in one call |
| `stage_rank(status)` | - | authenticated | wishlist 0 … offer 4; endings rank nothing |
| `tg_*` | mixed | nobody | triggers |

### Tested

`00_all_in_one.sql` was run (twice, to prove it's idempotent) against Postgres 17
with a stub `auth` schema, then attacked as two users and as `anon`:
cross-user reads and writes, inserting as someone else, handing an application
to another user, attaching an interview to someone else's application,
writing or editing `status_events`, `anon` reading tables or calling functions,
and calling trigger functions directly. Every attack was refused; cascade,
unlink-on-delete and the stats maths checked out.

---

## 2. Supabase Auth settings

Same project as radius, so nothing new here. If "Confirm email" is on, new
sign-ups get "check your inbox" instead of a session.

---

## 3. Run it

```bash
cd backend && npm install && npm run dev     # http://localhost:5002
```

```bash
cd frontend && npm install && npm run dev    # http://localhost:5174
```

Ports are 5002 / 5174 so this runs alongside radius (5001 / 5173).

**`backend/.env`** (already filled in from radius: URL and anon key only)

```
PORT=5002
FRONTEND_URL=http://localhost:5174     # comma-separated list is fine
SUPABASE_URL=…
SUPABASE_ANON_KEY=…
SUPABASE_DB_SCHEMA=job_tracker
```

**`frontend/.env`**

```
VITE_BACKEND_URL=http://localhost:5002
VITE_SUPABASE_URL=…
VITE_SUPABASE_ANON_KEY=…
```

### API

Every route requires `Authorization: Bearer <supabase access token>`. Bodies are
camelCase, responses are the database's snake_case rows.

```
GET    /api/health                              (open)

GET    /api/profile                             PATCH  /api/profile
GET    /api/dashboard                           (stats + follow-ups + upcoming interviews)

GET    /api/applications?archived=false|true|all
GET    /api/applications/:id                    (with interviews, contacts, history)
POST   /api/applications
PATCH  /api/applications/:id                    (also how a card moves: { status, position })
DELETE /api/applications/:id

GET    /api/interviews?scope=upcoming|past|all&applicationId=
POST   /api/interviews      PATCH /api/interviews/:id      DELETE /api/interviews/:id

GET    /api/contacts?applicationId=
POST   /api/contacts        PATCH /api/contacts/:id        DELETE /api/contacts/:id

GET    /api/locations?q=pun&near=IN              (cities)
GET    /api/push/key                             (the VAPID public key)
POST   /api/push/subscribe   DELETE /api/push/subscribe   (this device)
```

---

## 4. Notifications

Same design as radius: the API only stores which devices want notifications,
and a separate scheduled job sends them, so the service-role key never lives in
the process that answers browsers.

**What gets sent.** Two independent things.

*Interview reminders* - one per interview per device, about 12 hours before it
starts: "Interview today at 2:30 pm - Northwind, Round 2. Starts in about 12 hours."
Quiet hours are 10 pm - 8 am in the person's own time zone: if the 12-hour mark
falls inside them, the reminder goes at 10 pm the evening before instead, so a
2:30 pm interview is reminded at 10 pm the night before, never at 2:30 am. No
reminder with under an hour to go; moving an interview earns a fresh one;
cancelled or archived interviews get none. Rules: `interview_reminder_at()` and
`due_interview_reminders()` in `db/04_notifications.sql`.

*The daily notification* - at most one per device per day, at the hour the
person picks in Settings (read in their own time zone; the send window is that
hour and the next, because scheduled runs are late), and only when there is
something to act on. In priority order:

1. **Interview** today or tomorrow: "Interview tomorrow at 2:30 pm - Northwind, Round 2."
2. **Follow-ups** due today or overdue: "3 follow-ups are due - Email the recruiter, Globex (overdue)."
3. **Monday recap**: "Last week: 7 applications - goal was 10."

A quiet day sends nothing.

**How it fits together**

| piece | where | key it holds |
|---|---|---|
| `push_subscriptions` table + RLS | `db/01_schema.sql`, `db/03_rls.sql` | - |
| `due_notifications()`, `record_notification()`, `forget_push()` | `db/04_notifications.sql` | callable by `service_role` only |
| subscribe / unsubscribe routes | `backend/src/routes/push.routes.js` | VAPID **public** key |
| sender | `backend/scripts/send-notifications.js` | service-role key, VAPID **private** key |
| schedule | `.github/workflows/notifications.yml` (every 30 min) | GitHub secrets |
| service worker, manifest, icons | `frontend/public/` | - |
| on/off switch, time, preview | Settings → Notifications | - |

**Setup**

1. Run `00_all_in_one.sql` again (see above).
2. `backend/.env` already has a VAPID key pair made for Callback (not radius's),
   the service-role key, `VAPID_SUBJECT` and `APP_URL`. To make a new pair:
   `npx web-push generate-vapid-keys`. Changing it means every device must turn
   notifications on again, because a subscription is bound to the key that made it.
3. Send by hand: `cd backend && npm run notify` - exactly what the schedule does.
   `npm run notify -- --now` also sends the daily notification without waiting
   for the chosen hour (once a day still applies). A manual **Run workflow** on
   GitHub does the same, via its "Send now" checkbox (ticked by default).
4. To run it on a schedule, add these **GitHub repository secrets** (Settings →
   Secrets and variables → Actions): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `APP_URL` (your
   deployed frontend URL). Then run the workflow once from the Actions tab.

**Phone offline?** The push service holds each notification until the phone
reconnects, up to a deadline we set per kind: a reminder until the interview
starts (and sent at high priority, so dozing phones show it at once), the daily
notification until midnight in the person's time zone. Past the deadline it is
dropped, so nothing stale ever appears.

**Browsers.** Chrome, Edge, Firefox and Safari on desktop and Android. On iPhone
and iPad, web push only works once Callback is added to the Home Screen; the
Settings card says so. Notifications need a secure origin: `localhost` works for
development, otherwise HTTPS.

**Tested.** Reminders: the quiet-hours rule on eight fixed times, due/not-due
against the real clock in a daytime and a night-time zone, once only, re-remind
on reschedule, none when cancelled, off or under an hour away. The SQL was run
against a copy of the deployed schema (upgrade path and re-run), with: per-user RLS on devices, every sender function refused to
signed-in users, kind priority, the time window, once-a-day, off switch, failure
cut-off and device removal. The sender was run against a stub push service: the
three payloads were decrypted and checked, a 410 removed the device, and a 500
was counted for retry. The Monday recap could not be exercised on a non-Monday.

## 5. The app

* **Dashboard**: active pipeline, applications this week against your goal,
  response rate, interviews in the next 7 days; follow-ups due; upcoming
  interviews; 12-week bar chart with your goal line; funnel; current status
  breakdown; reply rate per source.
* **Board**: drag cards between columns and reorder within one (each move
  rewrites a single row, using a midpoint `position`). Every card also has a
  **Move to** menu, so it works on touch screens. List view with inline status,
  search, a source filter, show archived, and **CSV export**.
* **Application page**: details, notes, next step with *Mark done*, interview
  rounds, contacts, and the status history timeline.
* **Interviews**: upcoming and past rounds across all applications, with inline
  outcome.
* **Contacts**: searchable cards with email / call / LinkedIn shortcuts.
* **Suggestions while typing** in the application form:
  * *Role*: roles you have used before, then ~110 common job titles.
  * *Location*: places you have used before, then cities (~148,000) from
    [`country-state-city`](https://www.npmjs.com/package/country-state-city),
    shown as "Pune - Maharashtra, India", your own country first.
    The data stays on the server and never reaches the browser bundle. The API
    searches `backend/data/cities.json`, a compact file (~3.6 MB: name, state,
    country per city, pre-sorted) generated from the package by
    `scripts/build-cities.js` on `npm install` (or `npm run build:cities`). It is
    gitignored, because the data is GPL-3.0 via the package; the API builds it on
    first use if it is missing. Loading it costs ~13 MB of server memory and
    ~70 ms on the first search; each search after that takes a few milliseconds.
* **Settings**: name, weekly goal, notifications, theme.
* **Forms** validate in the app, not with browser pop-ups: each problem is shown
  under its field as you type after the first submit, focus goes to the first
  one (switching tab if it is on the other one), and screen readers announce it.

### Theme

Light, Dark, or System (the default). Pick it from the sun/moon button in the
header or in Settings; System follows the OS live. An inline script in
`index.html` paints the right theme before React loads, so there's no flash.
Every color is a CSS token defined for both themes in `src/index.css`. Each
status has its own hue, and it always appears beside its label, never as color
alone. Charts use a single hue plus direct labels.
