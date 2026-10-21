import * as React from 'react';
import { Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { ArrowRight, BellRing, Briefcase, CalendarClock, Plus, Send, Target, Video } from 'lucide-react';
import { ApplicationForm } from '@/components/application-form';
import { EmptyState } from '@/components/empty-state';
import { StatusBadge, StatusDot } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/context/auth';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { KIND_LABEL, SOURCE_LABEL, STATUSES } from '@/lib/constants';
import { formatWhen, isOverdue, relativeDay } from '@/lib/format';
import type { Stats } from '@/lib/types';
import { cn } from '@/lib/utils';

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { profile } = useAuth();
  const { data, loading, error, reload } = useResource(() => api.dashboard(), []);
  const [formOpen, setFormOpen] = React.useState(false);

  const firstName = profile?.display_name.split(/\s+/)[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{format(new Date(), 'EEEE, d MMMM')}</p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {greeting()}{firstName ? `, ${firstName}` : ''}
          </h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link to="/board">Open board <ArrowRight /></Link></Button>
          <Button onClick={() => setFormOpen(true)}><Plus /> Add application</Button>
        </div>
      </div>

      {error && !data ? (
        <EmptyState icon={Briefcase} title="Couldn't load your dashboard" action={<Button variant="outline" onClick={reload}>Try again</Button>}>
          {error.message}
        </EmptyState>
      ) : loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
          <Skeleton className="h-72 rounded-xl sm:col-span-2" />
          <Skeleton className="h-72 rounded-xl sm:col-span-2" />
        </div>
      ) : data && data.stats.total === 0 && data.stats.funnel.applied === 0 ? (
        <EmptyState icon={Briefcase} title="Nothing tracked yet" action={<Button onClick={() => setFormOpen(true)}><Plus /> Add your first application</Button>}>
          Add a job you've applied to (or want to) and this page fills up with your pipeline, follow-ups and interviews.
        </EmptyState>
      ) : data ? (
        <>
          <StatTiles stats={data.stats} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg"><BellRing className="size-4 text-primary" /> Follow-ups</CardTitle>
                  <CardDescription>Next steps due in the coming week</CardDescription>
                </div>
              </CardHeader>
              {data.followups.length === 0 ? (
                <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
                  Nothing due. Set a "next step" on an application to see it here.
                </p>
              ) : (
                <ul className="-mx-2 divide-y">
                  {data.followups.map((f) => (
                    <li key={f.id}>
                      <Link to={`/applications/${f.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60">
                        <StatusDot status={f.status} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{f.next_action || 'Follow up'}</span>
                          <span className="block truncate text-xs text-muted-foreground">{f.company} · {f.role}</span>
                        </span>
                        <span className={cn('shrink-0 text-xs font-semibold', isOverdue(f.next_action_on) ? 'text-destructive' : 'text-muted-foreground')}>
                          {f.next_action_on && relativeDay(f.next_action_on)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg"><CalendarClock className="size-4 text-primary" /> Upcoming interviews</CardTitle>
                  <CardDescription>The next two weeks</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild><Link to="/interviews">All <ArrowRight /></Link></Button>
              </CardHeader>
              {data.interviews.length === 0 ? (
                <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
                  No interviews scheduled. Add rounds from an application's page.
                </p>
              ) : (
                <ul className="-mx-2 divide-y">
                  {data.interviews.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 px-2 py-2.5">
                      <span className="grid w-12 shrink-0 place-items-center rounded-lg bg-secondary py-1 text-secondary-foreground">
                        <span className="text-[10px] font-semibold uppercase">{i.scheduled_at && format(new Date(i.scheduled_at), 'MMM')}</span>
                        <span className="font-display text-lg leading-none font-bold">{i.scheduled_at && format(new Date(i.scheduled_at), 'd')}</span>
                      </span>
                      <Link to={`/applications/${i.application_id}`} className="min-w-0 flex-1 hover:text-primary">
                        <span className="block truncate text-sm font-semibold">{i.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {i.application?.company} · {KIND_LABEL[i.kind]} · {formatWhen(i.scheduled_at)}
                        </span>
                      </Link>
                      {i.meeting_link && (
                        <Button variant="outline" size="icon-sm" asChild>
                          <a href={i.meeting_link} target="_blank" rel="noreferrer" aria-label="Join meeting"><Video /></a>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <WeeklyChart stats={data.stats} className="lg:col-span-3" />
            <Funnel stats={data.stats} className="lg:col-span-2" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <StatusBreakdown stats={data.stats} />
            <SourceTable stats={data.stats} />
          </div>
        </>
      ) : null}

      <ApplicationForm open={formOpen} onOpenChange={setFormOpen} onSaved={() => reload()} />
    </div>
  );
}

function StatTiles({ stats }: { stats: Stats }) {
  const goal = stats.weekly_goal ?? 10;
  const responded = pct(stats.funnel.screening, stats.funnel.applied);
  const tiles = [
    { icon: Briefcase, label: 'Active pipeline', value: stats.active, sub: `${stats.total} tracked in total` },
    { icon: Send, label: 'Applied this week', value: stats.applied_this_week, sub: `Goal: ${goal}`, meter: Math.min(1, stats.applied_this_week / goal) },
    { icon: Target, label: 'Response rate', value: `${responded}%`, sub: `${stats.funnel.screening} of ${stats.funnel.applied} got past "applied"` },
    { icon: CalendarClock, label: 'Interviews, next 7 days', value: stats.interviews_next_7_days, sub: `${stats.followups_due} follow-up${stats.followups_due === 1 ? '' : 's'} due today or earlier` },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map(({ icon: Icon, label, value, sub, meter }, i) => (
        <Card key={label} className="animate-rise gap-2" style={{ animationDelay: `${i * 0.05}s` }}>
          <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Icon className="size-4" /> {label}
          </p>
          <p className="font-display text-4xl font-bold tabular">{value}</p>
          {meter !== undefined && (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={meter} aria-label="Weekly goal progress">
              <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${meter * 100}%` }} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">{sub}</p>
        </Card>
      ))}
    </div>
  );
}

/** Applications per week, last 12 weeks. One series, so no legend; the goal is a dashed rule. */
function WeeklyChart({ stats, className }: { stats: Stats; className?: string }) {
  const goal = stats.weekly_goal ?? 10;
  const max = Math.max(goal, ...stats.weekly.map((w) => w.count), 1);
  const total = stats.weekly.reduce((s, w) => s + w.count, 0);
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-lg">Applications per week</CardTitle>
        <CardDescription>{total} in the last 12 weeks · dashed line is your goal of {goal}</CardDescription>
      </CardHeader>
      <div className="relative h-48">
        <div
          aria-hidden
          className="absolute inset-x-0 border-t-2 border-dashed border-muted-foreground/40"
          style={{ bottom: `${(goal / max) * 100}%` }}
        />
        <div className="absolute inset-0 flex items-end gap-1.5" role="list" aria-label="Applications per week">
          {stats.weekly.map((w, i) => {
            const label = `Week of ${format(parseISO(w.week_start), 'd MMM')}: ${w.count} application${w.count === 1 ? '' : 's'}`;
            const current = i === stats.weekly.length - 1;
            return (
              <Tooltip key={w.week_start}>
                <TooltipTrigger asChild>
                  {/* Hit target is the full column height, not just the bar. */}
                  <div role="listitem" aria-label={label} tabIndex={0} className="group flex h-full flex-1 flex-col justify-end outline-none">
                    <div
                      className={cn(
                        'w-full rounded-t-[4px] transition-colors',
                        current ? 'bg-primary' : 'bg-primary/45 group-hover:bg-primary/70 group-focus-visible:bg-primary/70',
                      )}
                      style={{ height: w.count ? `${(w.count / max) * 100}%` : 2 }}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </div>
      <div className="-mt-3 flex justify-between text-xs text-muted-foreground tabular">
        <span>{format(parseISO(stats.weekly[0]!.week_start), 'd MMM')}</span>
        <span>This week</span>
      </div>
    </Card>
  );
}

/** How far applications get. Bars share one hue; the stage name and numbers carry identity. */
function Funnel({ stats, className }: { stats: Stats; className?: string }) {
  const steps = [
    { key: 'applied', label: 'Applied', n: stats.funnel.applied },
    { key: 'screening', label: 'Heard back', n: stats.funnel.screening },
    { key: 'interview', label: 'Interviewed', n: stats.funnel.interview },
    { key: 'offer', label: 'Offer', n: stats.funnel.offer },
  ];
  const top = Math.max(steps[0]!.n, 1);
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-lg">Funnel</CardTitle>
        <CardDescription>Furthest stage each application reached, rejections included</CardDescription>
      </CardHeader>
      <ol className="space-y-3.5">
        {steps.map((s, i) => (
          <li key={s.key}>
            <div className="mb-1 flex items-baseline justify-between text-sm">
              <span className="font-medium">{s.label}</span>
              <span className="tabular">
                <span className="font-semibold">{s.n}</span>
                {i > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{pct(s.n, steps[i - 1]!.n)}% of previous</span>}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${(s.n / top) * 100}%`, opacity: 1 - i * 0.15 }} />
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function StatusBreakdown({ stats }: { stats: Stats }) {
  const max = Math.max(1, ...STATUSES.map((s) => stats.by_status[s.value] ?? 0));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Where things stand</CardTitle>
        <CardDescription>Current column of every application not archived</CardDescription>
      </CardHeader>
      <ul className="space-y-2.5">
        {STATUSES.map((s) => {
          const n = stats.by_status[s.value] ?? 0;
          return (
            <li key={s.value} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3 text-sm">
              <StatusBadge status={s.value} className="justify-self-start" />
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-foreground/35" style={{ width: `${(n / max) * 100}%` }} />
              </div>
              <span className="text-right font-semibold tabular">{n}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function SourceTable({ stats }: { stats: Stats }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Best channels</CardTitle>
        <CardDescription>Which sources turn applications into replies</CardDescription>
      </CardHeader>
      {stats.sources.length === 0 ? (
        <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
          Apply to a few jobs and the channels that work will show up here.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2 font-medium">Source</th>
              <th className="pb-2 text-right font-medium">Applied</th>
              <th className="pb-2 text-right font-medium">Replies</th>
              <th className="w-2/5 pb-2 pl-4 font-medium">Reply rate</th>
            </tr>
          </thead>
          <tbody>
            {stats.sources.map((s) => {
              const rate = pct(s.responded, s.applied);
              return (
                <tr key={s.source} className="border-t">
                  <td className="py-2.5 font-medium">{SOURCE_LABEL[s.source]}</td>
                  <td className="py-2.5 text-right tabular">{s.applied}</td>
                  <td className="py-2.5 text-right tabular">{s.responded}</td>
                  <td className="py-2.5 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${rate}%` }} />
                      </div>
                      <span className="w-9 text-right text-xs font-semibold tabular">{rate}%</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
