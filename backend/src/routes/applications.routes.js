import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { requireIdParam } from '../middleware/params.js';
import { ApiError, asyncRoute, fromSupabase } from '../middleware/error.js';
import { optionalDate, optionalText, optionalUrl, toRow } from '../lib/fields.js';

const router = Router();
router.use(requireAuth);
router.use('/:id', requireIdParam('That application is not on your board.'));

export const STATUSES = ['wishlist', 'applied', 'screening', 'interview', 'offer', 'rejected', 'ghosted'];
const SOURCES = ['linkedin', 'naukri', 'indeed', 'company_site', 'referral', 'recruiter', 'jobs_board', 'other'];

const COLUMNS = [
  'id', 'company', 'role', 'job_url', 'location', 'work_mode', 'source', 'status', 'priority',
  'salary_min', 'salary_max', 'currency', 'applied_on', 'next_action', 'next_action_on',
  'notes', 'position', 'archived', 'created_at', 'updated_at',
].join(', ');

const FIELD_MAP = {
  company: 'company',
  role: 'role',
  jobUrl: 'job_url',
  location: 'location',
  workMode: 'work_mode',
  source: 'source',
  status: 'status',
  priority: 'priority',
  salaryMin: 'salary_min',
  salaryMax: 'salary_max',
  currency: 'currency',
  appliedOn: 'applied_on',
  nextAction: 'next_action',
  nextActionOn: 'next_action_on',
  notes: 'notes',
  position: 'position',
  archived: 'archived',
};

const money = z.number().nonnegative().max(1e12).nullish().transform((v) => v ?? null);

const fields = {
  company: z.string().trim().min(1, 'Which company?').max(120),
  role: z.string().trim().min(1, 'Which role?').max(160),
  jobUrl: optionalUrl,
  location: optionalText(120),
  workMode: z.enum(['onsite', 'hybrid', 'remote']).nullish().transform((v) => v ?? null),
  source: z.enum(SOURCES),
  status: z.enum(STATUSES),
  priority: z.number().int().min(1).max(3),
  salaryMin: money,
  salaryMax: money,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Three-letter code, e.g. INR'),
  appliedOn: optionalDate,
  nextAction: optionalText(200),
  nextActionOn: optionalDate,
  notes: optionalText(10000),
  position: z.number().finite(),
  archived: z.boolean(),
};

const salaryOrdered = (v) => v.salaryMin == null || v.salaryMax == null || v.salaryMax >= v.salaryMin;
const salaryMessage = { message: 'Max salary must be at least the min.', path: ['salaryMax'] };

const createBody = z
  .object({
    ...fields,
    source: fields.source.default('other'),
    status: fields.status.default('wishlist'),
    priority: fields.priority.default(2),
    currency: fields.currency.default('INR'),
  })
  .partial({ jobUrl: true, location: true, workMode: true, salaryMin: true, salaryMax: true,
             appliedOn: true, nextAction: true, nextActionOn: true, notes: true, position: true, archived: true })
  .refine(salaryOrdered, salaryMessage);

const patchBody = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })
  .refine(salaryOrdered, salaryMessage);

const listQuery = z.object({
  archived: z.enum(['true', 'false', 'all']).default('false'),
});

/** GET /api/applications - the board. Ordered for display: column, then position. */
router.get('/', validate(listQuery, 'query'), asyncRoute(async (req, res) => {
  let query = req.db.from('applications').select(COLUMNS)
    .order('position', { ascending: true })
    .order('created_at', { ascending: false });
  const { archived } = req.validatedQuery;
  if (archived !== 'all') query = query.eq('archived', archived === 'true');

  const { data, error } = await query;
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.json({ applications: data });
}));

/** GET /api/applications/:id - one application with everything hung on it. */
router.get('/:id', asyncRoute(async (req, res) => {
  const id = req.params.id;
  const [app, interviews, contacts, events] = await Promise.all([
    req.db.from('applications').select(COLUMNS).eq('id', id).maybeSingle(),
    req.db.from('interviews').select('*').eq('application_id', id)
      .order('scheduled_at', { ascending: true, nullsFirst: false }),
    req.db.from('contacts').select('*').eq('application_id', id).order('name'),
    req.db.from('status_events').select('id, from_status, to_status, changed_at')
      .eq('application_id', id).order('changed_at', { ascending: true }),
  ]);

  for (const r of [app, interviews, contacts, events]) {
    const failure = fromSupabase(r.error);
    if (failure) throw failure;
  }
  if (!app.data) throw new ApiError(404, 'That application is not on your board.');

  res.json({
    application: app.data,
    interviews: interviews.data,
    contacts: contacts.data,
    events: events.data,
  });
}));

/** POST /api/applications */
router.post('/', validate(createBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('applications')
    .insert({ user_id: req.user.id, ...toRow(req.body, FIELD_MAP) })   // RLS checks user_id too
    .select(COLUMNS)
    .single();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.status(201).json({ application: data });
}));

/**
 * PATCH /api/applications/:id
 *
 * Also how a card moves on the board: { status, position }. The status change
 * is logged by a database trigger, not here, so the history cannot be skipped.
 */
router.patch('/:id', validate(patchBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('applications')
    .update(toRow(req.body, FIELD_MAP))
    .eq('id', req.params.id)
    .select(COLUMNS)
    .maybeSingle();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That application is not on your board.');
  res.json({ application: data });
}));

/** DELETE /api/applications/:id - interviews and history go with it; contacts are unlinked. */
router.delete('/:id', asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('applications').delete().eq('id', req.params.id).select('id').maybeSingle();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That application is not on your board.');
  res.json({ ok: true, id: data.id });
}));

export default router;
