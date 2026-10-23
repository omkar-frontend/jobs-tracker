import * as React from 'react';
import { BellRing, Loader2, Send, Share } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '@/components/form-bits';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/context/auth';
import { api, ApiError } from '@/lib/api';
import { disablePush, enablePush, previewNotification, readPushState, type PushState } from '@/lib/push';

const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const hourLabel = (h: number) => {
  const suffix = h < 12 ? 'am' : 'pm';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:00 ${suffix}`;
};

/**
 * Daily notifications for this device.
 *
 * Two different things are being set here: the *time* belongs to the account
 * (the sender reads it in the profile's time zone), while the *subscription*
 * belongs to this browser on this device. Turning the switch off only silences
 * the device you are on.
 */
export function NotificationsCard() {
  const { profile, setProfile } = useAuth();
  const [push, setPush] = React.useState<PushState | null>(null);
  const [pending, setPending] = React.useState<'switch' | 'hour' | 'zone' | null>(null);

  // What the user just asked for, shown until the round trip lands, so the
  // switch does not sit still for the seconds a subscribe takes.
  const [wantedOn, setWantedOn] = React.useState<boolean | null>(null);
  const [wantedHour, setWantedHour] = React.useState<number | null>(null);

  const refresh = React.useCallback(
    () => readPushState().then(setPush).catch(() => setPush(null)),
    [],
  );
  React.useEffect(() => { void refresh(); }, [refresh]);

  const toggle = async (on: boolean) => {
    setWantedOn(on);
    setPending('switch');
    // One toast, rewritten per stage, instead of four stacked.
    const id = toast.loading(on ? 'Turning notifications on…' : 'Turning notifications off…');
    try {
      if (on) {
        await enablePush((step) => toast.loading(step, { id }));
        // Save this device's zone with it: "9 am" has to mean 9 am here.
        const { profile: next } = await api.profile.update({ notificationsEnabled: true, timezone: deviceTimezone() });
        setProfile(next);
        toast.success('Notifications are on for this device', { id });
      } else {
        await disablePush((step) => toast.loading(step, { id }));
        const { profile: next } = await api.profile.update({ notificationsEnabled: false });
        setProfile(next);
        toast.success('Notifications are off for this device', { id });
      }
    } catch (err) {
      toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'Could not change that.', { id });
    } finally {
      // Read the device back before dropping the optimistic value, or the
      // switch flicks back for a frame.
      await refresh();
      setPending(null);
      setWantedOn(null);
    }
  };

  const setHour = async (hour: number) => {
    setWantedHour(hour);
    setPending('hour');
    try {
      const { profile: next } = await api.profile.update({ notificationHour: hour });
      setProfile(next);
      toast.success(`You'll be notified around ${hourLabel(hour)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save that.');
    } finally {
      setPending(null);
      setWantedHour(null);
    }
  };

  const adoptDeviceZone = async () => {
    setPending('zone');
    try {
      const { profile: next } = await api.profile.update({ timezone: deviceTimezone() });
      setProfile(next);
      toast.success(`Time zone set to ${next.timezone}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save that.');
    } finally {
      setPending(null);
    }
  };

  const preview = async () => {
    try {
      await previewNotification();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not show a preview.');
    }
  };

  const busy = pending !== null;
  const on = wantedOn ?? (!!push?.subscribed && !!profile?.notifications_enabled);
  const hour = wantedHour ?? profile?.notification_hour ?? 9;
  const zone = profile?.timezone ?? 'UTC';
  const zoneDiffers = zone !== deviceTimezone();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription className="text-pretty">
          One notification a day at the time you choose, and only when there is something to act on:
          an interview today or tomorrow, follow-ups that are due, or a Monday recap of last week.
        </CardDescription>
      </CardHeader>

      {push?.support === 'needs-install' ? (
        <div className="flex gap-3 rounded-md border bg-muted/40 px-3 py-2.5 text-sm text-pretty">
          <Share className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            On iPhone and iPad, notifications only work once Callback is on your Home Screen. Tap
            <strong> Share</strong>, then <strong>Add to Home Screen</strong>, and open it from there.
          </span>
        </div>
      ) : push?.support === 'unsupported' ? (
        <p className="rounded-md border bg-muted/40 px-3 py-2.5 text-sm text-pretty text-muted-foreground">
          This browser can't show notifications. Try Chrome, Edge, Firefox or Safari.
        </p>
      ) : (
        <div className="space-y-4">
          <Label className="flex cursor-pointer items-center justify-between gap-4">
            <span className="flex items-center gap-2">
              <BellRing className="size-4 text-muted-foreground" /> Notify me on this device
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {pending === 'switch' && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Switch checked={on} disabled={busy || !push} onCheckedChange={(v) => void toggle(v)} />
            </span>
          </Label>

          {push?.permission === 'denied' && (
            <p className="text-xs text-pretty text-muted-foreground">
              Notifications are blocked for this site in your browser settings. Allow them there, then
              turn this on.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="min-w-0">
              <Label htmlFor="notification-hour">Time</Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                In {zone}
                {zoneDiffers && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => void adoptDeviceZone()}
                      disabled={busy}
                      className="cursor-pointer font-medium text-primary-text underline-offset-4 hover:underline"
                    >
                      Use {deviceTimezone()}
                    </button>
                  </>
                )}
              </p>
            </div>
            <span className="flex items-center gap-2">
              {pending === 'hour' && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Select
                id="notification-hour"
                value={hour}
                disabled={busy}
                onChange={(e) => void setHour(Number(e.target.value))}
                className="w-32"
              >
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </Select>
            </span>
          </div>

          {on && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <p className="text-xs text-pretty text-muted-foreground">
                See what a notification looks like on this device.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => void preview()}>
                <Send /> Show a preview
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
