'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bubble } from '@/components/Bubble';
import { PageHeader, Shell, useMe } from '@/components/Shell';
import { api, openStream } from '@/lib/api';

export default function SimulatorPage() {
  return (
    <Shell>
      <Simulator />
    </Shell>
  );
}

/**
 * A phone in the browser: chat with your bot exactly like a customer would — tap the
 * buttons and list rows — without a Meta account. Perfect for demos and sales calls.
 */
function Simulator() {
  const me = useMe();
  const [phone, setPhone] = useState('923001234567');
  const [name, setName] = useState('Demo Customer');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const sidRef = useRef<string | null>(null);
  sidRef.current = sessionId;

  const load = useCallback(async (sid: string) => {
    const d = await api(`/chats/${sid}`);
    setMessages(d.messages);
  }, []);

  useEffect(
    () =>
      openStream({
        message: (m) => {
          if (m.session_id === sidRef.current) setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        },
      }),
    [],
  );
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send(payload: any) {
    setBusy(true);
    setErr('');
    try {
      const r = await api('/simulator/send', { body: { from: phone, name, ...payload } });
      if (r.session_id) {
        // Reload rather than wait for the live stream: on a serverless host the stream
        // may be held by another instance and miss the bot's replies.
        if (r.session_id !== sessionId) setSessionId(r.session_id);
        await load(r.session_id);
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Simulator" sub="Test the full customer journey without a phone. Messages go through the exact same webhook pipeline.">
        <input className="input w-40" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} title="Customer WhatsApp number" />
        <input className="input w-40" value={name} onChange={(e) => setName(e.target.value)} title="Customer profile name" />
        <button
          className="btn-ghost"
          onClick={async () => {
            await api('/simulator/reset', { body: { from: phone } });
            setMessages([]);
            setSessionId(null);
          }}
        >
          Reset customer
        </button>
      </PageHeader>
      {!me.dryRun && <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">⚠️ WA_DRY_RUN is off: bot replies to this number are really sent through WhatsApp.</div>}

      <div className="flex flex-wrap items-start gap-8">
        <div className="w-[370px] overflow-hidden rounded-[2.2rem] border-[10px] border-zinc-900 bg-zinc-900 shadow-2xl">
          <div className="flex items-center gap-2 bg-[#075e54] px-4 py-3 text-white">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-white/20">✆</div>
            <div>
              <div className="text-sm font-semibold">{me.client.name}</div>
              <div className="text-[11px] opacity-80">{busy ? 'typing…' : 'online'}</div>
            </div>
          </div>
          <div className="wa-pattern h-[560px] space-y-1.5 overflow-y-auto px-3 py-3">
            {messages.length === 0 && <div className="mt-40 text-center text-xs text-zinc-500">Say “hi” to start 👋</div>}
            {messages
              .filter((m) => m.direction !== 'note')
              .map((m) => (
                <Bubble
                  key={m.id}
                  m={m}
                  onReply={(r) =>
                    r.id === '__location__'
                      ? send({ location: { latitude: 24.8138, longitude: 67.0302, name: 'Home', address: 'House 21, Street 4, DHA Phase 6, Karachi' } })
                      : send({ reply: r })
                  }
                />
              ))}
            <div ref={endRef} />
          </div>
          <form
            className="flex gap-2 bg-zinc-100 p-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              send({ text });
              setText('');
            }}
          >
            <input className="input rounded-full" placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#00a884] text-white" disabled={busy}>
              ➤
            </button>
          </form>
        </div>

        <div className="max-w-sm text-sm text-zinc-600">
          <h3 className="mb-2 font-semibold text-zinc-900">Try these</h3>
          <ul className="space-y-1.5">
            {['hi', 'menu', 'do you deliver to Clifton?', '2 large pepperoni and garlic bread please', 'مجھے پیزا چاہیے', 'track', 'I want to talk to a human', 'STOP'].map((s) => (
              <li key={s}>
                <button className="text-left text-brand-700 hover:underline" onClick={() => send({ text: s })}>
                  “{s}”
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-zinc-500">
            Tap buttons and “☰” list menus inside the phone to answer as the customer. Open the Inbox in another tab to watch the conversation arrive live and take over.
          </p>
          {err && <p className="mt-3 text-red-600">{err}</p>}
        </div>
      </div>
    </>
  );
}
