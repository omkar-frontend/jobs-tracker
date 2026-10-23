-- ============================================================================
--  Callback - diagnose_notifications.sql   (read-only, changes nothing)
--
--  "Why didn't I get a notification?" Paste into the Supabase SQL editor.
--  One row per device (or per person with notifications on but no device).
-- ============================================================================
select
  p.display_name,
  p.notifications_enabled,
  p.timezone,
  p.notification_hour,
  to_char(now() at time zone p.timezone, 'Dy DD Mon HH24:MI')            as local_now,
  extract(hour from now() at time zone p.timezone)::int
    between p.notification_hour and p.notification_hour + 1               as in_time_window,
  s.id is not null                                                        as has_device,
  case
    when s.endpoint like '%fcm.googleapis.com%'  then 'Chrome / Android'
    when s.endpoint like '%push.apple.com%'      then 'Safari / iPhone'
    when s.endpoint like '%mozilla.com%'         then 'Firefox'
    when s.endpoint like '%notify.windows.com%'  then 'Edge'
    else left(s.endpoint, 40)
  end                                                                     as push_service,
  s.created_at                                                            as device_added,
  s.last_sent_at,
  s.last_kind,
  s.failure_count,
  (s.last_sent_at at time zone p.timezone)::date
    = (now() at time zone p.timezone)::date                               as already_sent_today,
  (select count(*) from job_tracker.interviews i
    where i.user_id = p.id and i.outcome = 'pending' and i.scheduled_at > now()
      and (i.scheduled_at at time zone p.timezone)::date
          <= (now() at time zone p.timezone)::date + 1)                   as interviews_today_or_tomorrow,
  (select string_agg(to_char(i.scheduled_at at time zone p.timezone, 'Dy DD Mon HH24:MI')
                     || ' ' || i.outcome, ', ' order by i.scheduled_at)
     from job_tracker.interviews i where i.user_id = p.id
      and i.scheduled_at > now() - interval '1 day')                      as recent_interviews_local
from job_tracker.profiles p
left join job_tracker.push_subscriptions s on s.user_id = p.id
where p.notifications_enabled or s.id is not null
order by s.created_at desc nulls last;
