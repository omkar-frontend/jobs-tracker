import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncRoute } from '../middleware/error.js';
import { searchLocations } from '../lib/locations.js';

const router = Router();
router.use(requireAuth);

const searchQuery = z.object({
  q: z.string().trim().max(80),
  // ISO 3166-1 alpha-2 of the person's own country; its places rank first.
  near: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(),
});

/** GET /api/locations?q=pun&near=IN - cities matching `q`. */
router.get('/', validate(searchQuery, 'query'), asyncRoute(async (req, res) => {
  const { q, near } = req.validatedQuery;
  // Reference data, the same for everyone: let the browser reuse an answer briefly.
  res.set('Cache-Control', 'private, max-age=300');
  res.json({ locations: await searchLocations(q, { near }) });
}));

export default router;
