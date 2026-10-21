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
import { api, type ApplicationInput } from '@/lib/api';
import { PRIORITIES, SOURCES, STATUSES, WORK_MODES } from '@/lib/constants';
import { todayISO } from '@/lib/format';
import type { Application, Source, Status, WorkMode } from '@/lib/types';

type FormState = {
  company: string;
  role: string;
  jobUrl: string;
  location: string;
  workMode: WorkMode | '';
  source: Source;
  status: Status;
  priority: string;
  salaryMin: string;
  salaryMax: string;
  currency: string;
  appliedOn: string;
  nextAction: string;
  nextActionOn: string;
  notes: string;
};

const PIPELINE: Status[] = ['applied', 'screening', 'interview', 'offer'];

function initialState(app?: Application | null, status?: Status): FormState {
  return {
    company: app?.company ?? '',
    role: app?.role ?? '',
    jobUrl: app?.job_url ?? '',
    location: app?.location ?? '',
    workMode: app?.work_mode ?? '',
    source: app?.source ?? 'linkedin',
    status: app?.status ?? status ?? 'wishlist',
    priority: String(app?.priority ?? 2),
    salaryMin: app?.salary_min != null ? String(app.salary_min) : '',
    salaryMax: app?.salary_max != null ? String(app.salary_max) : '',
    currency: app?.currency ?? 'INR',
    appliedOn: app?.applied_on ?? '',
    nextAction: app?.next_action ?? '',
    nextActionOn: app?.next_action_on ?? '',
    notes: app?.notes ?? '',
  };
}

/**
 * Add or edit an application. One form for both: `application` decides which.
 */
export function ApplicationForm({
  open, onOpenChange, application, defaultStatus, onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  application?: Application | null;
  defaultStatus?: Status;
  onSaved: (app: Application) => void;
}) {
  const [form, setForm] = React.useState<FormState>(() => initialState(application, defaultStatus));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);

  // Fresh form every time the dialog opens.
  React.useEffect(() => {
    if (open) {
      setForm(initialState(application, defaultStatus));
      setErrors({});
    }
  }, [open, application, defaultStatus]);

  const set = <K extends keyof FormState>(key: K) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const body: ApplicationInput = {
      company: form.company.trim(),
      role: form.role.trim(),
      jobUrl: blankToNull(form.jobUrl),
      location: blankToNull(form.location),
      workMode: form.workMode || null,
      source: form.source,
      status: form.status,
      priority: Number(form.priority),
      salaryMin: numberOrNull(form.salaryMin),
      salaryMax: numberOrNull(form.salaryMax),
      currency: form.currency.trim().toUpperCase() || 'INR',
      // Stamp the local date ourselves; the database falls back to UTC's.
      appliedOn: form.appliedOn || (PIPELINE.includes(form.status) ? todayISO() : null),
      nextAction: blankToNull(form.nextAction),
      nextActionOn: form.nextActionOn || null,
      notes: blankToNull(form.notes),
    };

    setBusy(true);
    setErrors({});
    try {
      const { application: saved } = application
        ? await api.applications.update(application.id, body)
        : await api.applications.create(body);
      toast.success(application ? 'Saved' : `${saved.company} added`);
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{application ? 'Edit application' : 'Add an application'}</DialogTitle>
          <DialogDescription>Only company and role are required. Fill in the rest as you go.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Company" htmlFor="company" error={errors.company}>
            <Input id="company" value={form.company} onChange={set('company')} required maxLength={120} autoFocus placeholder="Acme Corp" />
          </Field>
          <Field label="Role" htmlFor="role" error={errors.role}>
            <Input id="role" value={form.role} onChange={set('role')} required maxLength={160} placeholder="Frontend Engineer" />
          </Field>

          <Field label="Job link" htmlFor="jobUrl" error={errors.jobUrl} className="sm:col-span-2">
            <Input id="jobUrl" type="url" value={form.jobUrl} onChange={set('jobUrl')} placeholder="https://…" />
          </Field>

          <Field label="Status" htmlFor="status" error={errors.status}>
            <Select id="status" value={form.status} onChange={set('status')}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="priority" error={errors.priority}>
            <Select id="priority" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </Field>

          <Field label="Source" htmlFor="source" error={errors.source}>
            <Select id="source" value={form.source} onChange={set('source')}>
              {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </Field>
          <Field label="Applied on" htmlFor="appliedOn" error={errors.appliedOn} hint="Filled with today when you apply.">
            <Input id="appliedOn" type="date" value={form.appliedOn} onChange={set('appliedOn')} />
          </Field>

          <Field label="Location" htmlFor="location" error={errors.location}>
            <Input id="location" value={form.location} onChange={set('location')} maxLength={120} placeholder="Pune" />
          </Field>
          <Field label="Work mode" htmlFor="workMode" error={errors.workMode}>
            <Select id="workMode" value={form.workMode} onChange={set('workMode')}>
              <option value="">Not sure</option>
              {WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </Select>
          </Field>

          <div className="grid grid-cols-[1fr_1fr_5.5rem] gap-2 sm:col-span-2">
            <Field label="Salary from" htmlFor="salaryMin" error={errors.salaryMin}>
              <Input id="salaryMin" inputMode="numeric" value={form.salaryMin} onChange={set('salaryMin')} placeholder="1200000" />
            </Field>
            <Field label="to" htmlFor="salaryMax" error={errors.salaryMax}>
              <Input id="salaryMax" inputMode="numeric" value={form.salaryMax} onChange={set('salaryMax')} placeholder="1800000" />
            </Field>
            <Field label="Currency" htmlFor="currency" error={errors.currency}>
              <Input id="currency" value={form.currency} onChange={set('currency')} maxLength={3} className="uppercase" />
            </Field>
          </div>

          <Field label="Next step" htmlFor="nextAction" error={errors.nextAction}>
            <Input id="nextAction" value={form.nextAction} onChange={set('nextAction')} maxLength={200} placeholder="Follow up with recruiter" />
          </Field>
          <Field label="Next step due" htmlFor="nextActionOn" error={errors.nextActionOn}>
            <Input id="nextActionOn" type="date" value={form.nextActionOn} onChange={set('nextActionOn')} />
          </Field>

          <Field label="Notes" htmlFor="notes" error={errors.notes} className="sm:col-span-2">
            <Textarea id="notes" value={form.notes} onChange={set('notes')} rows={4} maxLength={10000} placeholder="Team, tech stack, why you're excited, salary talks…" />
          </Field>

          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {application ? 'Save changes' : 'Add to board'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
