import { fromSupabase } from '../middleware/error.js';

/**
 * Hang { company, role, status } of the parent application on each row.
 *
 * A second query rather than a PostgREST embed: the FK is the composite
 * (application_id, user_id), and a plain `in` lookup reads the same under
 * RLS without depending on how PostgREST resolves that relationship.
 */
export async function attachApplications(db, rows) {
  const ids = [...new Set(rows.map((r) => r.application_id).filter(Boolean))];
  if (ids.length === 0) return rows.map((r) => ({ ...r, application: null }));

  const { data, error } = await db.from('applications').select('id, company, role, status').in('id', ids);
  const failure = fromSupabase(error);
  if (failure) throw failure;

  const byId = new Map(data.map((a) => [a.id, a]));
  return rows.map((r) => ({ ...r, application: byId.get(r.application_id) ?? null }));
}
