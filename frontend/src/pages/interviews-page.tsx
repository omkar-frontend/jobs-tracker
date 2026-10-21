import * as React from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { CalendarClock, Pencil, Plus, Trash2, Video } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDelete } from '@/components/confirm-delete';
import { EmptyState } from '@/components/empty-state';
import { Select } from '@/components/form-bits';
import { InterviewForm } from '@/components/interview-form';
import { PageHeader } from '@/components/page-header';
import { StatusDot } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { KIND_LABEL, OUTCOMES } from '@/lib/constants';
import { formatWhen } from '@/lib/format';
import type { Interview, Outcome } from '@/lib/types';
import { cn } from '@/lib/utils';

type Scope = 'upcoming' | 'past';

export function InterviewsPage() {
  const [scope, setScope] = React.useState<Scope>('upcoming');
  const { data, setData, loading, error, reload } = useResource(
    () => api.interviews.list({ scope }).then((r) => r.interviews),
    [scope],
  );
  const apps = useResource(() => api.applications.list('false').then((r) => r.applications), []);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Interview | null>(null);

  const setOutcome = async (i: Interview, outcome: Outcome) => {
    try {
      const { interview } = await api.interviews.update(i.id, { outcome });
      setData((list) => (list ?? []).map((x) => (x.id === i.id ? { ...x, ...interview } : x)));
      toast('Outcome saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update');
    }
  };

  const remove = async (i: Interview) => {
    try {
      await api.interviews.remove(i.id);
      setData((list) => (list ?? []).filter((x) => x.id !== i.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  const noApps = (apps.data?.length ?? 0) === 0;

  return (
    <div>
      <PageHeader
        title="Interviews"
        description="Every round across every application, in your own time zone."
        actions={
          <Button onClick={() => { setEditing(null); setFormOpen(true); }} disabled={noApps} title={noApps ? 'Add an application first' : undefined}>
            <Plus /> Add interview
          </Button>
        }
      />

      <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)} className="mb-5">
        <TabsList>
          <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
          <TabsTrigger value="past">Past</TabsTrigger>
        </TabsList>
      </Tabs>

      {error && !data ? (
        <EmptyState icon={CalendarClock} title="Couldn't load interviews" action={<Button variant="outline" onClick={reload}>Try again</Button>}>
          {error.message}
        </EmptyState>
      ) : loading && !data ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : (data ?? []).length === 0 ? (
        <EmptyState icon={CalendarClock} title={scope === 'upcoming' ? 'No interviews coming up' : 'No past interviews'}>
          {scope === 'upcoming'
            ? 'When a company schedules a round, add it here or from the application page.'
            : 'Rounds move here once their time has passed or you record an outcome.'}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {data!.map((i) => {
            const when = i.scheduled_at ? new Date(i.scheduled_at) : null;
            return (
              <li key={i.id} className="card-soft flex flex-wrap items-center gap-4 rounded-xl p-4">
                <span className={cn(
                  'grid w-14 shrink-0 place-items-center rounded-lg py-1.5',
                  scope === 'upcoming' ? 'bg-secondary text-secondary-foreground' : 'bg-muted text-muted-foreground',
                )}>
                  <span className="text-[10px] font-semibold uppercase">{when ? format(when, 'MMM') : 'TBD'}</span>
                  <span className="font-display text-xl leading-none font-bold">{when ? format(when, 'd') : '—'}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{i.title}</p>
                  {i.application && (
                    <Link to={`/applications/${i.application.id}`} className="flex items-center gap-1.5 truncate text-sm text-muted-foreground hover:text-primary">
                      <StatusDot status={i.application.status} /> {i.application.company} · {i.application.role}
                    </Link>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {KIND_LABEL[i.kind]} · {formatWhen(i.scheduled_at)}{i.duration_min ? ` · ${i.duration_min} min` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Select
                    value={i.outcome}
                    onChange={(e) => void setOutcome(i, e.target.value as Outcome)}
                    className="h-9 w-36 rounded-full border text-xs font-semibold"
                    aria-label={`Outcome of ${i.title}`}
                  >
                    {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                  {i.meeting_link && (
                    <Button variant="outline" size="icon-sm" asChild>
                      <a href={i.meeting_link} target="_blank" rel="noreferrer" aria-label="Join meeting"><Video /></a>
                    </Button>
                  )}
                  <Button variant="ghost" size="icon-sm" aria-label="Edit interview" onClick={() => { setEditing(i); setFormOpen(true); }}>
                    <Pencil />
                  </Button>
                  <ConfirmDelete title="Delete this round?" description={i.title} onConfirm={() => remove(i)}>
                    <Button variant="ghost" size="icon-sm" aria-label="Delete interview"><Trash2 /></Button>
                  </ConfirmDelete>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <InterviewForm
        open={formOpen}
        onOpenChange={setFormOpen}
        interview={editing}
        applications={apps.data ?? []}
        onSaved={() => reload()}
      />
    </div>
  );
}
