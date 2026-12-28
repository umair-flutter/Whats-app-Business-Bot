import Anthropic from '@anthropic-ai/sdk';
import OpenAI, { toFile } from 'openai';
import { config } from '../config.js';
import { exec, many, one } from '../db.js';
import { logger } from '../logger.js';
import { isOpen } from '../lib/time.js';
import type { Client, Lang } from '../types.js';

/**
 * AI engine for free-text messages.
 *  - builtin  : OpenAI or Claude with the client's FAQ + live catalog + hours as context.
 *               Returns structured intent so "2 large pepperoni pls" goes straight into the cart.
 *  - project1 : reuse the Project 1 "AI Customer Support Agent" (RAG over the client's documents)
 *               through its public /chat endpoint.
 */

export interface AiResult {
  reply: string;
  intent: 'answer' | 'order' | 'book' | 'track' | 'human' | 'menu' | 'unknown';
  items: { product_id: string; qty: number }[];
  confident: boolean;
}

let openai: OpenAI | null = null;
let anthropic: Anthropic | null = null;
const oa = () => (openai ??= new OpenAI({ apiKey: config.OPENAI_API_KEY, timeout: config.AI_TIMEOUT_MS, maxRetries: 2 }));
const an = () => (anthropic ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY, timeout: config.AI_TIMEOUT_MS, maxRetries: 2 }));

export function aiConfigured(): boolean {
  return config.AI_PROVIDER === 'anthropic' ? !!config.ANTHROPIC_API_KEY : !!config.OPENAI_API_KEY;
}

async function underQuota(client: Client): Promise<boolean> {
  const r = await one<{ n: number }>(
    `select count(*)::int as n from ai_usage where client_id=$1 and created_at >= date_trunc('month', now())`,
    [client.id],
  );
  return (r?.n ?? 0) < client.monthly_ai_limit;
}

const LANG_NAME: Record<Lang, string> = { en: 'English', ur: 'Urdu', ar: 'Arabic' };

async function systemPrompt(client: Client, lang: Lang): Promise<string> {
  const products = await many<{ id: string; category: string; name: string; price: number; description: string }>(
    `select id, category, name, price, description from products where client_id=$1 and is_available order by category, sort_order, name limit 150`,
    [client.id],
  );
  const services = await many<{ name: string; duration_min: number; price: number | null }>(
    `select name, duration_min, price from services where client_id=$1 and is_active order by sort_order limit 30`,
    [client.id],
  );
  const hours = Object.entries(client.business_hours)
    .map(([d, r]) => `${d}: ${r.length ? r.map(([a, b]) => `${a}-${b}`).join(', ') : 'closed'}`)
    .join('; ');
  const catalog = products.map((p) => `- [${p.id}] ${p.category} › ${p.name} — ${client.currency} ${p.price}${p.description ? ` (${p.description})` : ''}`).join('\n');
  const svc = services.map((s) => `- ${s.name} (${s.duration_min} min${s.price ? `, ${client.currency} ${s.price}` : ''})`).join('\n');
  const d = client.delivery_config;

  return `You are the WhatsApp assistant of "${client.name}" (${client.business_type}). Be warm, short and helpful — this is WhatsApp: 1–4 short sentences, simple formatting (*bold* only), a fitting emoji is fine.

RULES
- Answer ONLY from the business information below. If the answer is not there, say you're not sure and set "confident": false. Never invent prices, policies, addresses or timings.
- Reply in the customer's language. Default: ${LANG_NAME[lang]}. If the customer writes Roman Urdu (Urdu in Latin letters, e.g. "kitne ka hai"), reply in Roman Urdu.
- If the customer clearly wants to buy specific catalog items, set intent "order" and list them in "items" using the exact product ids in [brackets]. Only use ids that appear in the catalog.
- intent "book" = wants an appointment/reservation; "track" = asks about an existing order; "human" = wants a real person or is angry/complaining; "menu" = wants to see options; otherwise "answer".
- Never ask for card numbers, passwords or OTPs.

BUSINESS INFO
Name: ${client.name}
Open now: ${isOpen(client.business_hours, client.timezone) ? 'yes' : 'no'}
Hours (${client.timezone}): ${hours}
Delivery: fee ${client.currency} ${d.fee}, minimum order ${client.currency} ${d.min_order}${d.free_over ? `, free over ${client.currency} ${d.free_over}` : ''}${d.pickup_enabled ? ', pickup available' : ''}

FAQ
${client.faq_text || '(none provided)'}

CATALOG
${catalog || '(no products)'}
${svc ? `\nBOOKABLE SERVICES\n${svc}` : ''}

OUTPUT — respond with ONLY a JSON object, no markdown fences:
{"reply": "<message to the customer>", "intent": "answer|order|book|track|human|menu", "items": [{"product_id": "<id>", "qty": 1}], "confident": true}`;
}

function parseJson(raw: string): Partial<AiResult> | null {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

type Turn = { role: 'user' | 'assistant'; content: string };

async function callLlm(system: string, turns: Turn[]): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  if (config.AI_PROVIDER === 'anthropic') {
    // Claude: thinking is always on for this model family; effort keeps it fast and cheap for chat.
    // Server-side fallback re-runs the request on another model if a safety classifier declines.
    const params = {
      model: config.ANTHROPIC_MODEL,
      max_tokens: 2048,
      system,
      messages: turns,
      output_config: { effort: config.ANTHROPIC_EFFORT },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    };
    const r = (await an().beta.messages.create(params as any)) as Anthropic.Beta.BetaMessage;
    if (r.stop_reason === 'refusal') return { text: '', tokensIn: r.usage.input_tokens, tokensOut: r.usage.output_tokens };
    const text = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return { text, tokensIn: r.usage.input_tokens, tokensOut: r.usage.output_tokens };
  }
  const r = await oa().chat.completions.create({
    model: config.OPENAI_MODEL,
    temperature: 0.2,
    max_tokens: 500,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, ...turns],
  });
  return { text: r.choices[0]?.message?.content ?? '', tokensIn: r.usage?.prompt_tokens ?? 0, tokensOut: r.usage?.completion_tokens ?? 0 };
}

/** Project 1 adapter: POST /chat streams SSE events ("token" chunks, then "done"). */
async function askProject1(client: Client, sessionKey: string, question: string): Promise<AiResult> {
  const res = await fetch(`${client.project1_url!.replace(/\/$/, '')}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: client.project1_public_key, session_id: `wa_${sessionKey}`.slice(0, 100), message: question }),
    signal: AbortSignal.timeout(config.AI_TIMEOUT_MS),
  });
  if (!res.ok || !res.body) throw new Error(`Project 1 engine returned ${res.status}`);
  const raw = await res.text();
  let reply = '';
  let status = 'bot';
  for (const block of raw.split('\n\n')) {
    const ev = /^event: (\w+)/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    if (!ev || !data) continue;
    try {
      const d = JSON.parse(data);
      if (ev === 'token') reply += d.t ?? '';
      if (ev === 'done') status = d.status ?? status;
    } catch {
      /* ignore partial chunk */
    }
  }
  return { reply: reply.trim(), intent: status === 'handoff' ? 'human' : 'answer', items: [], confident: !!reply.trim() };
}

export async function answer(
  client: Client,
  lang: Lang,
  history: { direction: string; body: string | null }[],
  question: string,
  sessionKey: string,
): Promise<AiResult | null> {
  if (client.ai_engine === 'off' || client.features.ai === false) return null;
  if (!(await underQuota(client))) {
    logger.warn({ client: client.slug }, 'monthly AI quota reached');
    return null;
  }
  try {
    if (client.ai_engine === 'project1' && client.project1_url && client.project1_public_key) {
      const r = await askProject1(client, sessionKey, question);
      await exec(`insert into ai_usage (client_id, engine) values ($1,'project1')`, [client.id]);
      return r;
    }
    if (!aiConfigured()) return null;
    const turns: Turn[] = [];
    for (const h of history.slice(-8)) {
      const role = h.direction === 'in' ? 'user' : 'assistant';
      const content = (h.body ?? '').slice(0, 1000);
      if (!content) continue;
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.content += `\n${content}`;
      else turns.push({ role, content });
    }
    while (turns[0]?.role === 'assistant') turns.shift();
    if (turns[turns.length - 1]?.role === 'user') turns[turns.length - 1]!.content += `\n${question}`;
    else turns.push({ role: 'user', content: question });

    const { text, tokensIn, tokensOut } = await callLlm(await systemPrompt(client, lang), turns);
    await exec(`insert into ai_usage (client_id, engine, tokens_in, tokens_out) values ($1,$2,$3,$4)`, [
      client.id, config.AI_PROVIDER, tokensIn, tokensOut,
    ]);
    const j = parseJson(text);
    if (!j) return text.trim() ? { reply: text.trim(), intent: 'answer', items: [], confident: true } : null;
    return {
      reply: String(j.reply ?? '').trim(),
      intent: (j.intent as AiResult['intent']) ?? 'answer',
      items: Array.isArray(j.items)
        ? j.items.filter((i) => i && typeof i.product_id === 'string').map((i) => ({ product_id: i.product_id, qty: Math.min(50, Math.max(1, Number(i.qty) || 1)) }))
        : [],
      confident: j.confident !== false,
    };
  } catch (err) {
    logger.error({ err, client: client.slug }, 'AI engine failed');
    return null;
  }
}

/** Voice note → text (OpenAI transcription; handles Urdu, Arabic, English). */
export async function transcribe(audio: Buffer, mime: string): Promise<string | null> {
  if (!config.OPENAI_API_KEY) return null;
  try {
    const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : 'ogg';
    const file = await toFile(audio, `voice.${ext}`, { type: mime.split(';')[0] });
    const r = await oa().audio.transcriptions.create({ model: config.OPENAI_TRANSCRIBE_MODEL, file });
    return r.text?.trim() || null;
  } catch (err) {
    logger.error({ err }, 'transcription failed');
    return null;
  }
}
