import * as React from 'react';
import { Laptop, Loader2, LogOut, Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { Field, fieldErrors } from '@/components/form-bits';
import { NotificationsCard } from '@/components/notifications-card';
import { PageHeader } from '@/components/page-header';
import { useTheme, type Theme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/auth';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { z } from 'zod';
import { focusFirstInvalid, requiredText, useFormValidation } from '@/lib/validation';

const profileSchema = z.object({
  displayName: requiredText(60, 'Enter the name to show in the app.', 'Name'),
  weeklyGoal: z.string().trim().refine(
    (v) => /^\d+$/.test(v) && +v >= 1 && +v <= 100,
    'Enter a whole number from 1 to 100.',
  ),
});

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Laptop },
];

export function SettingsPage() {
  const { profile, user, setProfile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const [name, setName] = React.useState(profile?.display_name ?? '');
  const [goal, setGoal] = React.useState(String(profile?.weekly_goal ?? 10));
  const { errors, setErrors, validate, revalidate } = useFormValidation(profileSchema);
  const [busy, setBusy] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);

  React.useEffect(() => {
    if (profile) {
      setName(profile.display_name);
      setGoal(String(profile.weekly_goal));
    }
  }, [profile]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Object.keys(validate({ displayName: name, weeklyGoal: goal })).length) return focusFirstInvalid(formRef.current);
    setBusy(true);
    try {
      const { profile: saved } = await api.profile.update({ displayName: name.trim(), weeklyGoal: Number(goal) });
      setProfile(saved);
      toast.success('Saved');
    } catch (err) {
      setErrors(fieldErrors(err));
      focusFirstInvalid(formRef.current);
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings" />

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>Signed in as {user?.email}</CardDescription>
          </CardHeader>
          <form ref={formRef} onSubmit={save} noValidate className="grid gap-4 sm:grid-cols-2">
            <Field label="Display name" htmlFor="displayName" error={errors.displayName}>
              <Input
                id="displayName" value={name} required maxLength={60} placeholder="Jane Cooper"
                onChange={(e) => { setName(e.target.value); revalidate({ displayName: e.target.value, weeklyGoal: goal }); }}
              />
            </Field>
            <Field label="Weekly application goal" htmlFor="weeklyGoal" error={errors.weeklyGoal} hint="Shown on the dashboard.">
              <Input
                id="weeklyGoal" inputMode="numeric" value={goal} required placeholder="10"
                onChange={(e) => { setGoal(e.target.value); revalidate({ displayName: name, weeklyGoal: e.target.value }); }}
              />
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
            </div>
          </form>
        </Card>

        <NotificationsCard />

        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>System follows your device and switches with it.</CardDescription>
          </CardHeader>
          <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={cn(
                  'flex cursor-pointer flex-col items-center gap-2 rounded-md border px-3 py-4 text-sm font-medium transition-colors',
                  theme === value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Session</CardTitle>
            <CardDescription>Signs you out on every device.</CardDescription>
          </CardHeader>
          <div>
            <Button variant="outline" onClick={() => void signOut()}><LogOut /> Sign out</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
