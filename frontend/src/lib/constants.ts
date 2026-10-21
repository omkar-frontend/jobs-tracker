import type { InterviewKind, Outcome, Source, Status, WorkMode } from '@/lib/types';

export const STATUSES: { value: Status; label: string; hint: string }[] = [
  { value: 'wishlist',  label: 'Wishlist',  hint: 'Saved, not applied yet' },
  { value: 'applied',   label: 'Applied',   hint: 'Application sent' },
  { value: 'screening', label: 'Screening', hint: 'OA, recruiter call, shortlisting' },
  { value: 'interview', label: 'Interview', hint: 'In the interview loop' },
  { value: 'offer',     label: 'Offer',     hint: 'Offer in hand' },
  { value: 'rejected',  label: 'Rejected',  hint: 'Closed by them' },
  { value: 'ghosted',   label: 'Ghosted',   hint: 'No reply for a long time' },
];

export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.value, s.label])) as Record<Status, string>;

/** The CSS custom property holding a status's hue. */
export const statusColor = (s: Status) => `var(--st-${s})`;

export const SOURCES: { value: Source; label: string }[] = [
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'naukri', label: 'Naukri' },
  { value: 'indeed', label: 'Indeed' },
  { value: 'company_site', label: 'Company site' },
  { value: 'referral', label: 'Referral' },
  { value: 'recruiter', label: 'Recruiter' },
  { value: 'jobs_board', label: 'Jobs Board' },
  { value: 'other', label: 'Other' },
];
export const SOURCE_LABEL = Object.fromEntries(SOURCES.map((s) => [s.value, s.label])) as Record<Source, string>;

export const WORK_MODES: { value: WorkMode; label: string }[] = [
  { value: 'onsite', label: 'On-site' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'remote', label: 'Remote' },
];
export const WORK_MODE_LABEL = Object.fromEntries(WORK_MODES.map((s) => [s.value, s.label])) as Record<WorkMode, string>;

export const PRIORITIES = [
  { value: 1, label: 'High' },
  { value: 2, label: 'Medium' },
  { value: 3, label: 'Low' },
] as const;

export const INTERVIEW_KINDS: { value: InterviewKind; label: string }[] = [
  { value: 'phone', label: 'Phone screen' },
  { value: 'technical', label: 'Technical' },
  { value: 'hr', label: 'HR' },
  { value: 'managerial', label: 'Managerial' },
  { value: 'assignment', label: 'Assignment' },
  { value: 'onsite', label: 'On-site' },
  { value: 'other', label: 'Other' },
];
export const KIND_LABEL = Object.fromEntries(INTERVIEW_KINDS.map((s) => [s.value, s.label])) as Record<InterviewKind, string>;

export const OUTCOMES: { value: Outcome; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Not cleared' },
  { value: 'cancelled', label: 'Cancelled' },
];
export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.map((s) => [s.value, s.label])) as Record<Outcome, string>;
