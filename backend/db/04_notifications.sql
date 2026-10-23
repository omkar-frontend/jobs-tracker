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
