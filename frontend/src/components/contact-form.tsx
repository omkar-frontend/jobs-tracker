import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/date-picker';
import { z } from 'zod';
import { Field, Select, blankToNull, fieldErrors } from '@/components/form-bits';
import { api } from '@/lib/api';
import type { ApplicationRef, Contact } from '@/lib/types';
import { focusFirstInvalid, optionalEmail, optionalUrl, requiredText, text, useFormValidation } from '@/lib/validation';

const schema = z
  .object({
    name: requiredText(120, 'Enter their name.', 'Name'),
    title: text(120, 'Title'),
    company: text(120, 'Company'),
    email: optionalEmail,
    phone: text(40, 'Phone').refine(
      (v) => v === '' || /^\+?[\d\s().-]{6,}$/.test(v),
      'Use digits, spaces and + ( ) -, like +44 20 7946 0958',
    ),
    linkedinUrl: optionalUrl('https://www.linkedin.com/in/jane-cooper'),
    notes: text(5000, 'Notes'),
  })
  .loose();

export function ContactForm({
  open, onOpenChange, contact, applicationId, applications, defaultCompany, onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact?: Contact | null;
  applicationId?: string;
  applications?: ApplicationRef[];
  defaultCompany?: string;
  onSaved: (contact: Contact) => void;
}) {
  const blank = React.useCallback(() => ({
    applicationId: contact?.application_id ?? applicationId ?? '',
    name: contact?.name ?? '',
    title: contact?.title ?? '',
    company: contact?.company ?? defaultCompany ?? '',
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    linkedinUrl: contact?.linkedin_url ?? '',
    lastContactedOn: contact?.last_contacted_on ?? '',
    notes: contact?.notes ?? '',
  }), [contact, applicationId, defaultCompany]);

  const [form, setForm] = React.useState(blank);
  const { errors, setErrors, validate, revalidate, reset } = useFormValidation(schema);
  const [busy, setBusy] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);

  React.useEffect(() => {
    if (open) {
      setForm(blank());
      reset();
    }
  }, [open, blank, reset]);

  type FormState = ReturnType<typeof blank>;
  const update = (patch: Partial<FormState>) =>
    setForm((f) => {
      const next = { ...f, ...patch };
      revalidate(next);
      return next;
    });

  const set = (key: keyof FormState) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      update({ [key]: e.target.value } as Partial<FormState>);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Object.keys(validate(form)).length) return focusFirstInvalid(formRef.current);
    const body = {
      applicationId: form.applicationId || null,
      name: form.name.trim(),
      title: blankToNull(form.title),
      company: blankToNull(form.company),
      email: blankToNull(form.email),
      phone: blankToNull(form.phone),
      linkedinUrl: blankToNull(form.linkedinUrl),
      lastContactedOn: form.lastContactedOn || null,
      notes: blankToNull(form.notes),
    };
    setBusy(true);
    try {
      const { contact: saved } = contact
        ? await api.contacts.update(contact.id, body)
        : await api.contacts.create(body);
      toast.success(contact ? 'Contact updated' : `${saved.name} added`);
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setErrors(fieldErrors(err));
      focusFirstInvalid(formRef.current);
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contact ? 'Edit contact' : 'Add a contact'}</DialogTitle>
          <DialogDescription>Recruiters, referrers, hiring managers: whoever can move things along.</DialogDescription>
        </DialogHeader>

        <form ref={formRef} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" error={errors.name}>
            <Input id="name" value={form.name} onChange={set('name')} required maxLength={120} autoFocus placeholder="Jane Cooper" />
          </Field>
          <Field optional label="Title" htmlFor="title" error={errors.title}>
            <Input id="title" value={form.title} onChange={set('title')} maxLength={120} placeholder="Technical Recruiter" />
          </Field>
          <Field optional label="Company" htmlFor="company" error={errors.company}>
            <Input id="company" value={form.company} onChange={set('company')} maxLength={120} placeholder="Acme Corp" />
          </Field>
          {applications && !applicationId ? (
            <Field optional label="Linked application" htmlFor="applicationId" error={errors.applicationId}>
              <Select id="applicationId" value={form.applicationId} onChange={set('applicationId')}>
                <option value="">None</option>
                {applications.map((a) => <option key={a.id} value={a.id}>{a.company} — {a.role}</option>)}
              </Select>
            </Field>
          ) : (
            <Field optional label="Last contacted" htmlFor="lastContactedOn" error={errors.lastContactedOn}>
              <DatePicker id="lastContactedOn" value={form.lastContactedOn} onChange={(v) => update({ lastContactedOn: v })} />
            </Field>
          )}
          <Field optional label="Email" htmlFor="email" error={errors.email}>
            <Input id="email" type="email" value={form.email} onChange={set('email')} maxLength={254} placeholder="jane.cooper@acme.com" />
          </Field>
          <Field optional label="Phone" htmlFor="phone" error={errors.phone}>
            <Input id="phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={40} placeholder="+44 20 7946 0958" />
          </Field>
          <Field optional label="LinkedIn" htmlFor="linkedinUrl" error={errors.linkedinUrl}>
            <Input id="linkedinUrl" type="url" value={form.linkedinUrl} onChange={set('linkedinUrl')} placeholder="https://www.linkedin.com/in/jane-cooper" />
          </Field>
          {applications && !applicationId && (
            <Field optional label="Last contacted" htmlFor="lastContactedOn" error={errors.lastContactedOn}>
              <DatePicker id="lastContactedOn" value={form.lastContactedOn} onChange={(v) => update({ lastContactedOn: v })} />
            </Field>
          )}
          <Field optional label="Notes" htmlFor="notes" error={errors.notes} className="sm:col-span-2">
            <Textarea id="notes" value={form.notes} onChange={set('notes')} rows={3} maxLength={5000} placeholder="How you met, what you talked about, when to follow up…" />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {contact ? 'Save changes' : 'Add contact'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
