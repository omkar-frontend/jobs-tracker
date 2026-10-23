import type {
  Application, Contact, Followup, Interview, InterviewKind, LocationResult, Outcome, Profile, Source, Stats,
  Status, StatusEvent, User, WorkMode,
} from '@/lib/types';
import { supabase } from '@/lib/supabase';

const BASE = (import.meta.env.VITE_BACKEND_URL ?? 'http://localhost:5002').replace(/\/$/, '');

const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export class ApiError extends Error {
  status: number;
  details?: { field: string; message: string }[];
  constructor(status: number, message: string, details?: ApiError['details']) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/* ---------------------------------------------------------------------------
 * Bearer token
 *
 * supabase.auth.getSession() re-reads and re-parses storage on every call, and
 * this runs before every request -- several times for one board load. Mirror
 * the token here and let onAuthStateChange keep it current.
 * ------------------------------------------------------------------------- */
let cachedToken: string | null = null;
let cachedExpiresAt: number | null = null;
/** True once onAuthStateChange has told us definitively whether a session exists. */
let sessionResolved = false;

/** Refresh slightly early so a token never goes out mid-flight. */
const EXPIRY_MARGIN_SECONDS = 60;

function remember(session: { access_token: string; expires_at?: number } | null) {
  cachedToken = session?.access_token ?? null;
  cachedExpiresAt = session?.expires_at ?? null;
}

// Fires immediately with INITIAL_SESSION, then on sign-in, sign-out and refresh.
supabase.auth.onAuthStateChange((_event, session) => {
  remember(session);
  sessionResolved = true;
});

function cachedTokenIsUsable() {
  if (!cachedToken || !cachedExpiresAt) return false;
  return cachedExpiresAt - EXPIRY_MARGIN_SECONDS > Date.now() / 1000;
}

async function getAccessToken(): Promise<string | null> {
  if (cachedTokenIsUsable()) return cachedToken;
  // Signed out, and we know it - don't pay for a storage read to confirm.
  if (sessionResolved && cachedToken === null) return null;
  // Cold start, or at/near expiry - getSession refreshes it for us.
  const { data } = await supabase.auth.getSession();
  remember(data.session);
  return cachedToken;
}

/* ------------------------------------------------------------------------- */

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();

  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // Only the browser knows this. The dashboard uses it to decide what
        // "today" and "this week" mean for follow-ups and the weekly goal.
        'X-Time-Zone': localTimezone(),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running?');
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  if (!res.ok) throw new ApiError(res.status, body?.error ?? res.statusText, body?.details);
  return body as T;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return s ? `?${s}` : '';
};

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

/** What the forms send. Optional text is '' or null when cleared; the API stores NULL. */
export type ApplicationInput = {
  company: string;
  role: string;
  jobUrl?: string | null;
  location?: string | null;
  workMode?: WorkMode | null;
  source?: Source;
  status?: Status;
  priority?: number;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string;
  appliedOn?: string | null;
  nextAction?: string | null;
  nextActionOn?: string | null;
  notes?: string | null;
  position?: number;
  archived?: boolean;
};

export type InterviewInput = {
  applicationId: string;
  title: string;
  kind?: InterviewKind;
  scheduledAt?: string | null;
  durationMin?: number | null;
  meetingLink?: string | null;
  outcome?: Outcome;
  notes?: string | null;
};

export type ContactInput = {
  applicationId?: string | null;
  name: string;
  title?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  notes?: string | null;
  lastContactedOn?: string | null;
};

export const api = {
  /** Profile only - auth itself is supabase.auth, straight from the browser. */
  profile: {
    get: () => request<{ user: User; profile: Profile | null }>('/profile'),
    update: (body: Partial<{
      displayName: string; weeklyGoal: number; timezone: string;
      notificationsEnabled: boolean; notificationHour: number;
    }>) =>
      request<{ profile: Profile }>('/profile', json('PATCH', body)),
  },

  /** This device's push subscription. Sending is a separate scheduled job. */
  push: {
    key: () => request<{ key: string }>('/push/key'),
    subscribe: (body: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
      request<{ subscription: { id: string } }>('/push/subscribe', json('POST', body)),
    remove: (endpoint: string) => request<{ ok: true }>('/push/subscribe', json('DELETE', { endpoint })),
  },

  /** Cities matching `q` (at least 2 characters). */
  locations: (q: string, near: string | undefined, signal?: AbortSignal) =>
    request<{ locations: LocationResult[] }>('/locations' + qs({ q, near }), { signal }),

  dashboard: () =>
    request<{ stats: Stats; followups: Followup[]; interviews: Interview[] }>('/dashboard'),

  applications: {
    list: (archived: 'true' | 'false' | 'all' = 'false') =>
      request<{ applications: Application[] }>('/applications' + qs({ archived })),
    get: (id: string) =>
      request<{ application: Application; interviews: Interview[]; contacts: Contact[]; events: StatusEvent[] }>(
        `/applications/${id}`,
      ),
    create: (body: ApplicationInput) =>
      request<{ application: Application }>('/applications', json('POST', body)),
    update: (id: string, body: Partial<ApplicationInput>) =>
      request<{ application: Application }>(`/applications/${id}`, json('PATCH', body)),
    remove: (id: string) => request<{ ok: true }>(`/applications/${id}`, { method: 'DELETE' }),
  },

  interviews: {
    list: (params: { scope?: 'upcoming' | 'past' | 'all'; applicationId?: string } = {}) =>
      request<{ interviews: Interview[] }>('/interviews' + qs(params)),
    create: (body: InterviewInput) => request<{ interview: Interview }>('/interviews', json('POST', body)),
    update: (id: string, body: Partial<Omit<InterviewInput, 'applicationId'>>) =>
      request<{ interview: Interview }>(`/interviews/${id}`, json('PATCH', body)),
    remove: (id: string) => request<{ ok: true }>(`/interviews/${id}`, { method: 'DELETE' }),
  },

  contacts: {
    list: (params: { applicationId?: string } = {}) =>
      request<{ contacts: Contact[] }>('/contacts' + qs(params)),
    create: (body: ContactInput) => request<{ contact: Contact }>('/contacts', json('POST', body)),
    update: (id: string, body: Partial<ContactInput>) =>
      request<{ contact: Contact }>(`/contacts/${id}`, json('PATCH', body)),
    remove: (id: string) => request<{ ok: true }>(`/contacts/${id}`, { method: 'DELETE' }),
  },
};
