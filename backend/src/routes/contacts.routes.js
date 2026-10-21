import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { requireIdParam } from '../middleware/params.js';
import { ApiError, asyncRoute, fromSupabase } from '../middleware/error.js';
import { optionalDate, optionalText, optionalUrl, toRow, uuid } from '../lib/fields.js';
import { attachApplications } from '../lib/attach.js';

const router = Router();
router.use(requireAuth);
router.use('/:id', requireIdParam('That contact is not in your list.'));

const COLUMNS =
  'id, application_id, name, title, company, email, phone, linkedin_url, notes, last_contacted_on, created_at';

const FIELD_MAP = {
  applicationId: 'application_id',
  name: 'name',
  title: 'title',
  company: 'company',
  email: 'email',
  phone: 'phone',
  linkedinUrl: 'linkedin_url',
  notes: 'notes',
  lastContactedOn: 'last_contacted_on',
};

const fields = {
  // null unlinks the contact from any application.
  applicationId: uuid.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(1, 'Who is it?').max(120),
  title: optionalText(120),
  company: optionalText(120),
  email: optionalText(254).refine((v) => v === null || /^\S+@\S+\.\S+$/.test(v), { message: 'That email looks off.' }),
  phone: optionalText(40),
  linkedinUrl: optionalUrl,
  notes: optionalText(5000),
  lastContactedOn: optionalDate,
};

const createBody = z.object(fields).partial({
  applicationId: true, title: true, company: true, email: true, phone: true,
  linkedinUrl: true, notes: true, lastContactedOn: true,
});
const patchBody = z.object(fields).partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const listQuery = z.object({ applicationId: uuid.optional() });

router.get('/', validate(listQuery, 'query'), asyncRoute(async (req, res) => {
  let query = req.db.from('contacts').select(COLUMNS).order('name');
  if (req.validatedQuery.applicationId) query = query.eq('application_id', req.validatedQuery.applicationId);
  const { data, error } = await query;
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.json({ contacts: await attachApplications(req.db, data) });
}));

router.post('/', validate(createBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('contacts')
    .insert({ user_id: req.user.id, ...toRow(req.body, FIELD_MAP) })
    .select(COLUMNS)
    .single();
  if (error?.code === '23503') throw new ApiError(404, 'That application is not on your board.');
  const failure = fromSupabase(error);
  if (failure) throw failure;
  res.status(201).json({ contact: data });
}));

router.patch('/:id', validate(patchBody), asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('contacts').update(toRow(req.body, FIELD_MAP)).eq('id', req.params.id)
    .select(COLUMNS).maybeSingle();
  if (error?.code === '23503') throw new ApiError(404, 'That application is not on your board.');
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That contact is not in your list.');
  res.json({ contact: data });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const { data, error } = await req.db
    .from('contacts').delete().eq('id', req.params.id).select('id').maybeSingle();
  const failure = fromSupabase(error);
  if (failure) throw failure;
  if (!data) throw new ApiError(404, 'That contact is not in your list.');
  res.json({ ok: true, id: data.id });
}));

export default router;
