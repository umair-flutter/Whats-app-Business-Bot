import { Router, raw } from 'express';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { verifySignature } from '../whatsapp/signature.js';
import { processWebhook } from './processor.js';

export const webhookRouter = Router();

// GET /webhook — Meta verification handshake.
webhookRouter.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === config.WA_VERIFY_TOKEN) {
    logger.info('✅ Meta webhook verified');
    res.status(200).type('text/plain').send(String(challenge));
    return;
  }
  res.sendStatus(403);
});

// POST /webhook — incoming messages & delivery statuses.
// Raw body is required to verify X-Hub-Signature-256.
webhookRouter.post('/webhook', raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const rawBody = req.body as Buffer;
  if (config.META_APP_SECRET) {
    if (!verifySignature(rawBody, req.get('x-hub-signature-256'), config.META_APP_SECRET)) {
      logger.warn('webhook signature mismatch — rejected');
      res.sendStatus(401);
      return;
    }
  } else if (config.isProd) {
    res.sendStatus(401);
    return;
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.sendStatus(400);
    return;
  }
  // Acknowledge immediately (Meta retries if we take > ~10s), then process.
  res.sendStatus(200);
  processWebhook(body).catch((err) => logger.error({ err }, 'webhook processing error'));
});
