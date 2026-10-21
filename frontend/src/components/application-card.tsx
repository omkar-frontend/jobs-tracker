import * as React from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowRightLeft, CalendarClock, MapPin, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { StatusDot } from '@/components/status';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { STATUSES, WORK_MODE_LABEL } from '@/lib/constants';
import { formatDay, formatSalary, isOverdue, relativeDay } from '@/lib/format';
import type { Application, Status } from '@/lib/types';
import { cn } from '@/lib/utils';

export const PRIORITY_DOT = ['', 'bg-destructive', 'bg-[var(--st-interview)]', 'bg-muted-foreground/40'];

export function ApplicationCard({
  app, dragging, onDragStart, onDragEnd, onMove, onEdit, onArchive, onDelete,
}: {
  app: Application;
  dragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  onMove: (status: Status) => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const salary = formatSalary(app.salary_min, app.salary_max, app.currency);
  const where = [app.location, app.work_mode && WORK_MODE_LABEL[app.work_mode]].filter(Boolean).join(' · ');
  const overdue = isOverdue(app.next_action_on);

  return (
    <article
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        'group card-soft relative cursor-grab rounded-lg p-3.5 transition-[transform,opacity,box-shadow] active:cursor-grabbing',
        'hover:-translate-y-0.5 hover:shadow-md',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Link
            to={`/applications/${app.id}`}
            className="block truncate text-sm font-semibold hover:text-primary after:absolute after:inset-0"
            draggable={false}
          >
            {app.role}
          </Link>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <span title={['', 'High', 'Medium', 'Low'][app.priority] + ' priority'} className={cn('size-1.5 shrink-0 rounded-full', PRIORITY_DOT[app.priority])} />
            {app.company}
          </p>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${app.company}`}
              className="relative z-10 -mt-1 -mr-1.5 size-7 opacity-60 group-hover:opacity-100"
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuItem onSelect={onEdit}><Pencil /> Edit</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5"><ArrowRightLeft className="size-3.5" /> Move to</DropdownMenuLabel>
            {STATUSES.filter((s) => s.value !== app.status).map((s) => (
              <DropdownMenuItem key={s.value} onSelect={() => onMove(s.value)}>
                <StatusDot status={s.value} className="mx-1" /> {s.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onArchive}><Archive /> {app.archived ? 'Unarchive' : 'Archive'}</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:text-destructive"><Trash2 /> Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {(where || salary) && (
        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {where && <span className="flex min-w-0 items-center gap-1"><MapPin className="size-3 shrink-0" /><span className="truncate">{where}</span></span>}
          {salary && <span className="tabular font-medium text-foreground/80">{salary}</span>}
        </div>
      )}

      {(app.next_action_on || app.applied_on) && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2.5 text-xs">
          {app.next_action_on ? (
            <span
              className={cn('flex min-w-0 items-center gap-1 font-medium', overdue ? 'text-destructive' : 'text-muted-foreground')}
              title={app.next_action ?? 'Next step'}
            >
              <CalendarClock className="size-3 shrink-0" />
              <span className="truncate">{app.next_action || 'Next step'} · {relativeDay(app.next_action_on)}</span>
            </span>
          ) : <span />}
          {app.applied_on && (
            <span className="shrink-0 text-muted-foreground tabular">{formatDay(app.applied_on, 'd MMM')}</span>
          )}
        </div>
      )}
    </article>
  );
}
