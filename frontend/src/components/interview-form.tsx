import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, Select, blankToNull, fieldErrors, numberOrNull } from '@/components/form-bits';
import { api } from '@/lib/api';
import { INTERVIEW_KINDS, OUTCOMES } from '@/lib/constants';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import type { ApplicationRef, Interview, InterviewKind, Outcome } from '@/lib/types';

/**
 * Add or edit an interview round. Pass `applicationId` to pin it to one
 * application, or `applications` to let the user pick.
 */
export function InterviewForm({
  open, onOpenChange, interview, applicationId, applications, onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interview?: Interview | null;
  applicationId?: string;
  applications?: ApplicationRef[];
  onSaved: (interview: Interview) => void;
}) {
  const blank = React.useCallback(() => ({
    applicationId: interview?.application_id ?? applicationId ?? applications?.[0]?.id ?? '',
    title: interview?.title ?? '',
    kind: (interview?.kind ?? 'technical') as InterviewKind,
    scheduledAt: toLocalInput(interview?.scheduled_at ?? null),
    durationMin: interview?.duration_min != null ? String(interview.duration_min) : '60',
    meetingLink: interview?.meeting_link ?? '',
    outcome: (interview?.outcome ?? 'pending') as Outcome,
    notes: interview?.notes ?? '',
  }), [interview, applicationId, applications]);

  const [form, setForm] = React.useState(blank);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setForm(blank());
      setErrors({});
    }
  }, [open, blank]);

  const set = (key: keyof ReturnType<typeof blank>) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const body = {
      title: form.title.trim(),
      kind: form.kind,
      scheduledAt: fromLocalInput(form.scheduledAt),
      durationMin: numberOrNull(form.durationMin),
      meetingLink: blankToNull(form.meetingLink),
      outcome: form.outcome,
      notes: blankToNull(form.notes),
    };
    setBusy(true);
    setErrors({});
    try {
      const { interview: saved } = interview
        ? await api.interviews.update(interview.id, body)
        : await api.interviews.create({ ...body, applicationId: form.applicationId });
      toast.success(interview ? 'Interview updated' : 'Interview added');
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  const pickable = !interview && !applicationId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{interview ? 'Edit interview' : 'Add an interview'}</DialogTitle>
          <DialogDescription>Times are in your own time zone.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {pickable && (
            <Field label="Application" htmlFor="applicationId" error={errors.applicationId} className="sm:col-span-2">
              <Select id="applicationId" value={form.applicationId} onChange={set('applicationId')} required>
                {(applications ?? []).map((a) => (
                  <option key={a.id} value={a.id}>{a.company} — {a.role}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Round" htmlFor="title" error={errors.title}>
            <Input id="title" value={form.title} onChange={set('title')} required maxLength={120} autoFocus placeholder="Round 1 - DSA" />
          </Field>
          <Field label="Type" htmlFor="kind" error={errors.kind}>
            <Select id="kind" value={form.kind} onChange={set('kind')}>
              {INTERVIEW_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
          </Field>
          <Field label="When" htmlFor="scheduledAt" error={errors.scheduledAt}>
            <Input id="scheduledAt" type="datetime-local" value={form.scheduledAt} onChange={set('scheduledAt')} />
          </Field>
          <Field label="Duration (minutes)" htmlFor="durationMin" error={errors.durationMin}>
            <Input id="durationMin" type="number" min={5} max={600} step={5} value={form.durationMin} onChange={set('durationMin')} />
          </Field>
          <Field label="Meeting link" htmlFor="meetingLink" error={errors.meetingLink}>
            <Input id="meetingLink" type="url" value={form.meetingLink} onChange={set('meetingLink')} placeholder="https://meet.google.com/…" />
          </Field>
          <Field label="Outcome" htmlFor="outcome" error={errors.outcome}>
            <Select id="outcome" value={form.outcome} onChange={set('outcome')}>
              {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </Field>
          <Field label="Notes" htmlFor="notes" error={errors.notes} className="sm:col-span-2">
            <Textarea id="notes" value={form.notes} onChange={set('notes')} rows={4} maxLength={5000} placeholder="Questions asked, who interviewed you, what to prep next…" />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || (pickable && !form.applicationId)}>
              {busy && <Loader2 className="animate-spin" />}
              {interview ? 'Save changes' : 'Add interview'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
