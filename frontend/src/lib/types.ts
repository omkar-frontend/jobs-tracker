export type Status = 'wishlist' | 'applied' | 'screening' | 'interview' | 'offer' | 'rejected' | 'ghosted';
export type Source =
  | 'linkedin' | 'naukri' | 'indeed' | 'company_site' | 'referral' | 'recruiter' | 'jobs_board' | 'other';
export type WorkMode = 'onsite' | 'hybrid' | 'remote';
export type InterviewKind = 'phone' | 'technical' | 'hr' | 'managerial' | 'assignment' | 'onsite' | 'other';
export type Outcome = 'pending' | 'passed' | 'failed' | 'cancelled';

export type User = { id: string; email: string; createdAt: string };

export type Profile = {
  id: string;
  display_name: string;
  weekly_goal: number;
  timezone: string;
  notifications_enabled: boolean;
  /** Local hour, 0-23, in `timezone`. */
  notification_hour: number;
  created_at: string;
};

export type Application = {
  id: string;
  company: string;
  role: string;
  job_url: string | null;
  location: string | null;
  work_mode: WorkMode | null;
  source: Source;
  status: Status;
  priority: 1 | 2 | 3;
  /** numeric comes back from PostgREST as a number (or a string for huge values). */
  salary_min: number | string | null;
  salary_max: number | string | null;
  currency: string;
  applied_on: string | null;
  next_action: string | null;
  next_action_on: string | null;
  notes: string | null;
  position: number;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type ApplicationRef = Pick<Application, 'id' | 'company' | 'role' | 'status'>;

export type Interview = {
  id: string;
  application_id: string;
  title: string;
  kind: InterviewKind;
  scheduled_at: string | null;
  duration_min: number | null;
  meeting_link: string | null;
  outcome: Outcome;
  notes: string | null;
  created_at: string;
  application?: ApplicationRef | null;
};

export type Contact = {
  id: string;
  application_id: string | null;
  name: string;
  title: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  notes: string | null;
  last_contacted_on: string | null;
  created_at: string;
  application?: ApplicationRef | null;
};

export type StatusEvent = {
  id: string;
  from_status: Status | null;
  to_status: Status;
  changed_at: string;
};

export type Stats = {
  today: string;
  total: number;
  active: number;
  by_status: Partial<Record<Status, number>>;
  applied_this_week: number;
  weekly_goal: number | null;
  funnel: { applied: number; screening: number; interview: number; offer: number };
  weekly: { week_start: string; count: number }[];
  sources: { source: Source; applied: number; responded: number }[];
  followups_due: number;
  interviews_next_7_days: number;
};

export type Followup = Pick<Application, 'id' | 'company' | 'role' | 'status' | 'next_action' | 'next_action_on'>;

/** A city from GET /api/locations. `label` is what goes into the field. */
export type LocationResult = {
  label: string;
  name: string;
  detail: string;
  kind: 'city';
  countryCode: string;
  match: { start: number; end: number };
};
