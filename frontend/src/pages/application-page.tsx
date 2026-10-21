import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import {
  Archive, ArrowLeft, CalendarClock, ExternalLink, Pencil, Plus, Trash2, Users, Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { ApplicationForm } from '@/components/application-form';
import { ConfirmDelete } from '@/components/confirm-delete';
import { ContactCard } from '@/components/contact-card';
import { ContactForm } from '@/components/contact-form';
import { EmptyState } from '@/components/empty-state';
import { Select } from '@/components/form-bits';
import { InterviewForm } from '@/components/interview-form';
import { StatusBadge, StatusDot } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import {
  KIND_LABEL, OUTCOME_LABEL, PRIORITIES, SOURCE_LABEL, STATUSES, STATUS_LABEL, WORK_MODE_LABEL,
} from '@/lib/constants';
import { ago, formatDay, formatSalary, formatWhen, hostname, isOverdue, relativeDay, todayISO } from '@/lib/format';
import type { Contact, Interview, Status } from '@/lib/types';
import { cn } from '@/lib/utils';

const PIPELINE: Status[] = ['applied', 'screening', 'interview', 'offer'];

const OUTCOME_VARIANT = {
  pending: 'outline',
  passed: 'success',
  failed: 'warn',
  cancelled: 'outline',
} as const;

export function ApplicationPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data, setData, loading, error, reload } = useResource(() => api.applications.get(id), [id]);

  const [editOpen, setEditOpen] = React.useState(false);
  const [interviewOpen, setInterviewOpen] = React.useState(false);
  const [editingInterview, setEditingInterview] = React.useState<Interview | null>(null);
  const [contactOpen, setContactOpen] = React.useState(false);
  const [editingContact, setEditingContact] = React.useState<Contact | null>(null);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-xl" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-xl lg:col-span-2" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState icon={CalendarClock} title={error?.status === 404 ? 'Not on your board' : "Couldn't load this application"}
        action={<Button variant="outline" asChild><Link to="/board"><ArrowLeft /> Back to board</Link></Button>}>
        {error?.message}
      </EmptyState>
    );
  }

  const { application: app, interviews, contacts, events } = data;

  const update = async (body: Parameters<typeof api.applications.update>[1], message?: string) => {
    try {
      const { application } = await api.applications.update(app.id, body);
      setData((d) => (d ? { ...d, application } : d));
      if (message) toast(message);
      // The status change wrote a new history row on the server.
      if (body.status) reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update');
    }
  };

  const changeStatus = (status: Status) =>
    update(
      { status, ...(!app.applied_on && PIPELINE.includes(status) && { appliedOn: todayISO() }) },
      `Moved to ${STATUS_LABEL[status]}`,
    );

  const remove = async () => {
    try {
      await api.applications.remove(app.id);
      toast(`${app.company} deleted`);
      navigate('/board');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  const removeInterview = async (i: Interview) => {
    try {
      await api.interviews.remove(i.id);
      setData((d) => (d ? { ...d, interviews: d.interviews.filter((x) => x.id !== i.id) } : d));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  const removeContact = async (c: Contact) => {
    try {
      await api.contacts.remove(c.id);
      setData((d) => (d ? { ...d, contacts: d.contacts.filter((x) => x.id !== c.id) } : d));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  const salary = formatSalary(app.salary_min, app.salary_max, app.currency);
  const details: [string, React.ReactNode][] = [
    ['Source', SOURCE_LABEL[app.source]],
    ['Priority', PRIORITIES.find((p) => p.value === app.priority)?.label],
    ['Applied on', formatDay(app.applied_on) || '—'],
    ['Location', [app.location, app.work_mode && WORK_MODE_LABEL[app.work_mode]].filter(Boolean).join(' · ') || '—'],
    ['Salary', salary || '—'],
    ['Added', format(new Date(app.created_at), 'd MMM yyyy')],
  ];

  return (
    <div className="space-y-6">
      <Link to="/board" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Board
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <StatusBadge status={app.status} />
            {app.archived && <Badge variant="outline">Archived</Badge>}
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{app.role}</h1>
          <p className="text-lg text-muted-foreground">{app.company}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={app.status}
            onChange={(e) => void changeStatus(e.target.value as Status)}
            className="h-10 w-40"
            aria-label="Status"
          >
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          {app.job_url && (
            <Button variant="outline" asChild>
              <a href={app.job_url} target="_blank" rel="noreferrer"><ExternalLink /> {hostname(app.job_url)}</a>
            </Button>
          )}
          <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil /> Edit</Button>
          <Button
            variant="outline" size="icon" aria-label={app.archived ? 'Unarchive' : 'Archive'} title={app.archived ? 'Unarchive' : 'Archive'}
            onClick={() => void update({ archived: !app.archived }, app.archived ? 'Restored to the board' : 'Archived')}
          >
            <Archive />
          </Button>
          <ConfirmDelete
            title={`Delete ${app.company}?`}
            description="Its interviews and status history go with it; linked contacts are kept."
            onConfirm={remove}
          >
            <Button variant="outline" size="icon" aria-label="Delete" title="Delete"><Trash2 /></Button>
          </ConfirmDelete>
        </div>
      </div>

      {app.next_action_on && (
        <div className={cn(
          'flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm',
          isOverdue(app.next_action_on) ? 'border-destructive/40 bg-destructive/10' : 'bg-secondary/60',
        )}>
          <CalendarClock className="size-4 shrink-0" />
          <span className="font-semibold">{app.next_action || 'Next step'}</span>
          <span className="text-muted-foreground">{relativeDay(app.next_action_on)} · {formatDay(app.next_action_on)}</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void update({ nextAction: null, nextActionOn: null }, 'Marked done')}>
            Mark done
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              {details.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                  <dd className="text-sm font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            {app.notes && (
              <div className="border-t pt-4">
                <h2 className="mb-1.5 font-sans text-xs font-medium tracking-normal text-muted-foreground">Notes</h2>
                <p className="text-sm whitespace-pre-wrap">{app.notes}</p>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-lg">Interviews</CardTitle>
              <Button size="sm" variant="secondary" onClick={() => { setEditingInterview(null); setInterviewOpen(true); }}>
                <Plus /> Add round
              </Button>
            </CardHeader>
            {interviews.length === 0 ? (
              <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">No rounds yet.</p>
            ) : (
              <ul className="space-y-3">
                {interviews.map((i) => (
                  <li key={i.id} className="rounded-lg border p-3.5">
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{i.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {KIND_LABEL[i.kind]} · {formatWhen(i.scheduled_at)}{i.duration_min ? ` · ${i.duration_min} min` : ''}
                        </p>
                      </div>
                      <Badge variant={OUTCOME_VARIANT[i.outcome]}>{OUTCOME_LABEL[i.outcome]}</Badge>
                      {i.meeting_link && (
                        <Button variant="outline" size="icon-sm" asChild>
                          <a href={i.meeting_link} target="_blank" rel="noreferrer" aria-label="Join meeting"><Video /></a>
                        </Button>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label="Edit interview" onClick={() => { setEditingInterview(i); setInterviewOpen(true); }}>
                        <Pencil />
                      </Button>
                      <ConfirmDelete title="Delete this round?" description={i.title} onConfirm={() => removeInterview(i)}>
                        <Button variant="ghost" size="icon-sm" aria-label="Delete interview"><Trash2 /></Button>
                      </ConfirmDelete>
                    </div>
                    {i.notes && <p className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">{i.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-lg">Contacts</CardTitle>
              <Button size="sm" variant="secondary" onClick={() => { setEditingContact(null); setContactOpen(true); }}>
                <Plus /> Add contact
              </Button>
            </CardHeader>
            {contacts.length === 0 ? (
              <p className="rounded-lg bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
                <Users className="mx-auto mb-1 size-4" /> Add the recruiter or referrer for this role.
              </p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {contacts.map((c) => <ContactCard key={c.id} contact={c}
                  onEdit={() => { setEditingContact(c); setContactOpen(true); }} onDelete={() => removeContact(c)} />)}
              </ul>
            )}
          </Card>
        </div>

        <Card className="h-fit">
          <CardTitle className="text-lg">History</CardTitle>
          <ol className="relative space-y-4 border-l-2 pl-5">
            {[...events].reverse().map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute top-1 -left-[1.6rem] rounded-full bg-card p-0.5">
                  <StatusDot status={e.to_status} className="size-2.5" />
                </span>
                <p className="text-sm font-semibold">
                  {e.from_status ? <>{STATUS_LABEL[e.from_status]} → {STATUS_LABEL[e.to_status]}</> : <>Added as {STATUS_LABEL[e.to_status]}</>}
                </p>
                <p className="text-xs text-muted-foreground" title={new Date(e.changed_at).toLocaleString()}>{ago(e.changed_at)}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <ApplicationForm
        open={editOpen} onOpenChange={setEditOpen} application={app}
        onSaved={(application) => { setData((d) => (d ? { ...d, application } : d)); reload(); }}
      />
      <InterviewForm
        open={interviewOpen} onOpenChange={setInterviewOpen} interview={editingInterview} applicationId={app.id}
        onSaved={() => reload()}
      />
      <ContactForm
        open={contactOpen} onOpenChange={setContactOpen} contact={editingContact} applicationId={app.id}
        defaultCompany={app.company} onSaved={() => reload()}
      />
    </div>
  );
}
