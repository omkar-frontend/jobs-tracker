import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, KanbanSquare, List, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { ApplicationCard, PRIORITY_DOT } from '@/components/application-card';
import { ApplicationForm } from '@/components/application-form';
import { EmptyState } from '@/components/empty-state';
import { Select } from '@/components/form-bits';
import { PageHeader } from '@/components/page-header';
import { StatusDot } from '@/components/status';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { SOURCES, SOURCE_LABEL, STATUSES, statusColor } from '@/lib/constants';
import { applicationsToCsv, downloadText } from '@/lib/csv';
import { formatDay, formatSalary, isOverdue, relativeDay, todayISO } from '@/lib/format';
import type { Application, Source, Status } from '@/lib/types';
import { cn } from '@/lib/utils';

const GAP = 1024;
const PIPELINE: Status[] = ['applied', 'screening', 'interview', 'offer'];

const byPosition = (a: Application, b: Application) =>
  a.position - b.position || b.created_at.localeCompare(a.created_at);

/**
 * Where a card lands between its new neighbours. Midpoints mean a move
 * rewrites exactly one row; the doubles have room for ~50 moves into the same
 * gap before precision matters, which a job hunt will not reach.
 */
function positionBetween(prev?: Application, next?: Application) {
  if (prev && next) return (prev.position + next.position) / 2;
  if (next) return next.position - GAP;
  if (prev) return prev.position + GAP;
  return 0;
}

export function BoardPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'list' ? 'list' : 'board';
  const [showArchived, setShowArchived] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [source, setSource] = React.useState<Source | ''>('');

  const { data, setData, loading, error, reload } = useResource(
    () => api.applications.list(showArchived ? 'all' : 'false').then((r) => r.applications),
    [showArchived],
  );
  const apps = React.useMemo(() => data ?? [], [data]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Application | null>(null);
  const [newStatus, setNewStatus] = React.useState<Status>('wishlist');
  const [deleting, setDeleting] = React.useState<Application | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<{ status: Status; beforeId: string | null } | null>(null);

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) =>
      (!source || a.source === source) &&
      (!q || `${a.company} ${a.role} ${a.location ?? ''} ${a.notes ?? ''}`.toLowerCase().includes(q)),
    );
  }, [apps, query, source]);

  const columns = React.useMemo(() => {
    const map = Object.fromEntries(STATUSES.map((s) => [s.value, [] as Application[]])) as Record<Status, Application[]>;
    for (const a of visible) map[a.status].push(a);
    for (const list of Object.values(map)) list.sort(byPosition);
    return map;
  }, [visible]);

  const replace = (next: Application) =>
    setData((prev) => (prev ?? []).map((a) => (a.id === next.id ? next : a)));

  /** Optimistic: the card moves now, and moves back if the server says no. */
  const patch = async (app: Application, body: Parameters<typeof api.applications.update>[1], optimistic: Partial<Application>) => {
    const before = app;
    replace({ ...app, ...optimistic });
    try {
      const { application } = await api.applications.update(app.id, body);
      replace(application);
      return application;
    } catch (err) {
      replace(before);
      toast.error(err instanceof Error ? err.message : 'Could not update');
      return null;
    }
  };

  const move = async (app: Application, status: Status, beforeId: string | null = null) => {
    const column = columns[status].filter((a) => a.id !== app.id);
    const index = beforeId ? column.findIndex((a) => a.id === beforeId) : column.length;
    const at = index < 0 ? column.length : index;
    const position = positionBetween(column[at - 1], column[at]);
    if (app.status === status && position === app.position) return;

    const appliedOn = !app.applied_on && PIPELINE.includes(status) ? todayISO() : undefined;
    const saved = await patch(
      app,
      { status, position, ...(appliedOn && { appliedOn }) },
      { status, position, ...(appliedOn && { applied_on: appliedOn }) },
    );
    if (saved && app.status !== status) {
      toast(`${app.company} → ${STATUSES.find((s) => s.value === status)!.label}`);
    }
  };

  const archive = async (app: Application) => {
    const saved = await patch(app, { archived: !app.archived }, { archived: !app.archived });
    if (!saved) return;
    if (!showArchived) setData((prev) => (prev ?? []).filter((a) => a.id !== app.id));
    toast(saved.archived ? `${app.company} archived` : `${app.company} restored`);
  };

  const remove = async (app: Application) => {
    try {
      await api.applications.remove(app.id);
      setData((prev) => (prev ?? []).filter((a) => a.id !== app.id));
      toast(`${app.company} deleted`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  const openNew = (status: Status = 'wishlist') => {
    setEditing(null);
    setNewStatus(status);
    setFormOpen(true);
  };

  const onSaved = (saved: Application) => {
    setData((prev) => {
      const list = prev ?? [];
      return list.some((a) => a.id === saved.id) ? list.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...list];
    });
  };

  const exportCsv = () => {
    downloadText(`applications-${todayISO()}.csv`, applicationsToCsv(visible));
  };

  const dragged = apps.find((a) => a.id === dragId) ?? null;

  const cardProps = (app: Application) => ({
    app,
    dragging: dragId === app.id,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', app.id);
      setDragId(app.id);
    },
    onDragEnd: () => { setDragId(null); setDropTarget(null); },
    onMove: (status: Status) => void move(app, status),
    onEdit: () => { setEditing(app); setFormOpen(true); },
    onArchive: () => void archive(app),
    onDelete: () => setDeleting(app),
  });

  return (
    <div>
      <PageHeader
        title="Board"
        description={loading && !data ? 'Loading…' : `${visible.length} application${visible.length === 1 ? '' : 's'}${showArchived ? ', archived included' : ''}`}
        actions={
          <>
            <div className="flex rounded-full border-2 p-0.5" role="group" aria-label="View">
              {(['board', 'list'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setParams(v === 'list' ? { view: 'list' } : {}, { replace: true })}
                  aria-pressed={view === v}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                    view === v ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {v === 'board' ? <KanbanSquare className="size-3.5" /> : <List className="size-3.5" />}
                  {v === 'board' ? 'Board' : 'List'}
                </button>
              ))}
            </div>
            <Button variant="outline" onClick={exportCsv} disabled={visible.length === 0}>
              <Download /> CSV
            </Button>
            <Button onClick={() => openNew()}>
              <Plus /> Add application
            </Button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search company, role, notes…" className="h-10 pl-10" aria-label="Search applications" />
        </div>
        <Select value={source} onChange={(e) => setSource(e.target.value as Source | '')} className="h-10 w-auto min-w-40" aria-label="Filter by source">
          <option value="">All sources</option>
          {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground">
          <Switch checked={showArchived} onCheckedChange={setShowArchived} />
          Show archived
        </label>
      </div>

      {error && !data ? (
        <EmptyState icon={KanbanSquare} title="Couldn't load your board" action={<Button variant="outline" onClick={reload}>Try again</Button>}>
          {error.message}
        </EmptyState>
      ) : loading && !data ? (
        <div className="grid grid-flow-col auto-cols-[17rem] gap-4 overflow-hidden">
          {STATUSES.slice(0, 5).map((s) => <Skeleton key={s.value} className="h-80 rounded-xl" />)}
        </div>
      ) : apps.length === 0 ? (
        <EmptyState icon={KanbanSquare} title="Your board is empty" action={<Button onClick={() => openNew()}><Plus /> Add your first application</Button>}>
          Add jobs you want to apply to, or ones you already have. Drag them across columns as things move.
        </EmptyState>
      ) : view === 'board' ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-4">
          <div className="grid min-w-max grid-flow-col auto-cols-[17.5rem] gap-4">
            {STATUSES.map((s) => {
              const cards = columns[s.value];
              const isTarget = dropTarget?.status === s.value && dragged != null;
              return (
                <section
                  key={s.value}
                  aria-label={`${s.label} column`}
                  className={cn(
                    'flex max-h-[calc(100dvh-15rem)] min-h-64 flex-col rounded-xl border bg-lane transition-colors',
                    isTarget && 'border-primary/60 bg-secondary/50',
                  )}
                  onDragOver={(e) => {
                    if (!dragged) return;
                    e.preventDefault();
                    // Cards stop propagation and set their own beforeId, so
                    // anything arriving here is empty column: drop at the end.
                    if (dropTarget?.status !== s.value || dropTarget.beforeId !== null) {
                      setDropTarget({ status: s.value, beforeId: null });
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragged) void move(dragged, s.value, dropTarget?.status === s.value ? dropTarget.beforeId : null);
                    setDragId(null);
                    setDropTarget(null);
                  }}
                >
                  <header className="flex items-center gap-2 px-3.5 pt-3 pb-2">
                    <span className="size-2.5 rounded-full" style={{ background: statusColor(s.value) }} />
                    <h2 className="font-sans text-sm font-semibold tracking-normal">{s.label}</h2>
                    <span className="rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground tabular">{cards.length}</span>
                    <Button
                      variant="ghost" size="icon-sm" className="ml-auto size-7"
                      aria-label={`Add to ${s.label}`} onClick={() => openNew(s.value)}
                    >
                      <Plus />
                    </Button>
                  </header>
                  <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-2.5 pb-3">
                    {cards.map((app) => (
                      <div
                        key={app.id}
                        onDragOver={(e) => {
                          if (!dragged || dragged.id === app.id) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const after = e.clientY > rect.top + rect.height / 2;
                          const idx = cards.indexOf(app);
                          const beforeId = after ? (cards[idx + 1]?.id ?? null) : app.id;
                          if (dropTarget?.status !== s.value || dropTarget.beforeId !== beforeId) {
                            setDropTarget({ status: s.value, beforeId });
                          }
                        }}
                      >
                        {isTarget && dropTarget?.beforeId === app.id && <DropLine />}
                        <ApplicationCard {...cardProps(app)} />
                      </div>
                    ))}
                    {isTarget && dropTarget?.beforeId === null && <DropLine />}
                    {cards.length === 0 && !isTarget && (
                      <p className="grid flex-1 place-items-center rounded-lg border-2 border-dashed py-8 text-xs text-muted-foreground">
                        {s.hint}
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <ListView apps={visible} onMove={(a, st) => void move(a, st)} />
      )}

      <ApplicationForm
        open={formOpen}
        onOpenChange={setFormOpen}
        application={editing}
        defaultStatus={newStatus}
        onSaved={onSaved}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.company}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its interviews and status history go with it; linked contacts are kept. If you only want it off the board, archive it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleting && void remove(deleting)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DropLine() {
  return <div className="mb-2.5 h-1 rounded-full bg-primary" />;
}

function ListView({ apps, onMove }: { apps: Application[]; onMove: (app: Application, status: Status) => void }) {
  const sorted = [...apps].sort(
    (a, b) => (b.applied_on ?? b.created_at).localeCompare(a.applied_on ?? a.created_at),
  );
  return (
    <div className="card-soft overflow-x-auto rounded-xl">
      <table className="w-full min-w-[52rem] text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-semibold">Role</th>
            <th className="px-4 py-3 font-semibold">Status</th>
            <th className="px-4 py-3 font-semibold">Source</th>
            <th className="px-4 py-3 font-semibold">Applied</th>
            <th className="px-4 py-3 font-semibold">Next step</th>
            <th className="px-4 py-3 text-right font-semibold">Salary</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((a) => (
            <tr key={a.id} className={cn('border-b last:border-0 hover:bg-muted/50', a.archived && 'opacity-60')}>
              <td className="max-w-72 px-4 py-3">
                <Link to={`/applications/${a.id}`} className="block truncate font-semibold hover:text-primary">{a.role}</Link>
                <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  <span className={cn('size-1.5 rounded-full', PRIORITY_DOT[a.priority])} />
                  {a.company}{a.location ? ` · ${a.location}` : ''}
                </span>
              </td>
              <td className="px-4 py-3">
                <div className="relative w-36">
                  <StatusDot status={a.status} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
                  <Select
                    value={a.status}
                    onChange={(e) => onMove(a, e.target.value as Status)}
                    className="h-8 rounded-full border pl-7 text-xs font-semibold"
                    aria-label={`Status of ${a.company}`}
                  >
                    {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </Select>
                </div>
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{SOURCE_LABEL[a.source]}</td>
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground tabular">{formatDay(a.applied_on, 'd MMM yy') || '—'}</td>
              <td className="max-w-56 px-4 py-3">
                {a.next_action_on ? (
                  <span className={cn('block truncate', isOverdue(a.next_action_on) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                    {a.next_action || 'Next step'} · {relativeDay(a.next_action_on)}
                  </span>
                ) : <span className="text-muted-foreground">—</span>}
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap tabular">{formatSalary(a.salary_min, a.salary_max, a.currency) || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
