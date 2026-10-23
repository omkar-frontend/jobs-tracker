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

(It is `01_schema.sql` + `02_functions.sql` + `03_rls.sql` concatenated; run
those three in order instead if you prefer.)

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
```

---

## 4. The app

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
* **Settings**: name, weekly goal, theme.

### Theme

Light, Dark, or System (the default). Pick it from the sun/moon button in the
header or in Settings; System follows the OS live. An inline script in
`index.html` paints the right theme before React loads, so there's no flash.
Every color is a CSS token defined for both themes in `src/index.css`. Each
status has its own hue, and it always appears beside its label, never as color
alone. Charts use a single hue plus direct labels.
