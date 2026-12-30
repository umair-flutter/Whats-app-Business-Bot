import { app } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { logger } from './logger.js';
import { startScheduler } from './services/scheduler.js';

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
