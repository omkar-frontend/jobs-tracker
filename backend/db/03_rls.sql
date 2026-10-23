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
