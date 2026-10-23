-- ============================================================================
--  Callback (job tracker) - 04_notifications.sql
--
--  The daily notification. Run after 01-03 (00_all_in_one.sql includes it).
--  Idempotent.
--
--  WHO CAN CALL WHAT
--    Everything here is SECURITY DEFINER and executable ONLY by service_role,
--    the key the scheduled sender (backend/scripts/send-notifications.js)
--    runs with. Picking who is due means reading across users, so a signed-in
--    client must never reach these. The API server holds no service-role key.
-- ============================================================================

-- The sender runs as service_role, and this schema was created by hand, so
-- nothing has granted that role even a look inside. USAGE only: it can reach
-- the three functions granted below and has no rights on any table.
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
-- ----------------------------------------------------------------------------
create or replace function job_tracker.due_notifications()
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
      and extract(hour from t.local_now)::int between p.notification_hour and p.notification_hour + 1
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

revoke all on function job_tracker.due_notifications() from public, anon, authenticated;
grant execute on function job_tracker.due_notifications() to service_role;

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

notify pgrst, 'reload schema';
