import 'dotenv/config';
import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  PUBLIC_URL: z.string().default('http://localhost:4000'), // HTTPS URL Meta calls (webhook + payment return pages)
  INBOX_URL: z.string().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_SSL: bool(false),

  // Meta / WhatsApp Cloud API
  WA_VERIFY_TOKEN: z.string().default('change-me-verify-token'),
  META_APP_SECRET: z.string().default(''),
  WA_ACCESS_TOKEN: z.string().default(''),
  WA_API_VERSION: z.string().default('v23.0'),
  WA_DRY_RUN: bool(false), // log + store outbound messages instead of calling Meta (simulator / local dev)

  // Auth for the staff inbox
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  SIGNING_SECRET: z.string().default(''), // signs payment links; defaults to JWT_SECRET

  // AI
  AI_PROVIDER: z.enum(['openai', 'anthropic']).default('openai'),
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: z.string().default('gpt-4.1-mini'),
  OPENAI_TRANSCRIBE_MODEL: z.string().default('gpt-4o-mini-transcribe'),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  AI_TIMEOUT_MS: z.coerce.number().default(25000),

  // Conversation behaviour
  SESSION_RESUME_MINUTES: z.coerce.number().default(30), // quiet longer than this mid-flow → "continue or start over?"
  SESSION_EXPIRE_HOURS: z.coerce.number().default(72), // quiet longer than this → cart cleared, back to menu
  CART_REMINDER_AFTER_MINUTES: z.coerce.number().default(60),

  // Email (any SMTP)
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.string().default('WhatsApp Bot <bot@example.com>'),

  // Google Sheets (service account JSON, raw or base64)
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().default(''),

  // Payments
  JAZZCASH_SANDBOX: bool(true),
  EASYPAISA_SANDBOX: bool(true),

  // Platform admin (can create tenants through the API)
  PLATFORM_ADMIN_EMAILS: z.string().default(''),
  SCHEDULER_ENABLED: bool(true),
  SIMULATOR_ENABLED: bool(true),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment:\n' + parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}

export const config = {
  ...parsed.data,
  SIGNING_SECRET: parsed.data.SIGNING_SECRET || parsed.data.JWT_SECRET,
  isProd: parsed.data.NODE_ENV === 'production',
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  platformAdmins: parsed.data.PLATFORM_ADMIN_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};

if (config.isProd && !config.META_APP_SECRET && !config.WA_DRY_RUN) {
  console.error('❌ META_APP_SECRET is required in production (webhook signature verification).');
  process.exit(1);
}
