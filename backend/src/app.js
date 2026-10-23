import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { env, isProd } from './config/env.js';
import { errorHandler, notFound } from './middleware/error.js';
import profileRoutes from './routes/profile.routes.js';
import applicationRoutes from './routes/applications.routes.js';
import interviewRoutes from './routes/interviews.routes.js';
import contactRoutes from './routes/contacts.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import pushRoutes from './routes/push.routes.js';
import locationRoutes from './routes/locations.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // No cookies to carry: the browser sends its Supabase token in a header,
  // so a plain origin allowlist is all CORS needs.
  app.use(cors({ origin: env.frontendUrls }));
  app.use(express.json({ limit: '64kb' }));
  app.use(morgan(isProd ? 'combined' : 'dev'));

  app.get('/api/health', (_req, res) =>
    res.json({ ok: true, service: 'callback', schema: env.dbSchema, time: new Date().toISOString() }),
  );

  app.use('/api/profile', profileRoutes);
  app.use('/api/applications', applicationRoutes);
  app.use('/api/interviews', interviewRoutes);
  app.use('/api/contacts', contactRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/locations', locationRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
