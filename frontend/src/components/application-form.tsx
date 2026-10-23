import * as React from 'react';
import { Loader2, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { AutocompleteInput, type Suggestion } from '@/components/autocomplete-input';
import { DatePicker } from '@/components/date-picker';
import { z } from 'zod';
import { Field, Select, blankToNull, fieldErrors } from '@/components/form-bits';
import { api, type ApplicationInput } from '@/lib/api';
import { PRIORITIES, SOURCES, STATUSES, WORK_MODES } from '@/lib/constants';
import { todayISO } from '@/lib/format';
import { suggestRoles } from '@/lib/role-suggestions';
import type { Application, Source, Status, WorkMode } from '@/lib/types';
import {
  amount, focusFirstInvalid, optionalAmount, optionalUrl, requiredText, text, useFormValidation,
} from '@/lib/validation';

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

/**
 * Roles and locations from this person's own applications, most recently
 * touched first, for the suggestion lists. Fetched once and shared by every
 * open of the form; cleared after a save so new values show up next time.
 */
type History = { roles: string[]; locations: string[] };
let historyCache: Promise<History> | null = null;

const uniqueInOrder = (values: (string | null)[]) => {
  const seen = new Set<string>();
  return values.filter((v): v is string => {
    const key = v?.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

function useHistory(open: boolean) {
  const [history, setHistory] = React.useState<History>({ roles: [], locations: [] });
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    historyCache ??= api.applications.list('all').then(({ applications }) => {
      const recent = [...applications].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return { roles: uniqueInOrder(recent.map((a) => a.role)), locations: uniqueInOrder(recent.map((a) => a.location)) };
    });
    historyCache
      .then((h) => { if (!cancelled) setHistory(h); })
      .catch(() => { historyCache = null; });  // suggestions are optional; retry next open
    return () => { cancelled = true; };
  }, [open]);
  return history;
}

/** This browser's country (en-IN -> IN), so nearby places rank first. */
const browserRegion = (() => {
  try {
    return new Intl.Locale(navigator.language).maximize().region;
  } catch {
    return undefined;
  }
})();


type Tab = 'details' | 'more';

/** A real ISO 4217 code, per the browser's own list ("RUP" is three letters but not a currency). */
const CURRENCIES = new Set(
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : [],
);
const isCurrency = (v: string) =>
  /^[A-Za-z]{3}$/.test(v) && (CURRENCIES.size === 0 || CURRENCIES.has(v.toUpperCase()));

/**
 * The same rules as the API's (backend/src/routes/applications.routes.js), but
 * with messages that say how to fix the field.
 */
const schema = z
  .object({
    company: requiredText(120, 'Enter the company name.', 'Company'),
    role: requiredText(160, 'Enter the role you are applying for.', 'Role'),
    jobUrl: optionalUrl('https://careers.acme.com/jobs/123'),
    location: text(120, 'Location'),
    salaryMin: optionalAmount,
    salaryMax: optionalAmount,
    currency: z.string().trim().refine(isCurrency, 'Use a code like USD.'),
    nextAction: text(200, 'Next step'),
    notes: text(10000, 'Notes'),
  })
  .loose()
  .refine(
    (v) => amount(v.salaryMin) == null || amount(v.salaryMax) == null || amount(v.salaryMax)! >= amount(v.salaryMin)!,
    { message: 'The maximum must be at least the minimum.', path: ['salaryMax'] },
  )
  .refine((v) => v.nextAction.trim() !== '' || !v.nextActionOn, {
    message: 'Say what the next step is, or clear its due date.',
    path: ['nextAction'],
  });

/** Fields that live on the "More info" tab, so a validation error there can bring it forward. */
const MORE_FIELDS = ['location', 'workMode', 'salaryMin', 'salaryMax', 'currency', 'nextAction', 'nextActionOn'] as const;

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
    // New applications start dated today; the field stays editable.
    appliedOn: app ? (app.applied_on ?? '') : todayISO(),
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
  const { errors, setErrors, validate, revalidate, reset } = useFormValidation(schema);
  const [busy, setBusy] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);
  const history = useHistory(open);
  const roleSuggestions = React.useCallback((q: string) => suggestRoles(q, history.roles), [history.roles]);

  /** Places you have used before, then cities from the API. */
  const locationSuggestions = React.useCallback(async (q: string, signal: AbortSignal): Promise<Suggestion[]> => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    const mine: Suggestion[] = history.locations
      .filter((l) => l.toLowerCase().includes(needle) && l.toLowerCase() !== needle)
      .slice(0, 3)
      .map((l) => {
        const at = l.toLowerCase().indexOf(needle);
        return { value: l, recent: true, icon: <MapPin />, match: { start: at, end: at + needle.length } };
      });
    const { locations } = await api.locations(q, browserRegion, signal);
    const taken = new Set(mine.map((m) => m.value.toLowerCase()));
    const places: Suggestion[] = locations
      .filter((l) => !taken.has(l.label.toLowerCase()))
      .map((l) => ({ value: l.label, display: l.name, detail: l.detail, icon: <MapPin />, match: l.match }));
    return [...mine, ...places].slice(0, 10);
  }, [history.locations]);
  const [tab, setTab] = React.useState<Tab>('details');

  // Fresh form every time the dialog opens.
  React.useEffect(() => {
    if (open) {
      setForm(initialState(application, defaultStatus));
      reset();
      setTab('details');
    }
  }, [open, application, defaultStatus, reset]);

  /** Bring forward the tab holding the first problem, then focus that field. */
  const showErrors = (next: Record<string, string>) => {
    const keys = Object.keys(next);
    if (keys.length === 0) return;
    const onDetails = keys.some((k) => !(MORE_FIELDS as readonly string[]).includes(k));
    setTab(onDetails ? 'details' : 'more');
    focusFirstInvalid(formRef.current);
  };

  const update = (patch: Partial<FormState>) =>
    setForm((f) => {
      const next = { ...f, ...patch };
      revalidate(next);
      return next;
    });

  const moreFilled = MORE_FIELDS.filter((k) => k !== 'currency' && form[k] !== '').length;
  const moreHasError = MORE_FIELDS.some((k) => errors[k]);

  const set = <K extends keyof FormState>(key: K) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      update({ [key]: e.target.value } as Partial<FormState>);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problems = validate(form);
    if (Object.keys(problems).length) return showErrors(problems);
    const body: ApplicationInput = {
      company: form.company.trim(),
      role: form.role.trim(),
      jobUrl: blankToNull(form.jobUrl),
      location: blankToNull(form.location),
      workMode: form.workMode || null,
      source: form.source,
      status: form.status,
      priority: Number(form.priority),
      salaryMin: amount(form.salaryMin),
      salaryMax: amount(form.salaryMax),
      currency: form.currency.trim().toUpperCase() || 'INR',
      // Stamp the local date ourselves; the database falls back to UTC's.
      appliedOn: form.appliedOn || (PIPELINE.includes(form.status) ? todayISO() : null),
      nextAction: blankToNull(form.nextAction),
      nextActionOn: form.nextActionOn || null,
      notes: blankToNull(form.notes),
    };

    setBusy(true);
    try {
      const { application: saved } = application
        ? await api.applications.update(application.id, body)
        : await api.applications.create(body);
      historyCache = null;
      toast.success(application ? 'Saved' : `${saved.company} added`);
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const next = fieldErrors(err);
      setErrors(next);
      showErrors(next);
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

        <form ref={formRef} onSubmit={submit} noValidate className="space-y-5">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList className="mb-4">
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="more">
                More info
                {moreHasError ? (
                  <span className="size-1.5 rounded-full bg-destructive" aria-label="has errors" />
                ) : moreFilled > 0 ? (
                  <span className="text-xs text-muted-foreground tabular">{moreFilled}</span>
                ) : null}
              </TabsTrigger>
            </TabsList>

            {/* Both panels stay mounted (so validation and autofill still see every
                input) and share one grid cell, so the dialog is always as tall as the
                taller panel and never jumps when you switch tabs. The inactive one is
                invisible: still taking space, but out of view, focus and the a11y tree. */}
            <div className="grid">
            <TabsContent value="details" forceMount className="grid content-start gap-4 [grid-area:1/1] data-[state=inactive]:invisible sm:grid-cols-2">
              <Field label="Company" htmlFor="company" error={errors.company}>
                <Input id="company" value={form.company} onChange={set('company')} required maxLength={120} autoFocus placeholder="Acme Corp" />
              </Field>
              <Field label="Role" htmlFor="role" error={errors.role}>
                <AutocompleteInput
                  id="role" value={form.role} onChange={(role) => update({ role })}
                  getSuggestions={roleSuggestions} required maxLength={160} placeholder="Frontend Engineer"
                />
              </Field>

              <Field label="Job link" htmlFor="jobUrl" error={errors.jobUrl} className="sm:col-span-2">
                <Input id="jobUrl" type="url" value={form.jobUrl} onChange={set('jobUrl')} placeholder="https://careers.acme.com/jobs/123" />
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
              <Field label="Applied on" htmlFor="appliedOn" error={errors.appliedOn}>
                <DatePicker id="appliedOn" value={form.appliedOn} onChange={(v) => update({ appliedOn: v })} />
              </Field>

              <Field label="Notes" htmlFor="notes" error={errors.notes} className="sm:col-span-2">
                <Textarea id="notes" value={form.notes} onChange={set('notes')} rows={4} maxLength={10000} placeholder="Team, tech stack, why you're excited, salary talks…" />
              </Field>
            </TabsContent>

            <TabsContent value="more" forceMount className="grid content-start gap-4 [grid-area:1/1] data-[state=inactive]:invisible sm:grid-cols-2">
              <Field label="Location" htmlFor="location" error={errors.location}>
                <AutocompleteInput
                  id="location" value={form.location} onChange={(location) => update({ location })}
                  loadSuggestions={locationSuggestions} maxLength={120} placeholder="City, e.g. London"
                />
              </Field>
              <Field label="Work mode" htmlFor="workMode" error={errors.workMode}>
                <Select id="workMode" value={form.workMode} onChange={set('workMode')}>
                  <option value="">Not sure</option>
                  {WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </Select>
              </Field>

              <div className="grid grid-cols-[1fr_1fr_5.5rem] gap-2 sm:col-span-2">
                <Field label="Salary from" htmlFor="salaryMin" error={errors.salaryMin}>
                  <Input id="salaryMin" inputMode="numeric" value={form.salaryMin} onChange={set('salaryMin')} placeholder="60000" />
                </Field>
                <Field label="to" htmlFor="salaryMax" error={errors.salaryMax}>
                  <Input id="salaryMax" inputMode="numeric" value={form.salaryMax} onChange={set('salaryMax')} placeholder="80000" />
                </Field>
                <Field label="Currency" htmlFor="currency" error={errors.currency}>
                  <Input id="currency" value={form.currency} onChange={set('currency')} maxLength={3} placeholder="USD" className="uppercase" />
                </Field>
              </div>

              <Field label="Next step" htmlFor="nextAction" error={errors.nextAction}>
                <Input id="nextAction" value={form.nextAction} onChange={set('nextAction')} maxLength={200} placeholder="Email the recruiter for an update" />
              </Field>
              <Field label="Next step due" htmlFor="nextActionOn" error={errors.nextActionOn}>
                <DatePicker id="nextActionOn" value={form.nextActionOn} onChange={(v) => update({ nextActionOn: v })} />
              </Field>
            </TabsContent>
            </div>
          </Tabs>

          <DialogFooter>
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
