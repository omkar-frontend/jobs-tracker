import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncRoute, fromSupabase } from '../middleware/error.js';
import { localDate, requestTimezone } from '../lib/fields.js';
import { attachApplications } from '../lib/attach.js';

const router = Router();
router.use(requireAuth);

/**
 * GET /api/dashboard - the numbers (one RPC) plus the two to-do lists:
 * follow-ups due within a week, and interviews in the next fortnight.
 * "Today" is the browser's, from X-Time-Zone.
 */
router.get('/', asyncRoute(async (req, res) => {
  const tz = requestTimezone(req);
  const now = new Date();
  const fortnight = new Date(now.getTime() + 14 * 86_400_000);

  const [stats, followups, interviews] = await Promise.all([
    req.db.rpc('pipeline_stats', { p_tz: tz }),
    req.db.from('applications')
      .select('id, company, role, status, next_action, next_action_on')
      .eq('archived', false)
      .not('status', 'in', '(rejected,ghosted)')
      .not('next_action_on', 'is', null)
      .lte('next_action_on', localDate(tz, 7))
      .order('next_action_on', { ascending: true })
      .limit(20),
    req.db.from('interviews')
      .select('id, application_id, title, kind, scheduled_at, duration_min, meeting_link, outcome')
      .eq('outcome', 'pending')
      .gte('scheduled_at', now.toISOString())
      .lt('scheduled_at', fortnight.toISOString())
      .order('scheduled_at', { ascending: true })
      .limit(20),
  ]);

  for (const r of [stats, followups, interviews]) {
    const failure = fromSupabase(r.error);
    if (failure) throw failure;
  }

  res.json({
    stats: stats.data,
    followups: followups.data,
    interviews: await attachApplications(req.db, interviews.data),
  });
}));

export default router;
