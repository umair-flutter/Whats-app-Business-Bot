import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { api } from './api/routes.js';
import { paymentsRouter } from './api/payments.js';
import { config } from './config.js';
import { pool } from './db.js';
import { logger } from './logger.js';
import { startScheduler } from './services/scheduler.js';
import { webhookRouter } from './webhook/router.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.get('/health', async (_req, res) => {
  try {
    await pool.query('select 1');
    res.json({ ok: true, dryRun: config.WA_DRY_RUN });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// Order matters: webhook + Stripe need the RAW body, so they are mounted before any JSON parser.
app.use(webhookRouter);
app.use(paymentsRouter);
app.use('/api', cors({ origin: config.corsOrigins, credentials: false }), api);

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status ?? err.statusCode ?? 500;
  if (status >= 500) logger.error({ err }, 'unhandled error');
  res.status(status).json({ error: status >= 500 && config.isProd ? 'Server error' : err.message });
});

const server = app.listen(config.PORT, () => {
  logger.info(`🤖 WhatsApp bot listening on :${config.PORT}  (webhook: ${config.PUBLIC_URL}/webhook${config.WA_DRY_RUN ? ', DRY-RUN' : ''})`);
  startScheduler();
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    logger.info('shutting down…');
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
