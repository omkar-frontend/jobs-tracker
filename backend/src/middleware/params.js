import { idParam } from '../lib/fields.js';
import { ApiError } from './error.js';

/** Rejects /:id values that are not uuids before they reach Postgres. */
export function requireIdParam(message = 'Not found.') {
  return (req, _res, next) => {
    if (!idParam.safeParse(req.params).success) return next(new ApiError(404, message));
    next();
  };
}
