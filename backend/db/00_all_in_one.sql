-- ============================================================================
--  Callback (job tracker) - 00_all_in_one.sql
--  01_schema + 02_functions + 03_rls + 04_notifications, in order. Paste this
--  whole file into the Supabase SQL editor and run it. It is idempotent, so
--  re-running it is safe and doubles as the upgrade path.
--
--  Then: Project Settings -> API -> Exposed schemas -> add `job_tracker`.
-- ============================================================================


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>  01_schema.sql

-- ============================================================================
--  Callback (job tracker) - 01_schema.sql
--  Everything lives in the `job_tracker` schema. `auth` stays Supabase's.
--  Run order: 01_schema.sql → 02_functions.sql → 03_rls.sql
--  (or paste 00_all_in_one.sql once - it is those three, in order)
--
--  Identity is Supabase Auth and nothing else. There is no users table and no
--  password column here -- auth.users is the single source of truth, and every
--  table below hangs off it by uuid.
--
--  This Supabase project is shared with radius (`gym`) and jb (`jobs_board`),
--  so nothing in this file touches another schema except one trigger on
--  auth.users, which has a name of its own (see the bottom of the file).
-- ============================================================================

create schema if not exists job_tracker;

-- ----------------------------------------------------------------------------
-- job_tracker.profiles : app-level data for an auth.users row (1:1)
-- ----------------------------------------------------------------------------
create table if not exists job_tracker.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text        not null default 'Friend'
                            check (char_length(display_name) between 1 and 60),
  -- Applications per week you are aiming for. Drives the dashboard meter.
  weekly_goal   smallint    not null default 10
                            check (weekly_goal between 1 and 100),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table job_tracker.profiles is 'App-level profile, 1:1 with auth.users.';

-- ----------------------------------------------------------------------------
-- job_tracker.applications : one row per job you are tracking
--
-- `status` is the kanban column. `position` orders cards inside a column:
-- lower comes first, and a card dropped between two others takes the midpoint,
-- so a move rewrites one row instead of renumbering the column. New cards
-- default to the top (the most negative epoch wins).
-- ----------------------------------------------------------------------------
create table if not exists job_tracker.applications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid        not null references auth.users (id) on delete cascade,
  company         text        not null check (char_length(btrim(company)) between 1 and 120),
  role            text        not null check (char_length(btrim(role)) between 1 and 160),
  job_url         text        check (char_length(job_url) <= 2000),
  location        text        check (char_length(location) <= 120),
  work_mode       text        check (work_mode in ('onsite','hybrid','remote')),
  source          text        not null default 'other'
                              check (source in ('linkedin','naukri','indeed','company_site',
                                                'referral','recruiter','jobs_board','other')),
  status          text        not null default 'wishlist'
                              check (status in ('wishlist','applied','screening','interview',
                                                'offer','rejected','ghosted')),
  priority        smallint    not null default 2 check (priority between 1 and 3),
  salary_min      numeric(14,2) check (salary_min >= 0),
  salary_max      numeric(14,2) check (salary_max >= 0),
  currency        text        not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  applied_on      date,
  next_action     text        check (char_length(next_action) <= 200),
  next_action_on  date,
  notes           text        check (char_length(notes) <= 10000),
  position        double precision not null default (-extract(epoch from clock_timestamp())),
  archived        boolean     not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint applications_salary_ordered
    check (salary_min is null or salary_max is null or salary_max >= salary_min),
  -- Lets child tables reference (id, user_id) together, which is what stops an
  -- interview or contact from being hung on somebody else's application.
  constraint applications_id_user_unique unique (id, user_id)
);

comment on table  job_tracker.applications is 'One tracked job. status is the kanban column.';
comment on column job_tracker.applications.position is
  'Order inside a column; lower first. Moves take the midpoint of their neighbours.';

create index if not exists applications_user_status_idx
  on job_tracker.applications (user_id, status, position);
create index if not exists applications_user_next_action_idx
  on job_tracker.applications (user_id, next_action_on) where next_action_on is not null;

-- ----------------------------------------------------------------------------
-- job_tracker.status_events : every column change, with a timestamp
--
-- Written only by the trigger on applications (SECURITY DEFINER), never by the
-- client: authenticated gets SELECT and nothing else. That is what makes the
-- funnel trustworthy -- "reached interview" is a fact the database recorded,
-- not a row someone POSTed.
-- ----------------------------------------------------------------------------
create table if not exists job_tracker.status_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid        not null,
  application_id  uuid        not null,
  from_status     text,
  to_status       text        not null,
  changed_at      timestamptz not null default now(),
  constraint status_events_application_fk
    foreign key (application_id, user_id)
    references job_tracker.applications (id, user_id) on delete cascade
);

create index if not exists status_events_app_idx
  on job_tracker.status_events (application_id, changed_at);
create index if not exists status_events_user_idx
  on job_tracker.status_events (user_id, changed_at desc);

-- ----------------------------------------------------------------------------
-- job_tracker.interviews : rounds for an application
-- ----------------------------------------------------------------------------
create table if not exists job_tracker.interviews (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid        not null,
  application_id  uuid        not null,
  title           text        not null check (char_length(btrim(title)) between 1 and 120),
  kind            text        not null default 'technical'
                              check (kind in ('phone','technical','hr','managerial',
                                              'assignment','onsite','other')),
  scheduled_at    timestamptz,
  duration_min    integer     check (duration_min between 5 and 600),
  meeting_link    text        check (char_length(meeting_link) <= 2000),
  outcome         text        not null default 'pending'
                              check (outcome in ('pending','passed','failed','cancelled')),
  notes           text        check (char_length(notes) <= 5000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint interviews_application_fk
    foreign key (application_id, user_id)
    references job_tracker.applications (id, user_id) on delete cascade
);

create index if not exists interviews_user_when_idx
  on job_tracker.interviews (user_id, scheduled_at);
create index if not exists interviews_app_idx
  on job_tracker.interviews (application_id);

-- ----------------------------------------------------------------------------
-- job_tracker.contacts : recruiters, referrers, interviewers
--
-- application_id is optional: a recruiter you met at a meetup belongs to no
-- application yet. The composite FK is MATCH SIMPLE, so a NULL there skips the
-- check, and deleting the application just unlinks the contact (SET NULL on
-- application_id only -- user_id must survive).
-- ----------------------------------------------------------------------------
create table if not exists job_tracker.contacts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid        not null references auth.users (id) on delete cascade,
  application_id  uuid,
  name            text        not null check (char_length(btrim(name)) between 1 and 120),
  title           text        check (char_length(title) <= 120),
  company         text        check (char_length(company) <= 120),
  email           text        check (char_length(email) <= 254),
  phone           text        check (char_length(phone) <= 40),
  linkedin_url    text        check (char_length(linkedin_url) <= 2000),
  notes           text        check (char_length(notes) <= 5000),
  last_contacted_on date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint contacts_application_fk
    foreign key (application_id, user_id)
    references job_tracker.applications (id, user_id)
    on delete set null (application_id)
);

create index if not exists contacts_user_idx on job_tracker.contacts (user_id, name);
create index if not exists contacts_app_idx  on job_tracker.contacts (application_id);

-- ----------------------------------------------------------------------------
-- Notifications
--
-- When to notify lives on the profile, next to the time zone it is read in.
-- `alter ... add column if not exists`, so re-running this file upgrades a
-- database created before notifications existed.
-- ----------------------------------------------------------------------------
alter table job_tracker.profiles
  -- IANA name. Decides what "today", "tomorrow" and "9 AM" mean for this person.
  -- Length only here; validity is checked by the validate_timezone trigger below.
  add column if not exists timezone text not null default 'UTC'
    check (char_length(timezone) between 1 and 64),
  add column if not exists notifications_enabled boolean not null default false,
  add column if not exists notification_hour smallint not null default 9
    check (notification_hour between 0 and 23);

comment on column job_tracker.profiles.notification_hour is
  'Local hour (0-23, in profiles.timezone) for the daily notification.';

-- One row per installed browser that agreed to be notified. Push is per device,
-- not per person: a phone and a laptop each get their own endpoint and keys.
create table if not exists job_tracker.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users (id) on delete cascade,
  -- Unique across everyone: a browser profile handed to another account moves.
  endpoint      text        not null unique check (char_length(endpoint) between 8 and 2000),
  p256dh        text        not null check (char_length(p256dh) <= 255),
  auth          text        not null check (char_length(auth) <= 255),
  user_agent    text        check (char_length(user_agent) <= 400),
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz,
  -- What the last push was about; for answering "why did I get that?".
  last_kind     text,
  -- Counted rather than deleted on first failure: a 5xx is not a dead device.
  failure_count smallint    not null default 0
);

create index if not exists push_subscriptions_user_idx on job_tracker.push_subscriptions (user_id);

comment on table job_tracker.push_subscriptions is
  'One row per browser install that accepted notifications.';

-- A junk zone would make now() at time zone ... raise inside the sender and
-- stall everyone's notifications, so it is refused at the door. The check is
-- inline (not a helper call) because a trigger runs as the invoking role, and
-- `authenticated` has no EXECUTE on helpers in this schema.
create or replace function job_tracker.tg_validate_timezone()
returns trigger
language plpgsql
as $$
begin
  begin
    perform now() at time zone new.timezone;
  exception when others then
    raise exception 'not a valid IANA time zone: %', new.timezone
      using errcode = '22023', hint = 'Try something like Europe/London or Asia/Kolkata.';
  end;
  return new;
end;
$$;

drop trigger if exists validate_timezone on job_tracker.profiles;
create trigger validate_timezone
  before insert or update of timezone on job_tracker.profiles
  for each row execute function job_tracker.tg_validate_timezone();

-- ----------------------------------------------------------------------------
-- updated_at maintenance
-- ----------------------------------------------------------------------------
create or replace function job_tracker.tg_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['profiles','applications','interviews','contacts'] loop
    execute format('drop trigger if exists set_updated_at on job_tracker.%I', t);
    execute format(
      'create trigger set_updated_at before update on job_tracker.%I
         for each row execute function job_tracker.tg_set_updated_at()', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Status bookkeeping
--
-- BEFORE: moving a card to "applied" (or further) stamps applied_on if it was
-- empty, so the weekly chart never misses an application because nobody typed
-- the date.
--
-- AFTER: write the status_events row. SECURITY DEFINER because authenticated
-- has no INSERT on status_events, on purpose.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.tg_stamp_applied_on()
returns trigger
language plpgsql
as $$
begin
  if new.applied_on is null
     and new.status in ('applied','screening','interview','offer') then
    new.applied_on := current_date;
  end if;
  return new;
end;
$$;

drop trigger if exists stamp_applied_on on job_tracker.applications;
create trigger stamp_applied_on
  before insert or update of status on job_tracker.applications
  for each row execute function job_tracker.tg_stamp_applied_on();

create or replace function job_tracker.tg_log_status()
returns trigger
language plpgsql
security definer
set search_path = job_tracker, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into job_tracker.status_events (user_id, application_id, from_status, to_status)
    values (new.user_id, new.id, null, new.status);
  elsif new.status is distinct from old.status then
    insert into job_tracker.status_events (user_id, application_id, from_status, to_status)
    values (new.user_id, new.id, old.status, new.status);
  end if;
  return null;
end;
$$;

drop trigger if exists log_status on job_tracker.applications;
create trigger log_status
  after insert or update of status on job_tracker.applications
  for each row execute function job_tracker.tg_log_status();

-- An application cannot change hands. RLS's WITH CHECK already pins user_id to
-- the caller, but the composite FKs make this explicit and cheap to state.
create or replace function job_tracker.tg_freeze_owner()
returns trigger
language plpgsql
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists freeze_owner on job_tracker.applications;
create trigger freeze_owner before update of user_id on job_tracker.applications
  for each row execute function job_tracker.tg_freeze_owner();

-- ----------------------------------------------------------------------------
-- Mint a profile the moment Supabase Auth creates a user.
--
-- ⚠️  The trigger name is deliberately NOT `on_auth_user_created`: radius
-- already owns a trigger by that name on auth.users, and `drop trigger if
-- exists on_auth_user_created` here would silently remove it. Each app on this
-- shared project gets its own.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.tg_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = job_tracker, pg_temp
as $$
begin
  insert into job_tracker.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
                  nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                  'Friend'), 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_job_tracker on auth.users;
create trigger on_auth_user_created_job_tracker
  after insert on auth.users
  for each row execute function job_tracker.tg_handle_new_user();

-- Backfill everyone who already exists on this shared project. Idempotent.
insert into job_tracker.profiles (id, display_name)
select
  u.id,
  left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
                nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
                'Friend'), 60)
from auth.users u
on conflict (id) do nothing;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>  02_functions.sql

-- ============================================================================
--  Callback (job tracker) - 02_functions.sql
--  Read-only RPCs. All SECURITY INVOKER: they run as the caller, so RLS
--  scopes every table they read to auth.uid() without a single WHERE user_id.
-- ============================================================================

-- How far down the pipeline a status is. rejected / ghosted are endings, not
-- stages, so they rank nothing: an application rejected after its interview
-- still "reached interview" because its status_events say so.
create or replace function job_tracker.stage_rank(p_status text)
returns smallint
language sql
immutable
as $$
  select case p_status
    when 'wishlist'  then 0
    when 'applied'   then 1
    when 'screening' then 2
    when 'interview' then 3
    when 'offer'     then 4
    else null
  end::smallint;
$$;

-- ----------------------------------------------------------------------------
-- job_tracker.pipeline_stats(p_tz)
--
-- Everything the dashboard draws, in one round trip. p_tz is the browser's
-- IANA zone and only decides what "today" and "this week" mean; a junk value
-- falls back to UTC instead of failing the whole dashboard.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.pipeline_stats(p_tz text default 'UTC')
returns jsonb
language plpgsql
stable
security invoker
set search_path = job_tracker, pg_temp
as $$
declare
  v_today       date;
  v_week_start  date;
  v_result      jsonb;
begin
  begin
    v_today := (now() at time zone coalesce(p_tz, 'UTC'))::date;
  exception when others then
    v_today := (now() at time zone 'UTC')::date;
  end;
  v_week_start := date_trunc('week', v_today)::date;   -- Monday

  with apps as (
    select a.*,
           (select max(stage_rank(e.to_status))
              from status_events e
             where e.application_id = a.id) as reached
    from applications a
  ),
  by_status as (
    select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) as j
    from (select status, count(*) as n from apps where not archived group by status) s
  ),
  weeks as (
    select coalesce(jsonb_agg(jsonb_build_object('week_start', w.week_start::date, 'count', coalesce(c.n, 0))
                              order by w.week_start), '[]'::jsonb) as j
    from generate_series(v_week_start - 77, v_week_start, interval '7 days') as w(week_start)
    left join (
      select date_trunc('week', applied_on)::date as wk, count(*) as n
      from apps where applied_on is not null group by 1
    ) c on c.wk = w.week_start::date
  ),
  sources as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'source', source, 'applied', applied, 'responded', responded)
             order by applied desc, source), '[]'::jsonb) as j
    from (
      select source,
             count(*) filter (where reached >= 1) as applied,
             count(*) filter (where reached >= 2) as responded
      from apps group by source
    ) s
    where applied > 0
  )
  select jsonb_build_object(
    'today',            v_today,
    'total',            (select count(*) from apps where not archived),
    'active',           (select count(*) from apps where not archived
                           and status in ('applied','screening','interview','offer')),
    'by_status',        (select j from by_status),
    'applied_this_week',(select count(*) from apps where applied_on >= v_week_start),
    'weekly_goal',      (select weekly_goal from profiles where id = (select auth.uid())),
    'funnel', jsonb_build_object(
       'applied',   (select count(*) from apps where reached >= 1),
       'screening', (select count(*) from apps where reached >= 2),
       'interview', (select count(*) from apps where reached >= 3),
       'offer',     (select count(*) from apps where reached >= 4)
    ),
    'weekly',           (select j from weeks),
    'sources',          (select j from sources),
    'followups_due',    (select count(*) from apps
                          where not archived and next_action_on <= v_today
                            and status not in ('rejected','ghosted')),
    'interviews_next_7_days',
                        (select count(*) from interviews
                          where outcome = 'pending'
                            and scheduled_at >= now()
                            and scheduled_at <  now() + interval '7 days')
  ) into v_result;

  return v_result;
end;
$$;

comment on function job_tracker.pipeline_stats(text) is
  'Dashboard numbers for the caller: counts, funnel, weekly series, sources.';

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>  03_rls.sql

-- ============================================================================
--  Callback (job tracker) - 03_rls.sql   (schema: job_tracker)
--  Privileges (GRANT) + Row Level Security (POLICY).
--
--  Two independent gates, both of which must pass:
--    GRANT  -> "may this role touch this table / column at all?"
--    POLICY -> "which rows, out of the ones it may touch?"
--
--  Everything lives in its own schema, so the blanket REVOKEs below are scoped
--  to this app and cannot disturb `gym`, `jobs_board` or `public`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Start from zero. Nothing is reachable unless granted again below.
-- ----------------------------------------------------------------------------
revoke all on all tables    in schema job_tracker from anon, authenticated;
revoke all on all functions in schema job_tracker from anon, authenticated;
revoke all on all sequences in schema job_tracker from anon, authenticated;
revoke all on schema job_tracker from anon, authenticated;

-- USAGE on the schema is the outermost door. anon keeps it only so PostgREST
-- can answer at all; it has no privilege on anything inside.
grant usage on schema job_tracker to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Table grants
-- ----------------------------------------------------------------------------

-- profiles: read and edit your own. No DELETE -- that follows auth.users.
grant select, insert, update on job_tracker.profiles to authenticated;

-- applications / interviews / contacts: full ownership.
grant select, insert, update, delete on job_tracker.applications to authenticated;
grant select, insert, update, delete on job_tracker.interviews   to authenticated;
grant select, insert, update, delete on job_tracker.contacts     to authenticated;

-- status_events: READ ONLY. Rows are written by the tg_log_status trigger
-- (SECURITY DEFINER) and removed by the cascade when an application goes.
-- No INSERT, UPDATE or DELETE, so the history cannot be rewritten.
grant select on job_tracker.status_events to authenticated;

-- push_subscriptions: your own devices. Sending never goes through this grant;
-- the sender reaches the table only through SECURITY DEFINER functions in
-- 04_notifications.sql.
grant select, insert, update, delete on job_tracker.push_subscriptions to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Function privileges
--
--    Postgres grants EXECUTE to PUBLIC on every new function, so each is
--    revoked first and only the client-facing ones are granted back. Looping
--    over what exists (rather than naming each) means a missing function
--    cannot raise and roll back every grant above.
-- ----------------------------------------------------------------------------
do $do$
declare
  fn record;
  client_callable text[] := array['pipeline_stats', 'stage_rank'];
begin
  for fn in
    select p.oid::regprocedure as signature, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'job_tracker' and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn.signature);
    if fn.proname = any (client_callable) then
      execute format('grant execute on function %s to authenticated', fn.signature);
    end if;
  end loop;
end
$do$;

-- ----------------------------------------------------------------------------
-- 3. Row Level Security
--
--    auth.uid() comes from the JWT, so these policies hold whether the token
--    was used by the browser or relayed by our API. It is wrapped in a scalar
--    subquery so the planner evaluates it once per statement, not per row.
--
--    Enabled, deliberately NOT forced: FORCE would also bind the table owner,
--    which is who the SECURITY DEFINER triggers run as.
-- ----------------------------------------------------------------------------
alter table job_tracker.profiles      enable row level security;
alter table job_tracker.applications  enable row level security;
alter table job_tracker.status_events enable row level security;
alter table job_tracker.interviews    enable row level security;
alter table job_tracker.contacts      enable row level security;
alter table job_tracker.push_subscriptions enable row level security;

-- ---------- profiles -------------------------------------------------------
drop policy if exists "profiles: read own" on job_tracker.profiles;
create policy "profiles: read own"
  on job_tracker.profiles for select to authenticated
  using ( (select auth.uid()) = id );

drop policy if exists "profiles: insert own" on job_tracker.profiles;
create policy "profiles: insert own"
  on job_tracker.profiles for insert to authenticated
  with check ( (select auth.uid()) = id );

drop policy if exists "profiles: update own" on job_tracker.profiles;
create policy "profiles: update own"
  on job_tracker.profiles for update to authenticated
  using      ( (select auth.uid()) = id )
  with check ( (select auth.uid()) = id );

-- ---------- applications / interviews / contacts ---------------------------
-- Identical owner-only policies. The composite (application_id, user_id) FKs
-- add the other half: even with your own user_id, you cannot point a child row
-- at an application id that belongs to someone else -- the FK has no such row.
do $do$
declare
  t text;
begin
  foreach t in array array['applications','interviews','contacts','push_subscriptions'] loop
    execute format('drop policy if exists "%1$s: read own"   on job_tracker.%1$I', t);
    execute format('drop policy if exists "%1$s: insert own" on job_tracker.%1$I', t);
    execute format('drop policy if exists "%1$s: update own" on job_tracker.%1$I', t);
    execute format('drop policy if exists "%1$s: delete own" on job_tracker.%1$I', t);

    execute format($p$create policy "%1$s: read own" on job_tracker.%1$I
      for select to authenticated using ( (select auth.uid()) = user_id )$p$, t);
    execute format($p$create policy "%1$s: insert own" on job_tracker.%1$I
      for insert to authenticated with check ( (select auth.uid()) = user_id )$p$, t);
    execute format($p$create policy "%1$s: update own" on job_tracker.%1$I
      for update to authenticated
      using ( (select auth.uid()) = user_id )
      with check ( (select auth.uid()) = user_id )$p$, t);
    execute format($p$create policy "%1$s: delete own" on job_tracker.%1$I
      for delete to authenticated using ( (select auth.uid()) = user_id )$p$, t);
  end loop;
end
$do$;

-- ---------- status_events --------------------------------------------------
drop policy if exists "status_events: read own" on job_tracker.status_events;
create policy "status_events: read own"
  on job_tracker.status_events for select to authenticated
  using ( (select auth.uid()) = user_id );
-- No insert / update / delete policy, on purpose. See the grant above.

-- ----------------------------------------------------------------------------
-- 4. Anything added to this schema later starts closed too.
-- ----------------------------------------------------------------------------
alter default privileges in schema job_tracker revoke all on tables    from anon, authenticated;
alter default privileges in schema job_tracker revoke all on functions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. ONE MANUAL STEP, and nothing works without it:
--
--    Supabase Dashboard -> Project Settings -> API -> "Exposed schemas"
--    add   job_tracker
--
--    Until then every query returns PGRST106 ("Invalid schema: job_tracker").
-- ----------------------------------------------------------------------------

-- 6. Make PostgREST pick up the new tables and functions right away.
notify pgrst, 'reload schema';

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>  04_notifications.sql

-- ============================================================================
--  Callback (job tracker) - 04_notifications.sql
--
--  Two kinds of push, both sent by backend/scripts/send-notifications.js:
--
--    1. The daily notification, at the hour each person picks.
--    2. Interview reminders, about 12 hours before each round, moved to 10 pm
--       the evening before when the 12-hour mark falls in quiet hours.
--
--  Run after 01-03 (00_all_in_one.sql includes it). Idempotent.
--
--  WHO CAN CALL WHAT
--    Everything here is SECURITY DEFINER and executable ONLY by service_role,
--    the key the scheduled sender (backend/scripts/send-notifications.js)
--    runs with. Picking who is due means reading across users, so a signed-in
--    client must never reach these. The API server holds no service-role key.
-- ============================================================================

-- The sender runs as service_role, and this schema was created by hand, so
-- nothing has granted that role even a look inside. USAGE only: it can reach
-- the functions granted below and has no rights on any table.
grant usage on schema job_tracker to service_role;

-- ----------------------------------------------------------------------------
-- due_notifications() : who should get a notification right now, and about what.
--
-- Gates for every kind (in `timed`):
--   notifications on, a live device, their chosen hour in their own time zone
--   (a two-hour window, because hosted schedulers run late), and nothing sent
--   to that device yet today. The sender can therefore run every half hour and
--   never send twice in a day.
--
-- Then the first of these that has something to say, in priority order:
--   interview     a pending round later today or tomorrow
--   followups     next steps due today or overdue, on live applications
--   weekly_recap  Mondays only: last week's applications against the goal
--
-- Nothing to say means no row: a quiet day sends nothing. Copy is written by
-- the sender; this function decides and measures.
--
-- p_ignore_hour = true skips the time-of-day gate only. It is what a manual
-- "Run workflow" uses, so a test sends now instead of waiting for 9 am. The
-- once-a-day gate still applies: a manual send counts as that day's
-- notification, so the scheduled run will not repeat it.
-- ----------------------------------------------------------------------------

-- The zero-argument version from the first release. Dropped rather than left
-- as an overload, so the sender can never reach the old body by accident.
drop function if exists job_tracker.due_notifications();

create or replace function job_tracker.due_notifications(p_ignore_hour boolean default false)
returns table (
  user_id         uuid,
  display_name    text,
  timezone        text,
  subscription_id uuid,
  endpoint        text,
  p256dh          text,
  auth            text,
  kind            text,
  data            jsonb
)
language sql
stable
security definer
set search_path = job_tracker, pg_temp
as $$
  with timed as (
    select p.id as user_id, p.display_name, p.timezone, p.weekly_goal,
           s.id as subscription_id, s.endpoint, s.p256dh, s.auth,
           (now() at time zone p.timezone)::date as today
    from profiles p
    join push_subscriptions s on s.user_id = p.id
    cross join lateral (select now() at time zone p.timezone as local_now) t
    where p.notifications_enabled
      and s.failure_count < 5
      -- Two-hour window, wrapping past midnight (11 pm -> 11 pm-12:59 am).
      and (p_ignore_hour
           or (extract(hour from t.local_now)::int - p.notification_hour + 24) % 24 between 0 and 1)
      and (s.last_sent_at is null
           or (s.last_sent_at at time zone p.timezone)::date < t.local_now::date)
  )
  select t.user_id, t.display_name, t.timezone, t.subscription_id, t.endpoint, t.p256dh, t.auth,
         pick.kind, pick.data
  from timed t
  left join lateral (
    select jsonb_build_object(
             'company', a.company,
             'title', i.title,
             'at', i.scheduled_at,
             'day', case when (i.scheduled_at at time zone t.timezone)::date = t.today then 'today' else 'tomorrow' end,
             'count', count(*) over ()
           ) as data
    from interviews i
    join applications a on a.id = i.application_id
    where i.user_id = t.user_id
      and i.outcome = 'pending'
      and i.scheduled_at > now()
      and (i.scheduled_at at time zone t.timezone)::date <= t.today + 1
    order by i.scheduled_at
    limit 1
  ) iv on true
  left join lateral (
    select jsonb_build_object(
             'company', a.company,
             'next_action', a.next_action,
             'overdue', a.next_action_on < t.today,
             'count', count(*) over ()
           ) as data
    from applications a
    where a.user_id = t.user_id
      and not a.archived
      and a.status not in ('rejected', 'ghosted')
      and a.next_action_on <= t.today
    order by a.next_action_on, a.created_at
    limit 1
  ) fu on true
  left join lateral (
    select jsonb_build_object(
             'applied', count(*) filter (where a.applied_on >= t.today - 7 and a.applied_on < t.today),
             'goal', t.weekly_goal
           ) as data
    from applications a
    where a.user_id = t.user_id
      and extract(isodow from t.today) = 1
  ) wk on extract(isodow from t.today) = 1
  cross join lateral (
    select case
             when iv.data is not null then 'interview'
             when fu.data is not null then 'followups'
             when wk.data is not null then 'weekly_recap'
           end as kind,
           coalesce(iv.data, fu.data, wk.data) as data
  ) pick
  where pick.kind is not null;
$$;

revoke all on function job_tracker.due_notifications(boolean) from public, anon, authenticated;
grant execute on function job_tracker.due_notifications(boolean) to service_role;

-- ----------------------------------------------------------------------------
-- Sender bookkeeping. Same rule: service_role only.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.record_notification(p_id uuid, p_ok boolean, p_kind text)
returns void
language sql
security definer
set search_path = job_tracker, pg_temp
as $$
  update push_subscriptions
     set last_sent_at  = case when p_ok then now() else last_sent_at end,
         last_kind     = case when p_ok then p_kind else last_kind end,
         failure_count = case when p_ok then 0 else failure_count + 1 end
   where id = p_id;
$$;

revoke all on function job_tracker.record_notification(uuid, boolean, text) from public, anon, authenticated;
grant execute on function job_tracker.record_notification(uuid, boolean, text) to service_role;

-- Forget a device the push service reports as gone (404 / 410).
create or replace function job_tracker.forget_push(p_id uuid)
returns void
language sql
security definer
set search_path = job_tracker, pg_temp
as $$
  delete from push_subscriptions where id = p_id;
$$;

revoke all on function job_tracker.forget_push(uuid) from public, anon, authenticated;
grant execute on function job_tracker.forget_push(uuid) to service_role;

-- ============================================================================
-- Interview reminders
--
-- One push per interview per device, about 12 hours before it starts.
--
-- QUIET HOURS (10 pm - 8 am, the person's own time). If the 12-hour mark falls
-- inside them, the reminder goes at 10 pm the evening before instead: a 2:30 pm
-- interview is reminded at 10 pm the night before, not at 2:30 am. That is
-- earlier than 12 hours, never later, so it is still in time to prepare.
--
-- Independent of the daily notification: it ignores notification_hour and does
-- not count towards the once-a-day limit. It does respect the on/off switch.
-- ============================================================================

-- Which device has been reminded about which interview. `for_scheduled_at`
-- remembers the time the reminder was about, so moving an interview to a new
-- time earns a fresh reminder instead of being silently skipped.
create table if not exists job_tracker.interview_reminders (
  interview_id     uuid        not null references job_tracker.interviews (id) on delete cascade,
  subscription_id  uuid        not null references job_tracker.push_subscriptions (id) on delete cascade,
  for_scheduled_at timestamptz not null,
  sent_at          timestamptz not null default now(),
  primary key (interview_id, subscription_id, for_scheduled_at)
);

-- Bookkeeping for the sender only. RLS on with no policies and no grants, so
-- no client can read or write it; the definer functions below are the only way in.
alter table job_tracker.interview_reminders enable row level security;
revoke all on job_tracker.interview_reminders from anon, authenticated;

-- ----------------------------------------------------------------------------
-- interview_reminder_at(at, tz) : when the reminder for an interview at `at`
-- should go, for someone in time zone `tz`. The whole quiet-hours rule.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.interview_reminder_at(p_at timestamptz, p_tz text)
returns timestamptz
language sql
stable
set search_path = job_tracker, pg_temp
as $$
  select case
    -- 10 pm - midnight: send at 10 pm that same evening.
    when extract(hour from m.local)::int >= 22
      then (m.local::date + time '22:00') at time zone p_tz
    -- midnight - 8 am: send at 10 pm the evening before.
    when extract(hour from m.local)::int < 8
      then (m.local::date - 1 + time '22:00') at time zone p_tz
    else p_at - interval '12 hours'
  end
  from (select (p_at - interval '12 hours') at time zone p_tz as local) m;
$$;

-- ----------------------------------------------------------------------------
-- due_interview_reminders() : (interview, device) pairs to remind right now.
--
--   * its send time has come, and the interview is still at least an hour away
--     (a reminder 20 minutes before is noise, not help);
--   * not already sent to that device for this scheduled time;
--   * no new pushes during quiet hours unless it is within two hours of its
--     planned send time - that window covers the 10 pm send and a late
--     scheduler run. An interview added at midnight for 9 am waits until 8 am.
-- ----------------------------------------------------------------------------
create or replace function job_tracker.due_interview_reminders()
returns table (
  interview_id    uuid,
  scheduled_at    timestamptz,
  title           text,
  company         text,
  timezone        text,
  subscription_id uuid,
  endpoint        text,
  p256dh          text,
  auth            text
)
language sql
stable
security definer
set search_path = job_tracker, pg_temp
as $$
  select i.id, i.scheduled_at, i.title, a.company, p.timezone,
         s.id, s.endpoint, s.p256dh, s.auth
  from interviews i
  join applications a on a.id = i.application_id
  join profiles p on p.id = i.user_id
  join push_subscriptions s on s.user_id = i.user_id
  cross join lateral (select interview_reminder_at(i.scheduled_at, p.timezone) as send_at) r
  where p.notifications_enabled
    and s.failure_count < 5
    and i.outcome = 'pending'
    and i.scheduled_at is not null
    and not a.archived
    and now() >= r.send_at
    and now() <  i.scheduled_at - interval '1 hour'
    and (extract(hour from now() at time zone p.timezone)::int between 8 and 21
         or now() < r.send_at + interval '2 hours')
    and not exists (
      select 1 from interview_reminders ir
      where ir.interview_id = i.id
        and ir.subscription_id = s.id
        and ir.for_scheduled_at = i.scheduled_at
    )
  order by i.scheduled_at;
$$;

-- A reminder went out. Also clears the device's failure count, like any
-- successful send. A failed one is recorded with record_notification(.., false, ..).
create or replace function job_tracker.record_interview_reminder(
  p_interview_id uuid, p_subscription_id uuid, p_scheduled_at timestamptz
)
returns void
language sql
security definer
set search_path = job_tracker, pg_temp
as $$
  insert into interview_reminders (interview_id, subscription_id, for_scheduled_at)
  values (p_interview_id, p_subscription_id, p_scheduled_at)
  on conflict do nothing;
  update push_subscriptions set failure_count = 0 where id = p_subscription_id;
$$;

revoke all on function job_tracker.interview_reminder_at(timestamptz, text) from public, anon, authenticated;
revoke all on function job_tracker.due_interview_reminders() from public, anon, authenticated;
revoke all on function job_tracker.record_interview_reminder(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function job_tracker.interview_reminder_at(timestamptz, text) to service_role;
grant execute on function job_tracker.due_interview_reminders() to service_role;
grant execute on function job_tracker.record_interview_reminder(uuid, uuid, timestamptz) to service_role;

notify pgrst, 'reload schema';
