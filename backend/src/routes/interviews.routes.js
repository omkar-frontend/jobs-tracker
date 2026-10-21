import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { requireIdParam } from '../middleware/params.js';
import { ApiError, asyncRoute, fromSupabase } from '../middleware/error.js';
import { optionalText, optionalUrl, toRow, uuid } from '../lib/fields.js';
import { attachApplications } from '../lib/attach.js';

const router = Router();
router.use(requireAuth);
router.use('/:id', requireIdParam('That interview is not in your list.'));

const COLUMNS = 'id, application_id, title, kind, scheduled_at, duration_min, meeting_link, outcome, notes, created_at';

const FIELD_MAP = {
  applicationId: 'application_id',
  title: 'title',
  kind: 'kind',
  scheduledAt: 'scheduled_at',
  durationMin: 'duration_min',
  meetingLink: 'meeting_link',
  outcome: 'outcome',
  notes: 'notes',
};

const fields = {
  applicationId: uuid,
  title: z.string().trim().min(1, 'Name the round, e.g. "Round 1 - DSA".').max(120),
  kind: z.enum(['phone', 'technical', 'hr', 'managerial', 'assignment', 'onsite', 'other']),
  scheduledAt: z.iso.datetime({ offset: true }).nullish().transform((v) => v ?? null),
  durationMin: z.number().int().min(5).max(600).nullish().transform((v) => v ?? null),
  meetingLink: optionalUrl,
  outcome: z.enum(['pending', 'passed', 'failed', 'cancelled']),
  notes: optionalText(5000),
};

const createBody = z.object({
  ...fields,
  kind: fields.kind.default('technical'),
  outcome: fields.outcome.default('pending'),
}).partial({ scheduledAt: true, durationMin: true, meetingLink: true, notes: true });

// An interview cannot be moved to another application; delete and re-add.
const { applicationId: _ignored, ...editable } = fields;
const patchBody = z.object(editable).partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const listQuery = z.object({
  scope: z.enum(['upcoming', 'past', 'all']).default('all'),
  applicationId: uuid.optional(),
});

/** GET /api/interviews?scope=upcoming|past|all&applicationId= */
router.get('/', validate(listQuery, 'query'), asyncRoute(async (req, res) => {
  const { scope, applicationId } = req.validatedQuery;
  const now = new Date().toISOString();

  let query = req.db.from('interviews').select(COLUMNS);
  if (applicationId) query = query.eq('application_id', applicationId);
  if (scope === 'upcoming') {
    // Unscheduled rounds count as upcoming: they are still ahead of you.
    query = query.or(`scheduled_at.gte.${now},scheduled_at.is.null`).eq('outcome', 'pending')
      .order('scheduled_at', { ascending: true, nullsFirst: false });
  } else if (scope === 'past') {
    query = query.or(`scheduled_at.lt.${now},outcome.neq.pending`)
      .order('scheduled_at', { ascending: false, nullsFirst: false });
  } else {
    query = query.order('scheduled_at', { ascending: false, nullsFirst: true });
  }

  const { data, error } = await query;
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.json({ interviews: await attachApplications(req.db, data) });
}));

router.post('/', validate(createBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('interviews')
    .insert({ user_id: req.user.id, ...toRow(req.body, FIELD_MAP) })
    .select(COLUMNS)
    .single();
  // The composite FK refuses an application that is not yours.
  if (error?.code === '23503') throw new ApiError(404, 'That application is not on your board.');
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.status(201).json({ interview: data });
}));

router.patch('/:id', validate(patchBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('interviews').update(toRow(req.body, FIELD_MAP)).eq('id', req.params.id)
    .select(COLUMNS).maybeSingle();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That interview is not in your list.');
  res.json({ interview: data });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('interviews').delete().eq('id', req.params.id).select('id').maybeSingle();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That interview is not in your list.');
  res.json({ ok: true, id: data.id });
}));

export default router;
