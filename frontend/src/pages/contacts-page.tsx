import * as React from 'react';
import { Plus, Search, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ContactCard } from '@/components/contact-card';
import { ContactForm } from '@/components/contact-form';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import type { Contact } from '@/lib/types';

export function ContactsPage() {
  const { data, setData, loading, error, reload } = useResource(() => api.contacts.list().then((r) => r.contacts), []);
  const apps = useResource(() => api.applications.list('false').then((r) => r.applications), []);
  const [query, setQuery] = React.useState('');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Contact | null>(null);

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((c) =>
      !q || `${c.name} ${c.title ?? ''} ${c.company ?? ''} ${c.email ?? ''} ${c.application?.company ?? ''}`.toLowerCase().includes(q));
  }, [data, query]);

  const remove = async (c: Contact) => {
    try {
      await api.contacts.remove(c.id);
      setData((list) => (list ?? []).filter((x) => x.id !== c.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    }
  };

  return (
    <div>
      <PageHeader
        title="Contacts"
        description="Recruiters, referrers and interviewers worth keeping in touch with."
        actions={<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add contact</Button>}
      />

      <div className="relative mb-5 w-full sm:w-80">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people or companies…" className="h-10 pl-10" aria-label="Search contacts" />
      </div>

      {error && !data ? (
        <EmptyState icon={Users} title="Couldn't load contacts" action={<Button variant="outline" onClick={reload}>Try again</Button>}>
          {error.message}
        </EmptyState>
      ) : loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)}</div>
      ) : (data ?? []).length === 0 ? (
        <EmptyState icon={Users} title="No contacts yet">
          A referral is the best channel there is. Keep the people who can give one here.
        </EmptyState>
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No one matches "{query}".</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((c) => (
            <ContactCard
              key={c.id} contact={c} showApplication className="card-soft rounded-xl p-4"
              onEdit={() => { setEditing(c); setFormOpen(true); }} onDelete={() => remove(c)}
            />
          ))}
        </ul>
      )}

      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editing}
        applications={apps.data ?? []}
        onSaved={() => reload()}
      />
    </div>
  );
}
