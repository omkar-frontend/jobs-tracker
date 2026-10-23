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
