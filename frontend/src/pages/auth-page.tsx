import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo';
import { StatusDot } from '@/components/status';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/form-bits';
import { STATUS_LABEL } from '@/lib/constants';
import { supabase } from '@/lib/supabase';
import { z } from 'zod';
import { focusFirstInvalid, optionalEmail, text, useFormValidation } from '@/lib/validation';

const signInSchema = z.object({
  displayName: z.string(),
  email: optionalEmail.refine((v) => v !== '', 'Enter your email address.'),
  password: z.string().min(1, 'Enter your password.'),
});
const signUpSchema = signInSchema.extend({
  displayName: text(60, 'Name'),
  password: z.string().min(6, 'Use at least 6 characters.').max(72, 'Use at most 72 characters.'),
});

const readForm = (form: HTMLFormElement) => {
  const data = new FormData(form);
  return {
    displayName: String(data.get('displayName') ?? ''),
    email: String(data.get('email') ?? '').trim(),
    password: String(data.get('password') ?? ''),
  };
};
import type { Status } from '@/lib/types';

const COLUMNS: { status: Status; items: { company: string; role: string }[] }[] = [
  { status: 'applied', items: [{ company: 'Initech', role: 'React Developer' }, { company: 'Globex', role: 'Full-stack Developer' }] },
  { status: 'interview', items: [{ company: 'Northwind', role: 'Frontend Engineer' }] },
  { status: 'offer', items: [{ company: 'Umbrella', role: 'SDE II' }] },
];

/**
 * Sign-in and sign-up go straight to Supabase Auth from the browser. Our API is
 * never in this path. Once a session exists, AuthProvider swaps the app over.
 *
 * Same Supabase project as radius and jb, so an existing account works here
 * too; the job_tracker profile is created on first visit.
 */
export function AuthPage() {
  const [mode, setMode] = React.useState('signin');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  const { errors, validate, revalidate, reset } = useFormValidation(mode === 'signup' ? signUpSchema : signInSchema);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const values = readForm(formEl);
    if (Object.keys(validate(values)).length) return focusFirstInvalid(formEl);
    const { email, password } = values;
    const displayName = values.displayName.trim();

    setBusy(true);
    setNotice(null);

    const { data, error } =
      mode === 'signin'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({
            email,
            password,
            options: { data: { display_name: displayName || email.split('@')[0] } },
          });

    setBusy(false);

    if (error) {
      toast.error(error.message);
      return;
    }

    // With "Confirm email" on, sign-up returns no session yet.
    if (!data.session) {
      setNotice('Account created. Check your inbox for the confirmation link, then sign in.');
      return;
    }

    toast(mode === 'signin' ? 'Welcome back' : 'Your board is ready');
  };

  const signup = mode === 'signup';
  const switchMode = () => { setMode(signup ? 'signin' : 'signup'); setNotice(null); reset(); };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <header className="flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </header>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-2xl font-semibold tracking-tight">
            {signup ? 'Create your account' : 'Sign in to Callback'}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {signup
              ? 'Track every application from wishlist to offer.'
              : 'Welcome back. Pick up where your search left off.'}
          </p>

          <form
            onSubmit={submit}
            onChange={(e) => revalidate(readForm(e.currentTarget))}
            noValidate
            className="mt-8 space-y-4"
          >
            {signup && (
              <Field optional label="Name" htmlFor="displayName" error={errors.displayName}>
                <Input id="displayName" name="displayName" placeholder="Jane Cooper" maxLength={60} autoComplete="name" />
              </Field>
            )}

            <Field label="Email" htmlFor="email" error={errors.email}>
              <Input id="email" name="email" type="email" required placeholder="jane.cooper@example.com" autoComplete="email" />
            </Field>

            <Field label="Password" htmlFor="password" error={errors.password}>
              <Input
                id="password" name="password" type="password" required
                placeholder={signup ? 'At least 6 characters' : 'Your password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
              />
            </Field>

            {notice && (
              <p className="rounded-md border bg-muted/50 px-3 py-2.5 text-sm text-pretty">{notice}</p>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {signup ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {signup ? 'Already have an account?' : 'New to Callback?'}{' '}
            <button type="button" onClick={switchMode} className="cursor-pointer font-medium text-foreground underline-offset-4 hover:underline">
              {signup ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </div>
      </div>

      <aside className="hidden flex-col justify-center gap-8 border-l bg-sidebar px-12 py-12 lg:flex">
        <div className="max-w-md">
          <h2 className="text-lg font-semibold tracking-tight">Your whole job search on one board</h2>
          <p className="mt-1.5 text-sm text-pretty text-muted-foreground">
            Move applications from wishlist to offer, keep interviews and recruiters alongside them,
            and see which channels actually get you replies.
          </p>
        </div>
        <div className="grid max-w-xl grid-cols-3 gap-3" aria-label="Example board" role="img">
          {COLUMNS.map((col) => (
            <div key={col.status} className="rounded-lg border bg-lane p-2">
              <div className="mb-2 flex items-center gap-2 px-1 text-xs font-medium">
                <StatusDot status={col.status} /> {STATUS_LABEL[col.status]}
                <span className="text-muted-foreground">{col.items.length}</span>
              </div>
              <div className="space-y-2">
                {col.items.map((item) => (
                  <div key={item.company} className="rounded-md border bg-card p-2.5 shadow-xs">
                    <p className="truncate text-xs font-medium">{item.role}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{item.company}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
