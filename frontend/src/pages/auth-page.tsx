import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo';
import { StatusBadge } from '@/components/status';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/lib/supabase';
import type { Status } from '@/lib/types';

const PREVIEW: { company: string; role: string; status: Status }[] = [
  { company: 'Northwind', role: 'Frontend Engineer', status: 'interview' },
  { company: 'Globex', role: 'Full-stack Developer', status: 'screening' },
  { company: 'Initech', role: 'React Developer', status: 'applied' },
  { company: 'Umbrella', role: 'SDE II', status: 'offer' },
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

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const displayName = String(form.get('displayName') ?? '').trim();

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

  return (
    <div className="relative min-h-dvh">
      <div aria-hidden className="backdrop-grid pointer-events-none absolute inset-x-0 top-0 h-[420px]" />
      <header className="relative mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Logo />
        <ThemeToggle />
      </header>

      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-10 md:grid-cols-[1.15fr_1fr] md:py-16">
        <div className="animate-rise space-y-6">
          <h1 className="text-4xl leading-[1.05] font-bold text-balance sm:text-6xl">
            Every application, <span className="text-primary">one board.</span>
          </h1>
          <p className="max-w-md text-base text-pretty text-muted-foreground sm:text-lg">
            Move jobs from wishlist to offer, keep interviews and recruiters in one place,
            and see which channels actually get you replies.
          </p>
          <ul className="max-w-md space-y-2" aria-label="Example applications">
            {PREVIEW.map((p, i) => (
              <li
                key={p.company}
                className="card-soft flex animate-rise items-center justify-between gap-3 rounded-lg px-4 py-3"
                style={{ animationDelay: `${0.08 * (i + 1)}s` }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.role}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.company}</span>
                </span>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
        </div>

        <div className="card-soft animate-rise rounded-xl p-6" style={{ animationDelay: '0.1s' }}>
          <Tabs value={mode} onValueChange={(v) => { setMode(v); setNotice(null); }}>
            <TabsList className="mb-5 w-full">
              <TabsTrigger value="signin" className="flex-1">Sign in</TabsTrigger>
              <TabsTrigger value="signup" className="flex-1">Create account</TabsTrigger>
            </TabsList>

            <form onSubmit={submit} className="space-y-4">
              <TabsContent value="signup" className="m-0 space-y-2">
                <Label htmlFor="displayName">Your name</Label>
                <Input id="displayName" name="displayName" placeholder="Omkar" maxLength={60} autoComplete="name" />
              </TabsContent>

              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required placeholder="you@example.com" autoComplete="email" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password" name="password" type="password" required minLength={6}
                  placeholder="At least 6 characters"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                />
              </div>

              {notice && (
                <p className="rounded-lg bg-secondary px-4 py-3 text-sm font-medium text-pretty text-secondary-foreground">
                  {notice}
                </p>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />}
                {mode === 'signin' ? 'Sign in' : 'Create account'}
              </Button>
            </form>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
