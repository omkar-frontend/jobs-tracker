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
