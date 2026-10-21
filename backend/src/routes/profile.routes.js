import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncRoute, fromSupabase } from '../middleware/error.js';

/**
 * Profile only. Sign-up, sign-in, sign-out, refresh and password reset all
 * happen in the browser against Supabase Auth directly -- this API never sees
 * a password and has no session of its own.
 */
const router = Router();
router.use(requireAuth);

const COLUMNS = 'id, display_name, weekly_goal, created_at';

/** The trigger's rule, mirrored: email local-part, else a friendly default. */
function deriveDisplayName(user) {
  const local = String(user.email ?? '').split('@')[0].trim();
  return local ? local.slice(0, 60) : 'Friend';
}

/**
 * GET /api/profile - get-or-create.
 *
 * The row is normally minted by the on_auth_user_created_job_tracker trigger.
 * Accounts that predate it (this Supabase project is shared with other apps)
 * get one here instead of being shown a form for data we already hold.
 */
router.get('/', asyncRoute(async (req, res) => {
  const shapedUser = { id: req.user.id, email: req.user.email, createdAt: req.user.created_at };

  const read = async () =>
    req.db.from('profiles').select(COLUMNS).eq('id', req.user.id).maybeSingle();

  let { data, error } = await read();
  let failure = fromSupabase(error);
  if (failure) throw failure;

  if (!data) {
    // ignoreDuplicates so a concurrent first request cannot clobber the row.
    const { error: seedError } = await req.db.from('profiles').upsert(
      { id: req.user.id, display_name: deriveDisplayName(req.user) },
      { onConflict: 'id', ignoreDuplicates: true },
    );
    failure = fromSupabase(seedError);
    if (failure) throw failure;

    ({ data, error } = await read());
    failure = fromSupabase(error);
    if (failure) throw failure;
  }

  res.json({ user: shapedUser, profile: data });
}));

const profilePatch = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    weeklyGoal: z.number().int().min(1).max(100).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

router.patch('/', validate(profilePatch), asyncRoute(async (req, res) => {
  const { displayName, weeklyGoal } = req.body;
  const patch = {
    ...(displayName !== undefined && { display_name: displayName }),
    ...(weeklyGoal !== undefined && { weekly_goal: weeklyGoal }),
  };

  // upsert, not update: a user who predates the trigger has no row yet.
  const { data, error } = await req.db
    .from('profiles')
    .upsert({ id: req.user.id, ...patch }, { onConflict: 'id' })
    .select(COLUMNS)
    .single();
  const failure = fromSupabase(error);
  if (failure) throw failure;

  res.json({ profile: data });
}));

export default router;
