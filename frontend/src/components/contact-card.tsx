import { Link } from 'react-router-dom';
import { Link2, Mail, Pencil, Phone, Trash2 } from 'lucide-react';
import { ConfirmDelete } from '@/components/confirm-delete';
import { StatusDot } from '@/components/status';
import { Button } from '@/components/ui/button';
import { formatDay } from '@/lib/format';
import type { Contact } from '@/lib/types';
import { cn } from '@/lib/utils';

export function ContactCard({
  contact: c, onEdit, onDelete, showApplication, className,
}: {
  contact: Contact;
  onEdit: () => void;
  onDelete: () => void | Promise<void>;
  showApplication?: boolean;
  className?: string;
}) {
  return (
    <li className={cn('flex flex-col gap-2 rounded-lg border p-3.5', className)}>
      <div className="flex items-start gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
          {c.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{c.name}</p>
          <p className="truncate text-xs text-muted-foreground">{[c.title, c.company].filter(Boolean).join(' · ') || '—'}</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.name}`} onClick={onEdit}><Pencil /></Button>
        <ConfirmDelete title={`Delete ${c.name}?`} description="This removes the contact everywhere." onConfirm={onDelete}>
          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${c.name}`}><Trash2 /></Button>
        </ConfirmDelete>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {c.email && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" asChild><a href={`mailto:${c.email}`}><Mail /> Email</a></Button>}
        {c.phone && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" asChild><a href={`tel:${c.phone}`}><Phone /> Call</a></Button>}
        {c.linkedin_url && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" asChild><a href={c.linkedin_url} target="_blank" rel="noreferrer"><Link2 /> LinkedIn</a></Button>}
      </div>
      {showApplication && c.application && (
        <Link to={`/applications/${c.application.id}`} className="flex items-center gap-1.5 truncate text-xs font-medium text-muted-foreground hover:text-primary">
          <StatusDot status={c.application.status} /> {c.application.company} · {c.application.role}
        </Link>
      )}
      {c.last_contacted_on && <p className="text-xs text-muted-foreground">Last contacted {formatDay(c.last_contacted_on)}</p>}
      {c.notes && <p className="line-clamp-3 text-sm whitespace-pre-wrap text-muted-foreground">{c.notes}</p>}
    </li>
  );
}
